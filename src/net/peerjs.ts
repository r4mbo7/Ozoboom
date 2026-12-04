import type { DataConnection, Peer, PeerOptions } from 'peerjs';
import { hostPeerId } from './code';
import { resolveIceServers } from './ice';
import { decodeMessage, encodeMessage } from './wire';
import { roundTripFromStats } from './stats';
import type { NetMessage, PeerId, Transport } from './types';

export type PeerTransportOptions = (
  { role: 'host'; code: string } | { role: 'guest'; code: string }
) & {
  // Failures after the transport is returned: broker lost, or the guest's link to the host broken.
  onError: (error: Error) => void;
  // Server given as `host:port[/path]`; defaults to VITE_PEER_SERVER, then to the public broker.
  server?: string;
  connectTimeoutMs?: number;
};

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
// A link that dropped is tried again this often: the broker first, then the channel to the host.
const RETRY_MS = 1000;

function parsePeerServer(server: string | undefined): PeerOptions {
  if (server === undefined || server === '') {
    return {};
  }
  const match = /^([^:/]+):(\d+)(\/.*)?$/.exec(server);
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new Error(`VITE_PEER_SERVER must look like host:port[/path], got "${server}"`);
  }
  const host = match[1];
  const local = host === 'localhost';
  return {
    host,
    port: Number(match[2]),
    path: match[3] ?? '/',
    secure: !local,
    // A local broker means no Internet is assumed: skip the public STUN servers.
    ...(local ? { config: { iceServers: [] } } : {}),
  };
}

function describeError(context: string, error: unknown): Error {
  if (error instanceof Error) {
    const type = 'type' in error ? ` (${String(error.type)})` : '';
    return new Error(`${context}${type}: ${error.message}`, { cause: error });
  }
  return new Error(`${context}: ${String(error)}`, { cause: error });
}

export interface PeerTransport extends Transport {
  // Smallest recent round trip from getStats; null when there is no peer or the browser reports none.
  roundTripMs(): Promise<number | null>;
  // For tests: nothing goes out or comes in for `ms`, then all of it does, in order, as a channel
  // that stalled and came back delivers it.
  cut(ms: number): void;
}

export async function createPeerTransport(options: PeerTransportOptions): Promise<PeerTransport> {
  const { Peer: PeerClass } = await import('peerjs');
  const peerOptions = parsePeerServer(options.server ?? import.meta.env.VITE_PEER_SERVER);
  if (peerOptions.config === undefined) {
    peerOptions.config = {
      iceServers: await resolveIceServers(import.meta.env.VITE_TURN_URL, fetch),
    };
  }
  const timeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;

  const connections = new Map<PeerId, DataConnection>();
  const messageListeners = new Set<(from: PeerId, message: NetMessage) => void>();
  const peerListeners = new Set<(peer: PeerId, change: 'joined' | 'left') => void>();
  const hostId = hostPeerId(options.code);
  const heldBack: (() => void)[] = [];
  let cutting = false;
  let closed = false;
  let ready = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let reopening: DataConnection | null = null;

  const fail = (context: string, error: unknown): void => {
    if (ready && !closed) {
      options.onError(describeError(context, error));
    }
  };

  // A channel that fails closes: its close emits 'left', and a guest opens a new one.
  const drop = (connection: DataConnection, context: string, error: unknown): void => {
    console.warn(describeError(context, error).message);
    connection.close();
  };

  // On the host, a guest's bad message drops only that guest; a guest cannot play on its host's.
  const fault = (connection: DataConnection, context: string, error: unknown): void => {
    if (options.role === 'host') {
      drop(connection, context, error);
    } else {
      fail(context, error);
    }
  };

  const peer: Peer =
    options.role === 'host'
      ? new PeerClass(hostPeerId(options.code), peerOptions)
      : new PeerClass(peerOptions);

  const attach = (connection: DataConnection): void => {
    const remote = connection.peer;
    connection.on('data', (data) => {
      if (cutting) {
        heldBack.push(() => {
          receive(connection, remote, data);
        });
        return;
      }
      receive(connection, remote, data);
    });
    connection.on('error', (error) => {
      drop(connection, `connection with ${remote}`, error);
    });
    connection.on('close', () => {
      if (connections.get(remote) === connection) {
        connections.delete(remote);
        for (const listener of [...peerListeners]) {
          listener(remote, 'left');
        }
        if (options.role === 'guest') {
          tryAgain();
        }
      }
    });
  };

  function receive(connection: DataConnection, remote: PeerId, data: unknown): void {
    let message: NetMessage;
    try {
      message = decodeMessage(data);
    } catch (error) {
      fault(connection, `malformed message from ${remote}`, error);
      return;
    }
    for (const listener of [...messageListeners]) {
      listener(remote, message);
    }
  }

  // The broker first, then a new channel to the host: each try once a second, until one opens.
  function tryAgain(): void {
    clearTimeout(retry);
    retry = undefined;
    if (closed || (options.role === 'guest' && connections.has(hostId))) {
      return;
    }
    if (peer.disconnected && !peer.destroyed) {
      peer.reconnect();
    } else if (options.role === 'guest' && reopening === null) {
      openToHost();
    }
    if (options.role === 'guest' || peer.disconnected) {
      retry = setTimeout(tryAgain, RETRY_MS);
    }
  }

  function openToHost(): void {
    const connection = peer.connect(hostId, { reliable: true, serialization: 'raw' });
    reopening = connection;
    attach(connection);
    const settled = (): void => {
      if (reopening === connection) {
        reopening = null;
      }
    };
    connection.on('open', () => {
      settled();
      registerOpen(connection);
    });
    connection.on('error', settled);
    connection.on('close', settled);
  }

  const registerOpen = (connection: DataConnection): void => {
    connections.get(connection.peer)?.close();
    connections.set(connection.peer, connection);
    for (const listener of [...peerListeners]) {
      listener(connection.peer, 'joined');
    }
  };

  const unreachable = (cause?: unknown): Error =>
    new Error(`the room ${options.code} exists but the networks cannot reach each other`, {
      cause,
    });
  let iceStarted = false;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (iceStarted) {
        reject(unreachable());
        return;
      }
      reject(
        new Error(
          options.role === 'host'
            ? `the PeerJS broker did not answer within ${String(timeoutMs)} ms`
            : `no answer from the room ${options.code} within ${String(timeoutMs)} ms`,
        ),
      );
    }, timeoutMs);
    const settle = (error?: Error): void => {
      clearTimeout(timer);
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    };

    peer.on('error', (error) => {
      // A host not on the broker yet answers a channel opening again here, not on the channel.
      if (ready && error.type === 'peer-unavailable' && reopening !== null) {
        reopening.close();
        reopening = null;
      }
      if (ready) {
        // Read as the broker's: during a game it only warns, and a channel opening again tries once more.
        fail('PeerJS broker', error);
      } else if (error.type === 'peer-unavailable') {
        settle(describeError(`no room with the code ${options.code}`, error));
      } else if (error.type === 'unavailable-id') {
        settle(describeError(`the room code ${options.code} is already taken`, error));
      } else {
        settle(describeError('PeerJS broker', error));
      }
    });
    peer.on('disconnected', () => {
      if (ready && options.role === 'host') {
        fail('PeerJS broker', new Error('connection to the broker lost: nobody new can join'));
      }
      if (ready) {
        tryAgain();
      }
    });

    if (options.role === 'host') {
      peer.on('connection', (connection) => {
        attach(connection);
        connection.on('open', () => {
          registerOpen(connection);
        });
      });
      peer.on('open', () => {
        settle();
      });
    } else {
      peer.on('open', () => {
        // Back on the broker after a cut: the channel opens again from here.
        if (ready) {
          tryAgain();
          return;
        }
        const connection = peer.connect(hostId, {
          reliable: true,
          serialization: 'raw',
        });
        attach(connection);
        connection.on('open', () => {
          connections.set(connection.peer, connection);
          settle();
        });
        // The host answered once ICE starts checking: a failure past that point is the network path.
        connection.on('iceStateChanged', (state) => {
          if (state !== 'new') {
            iceStarted = true;
          }
        });
        connection.on('error', (error) => {
          settle(
            error.type === 'negotiation-failed'
              ? unreachable(error)
              : describeError(`room ${options.code}`, error),
          );
        });
        connection.on('close', () => {
          settle(new Error(`the room ${options.code} closed the connection`));
        });
      });
    }
  }).catch((error: unknown) => {
    closed = true;
    peer.destroy();
    throw error;
  });

  ready = true;

  const push = (connection: DataConnection, message: NetMessage): void => {
    if (cutting) {
      heldBack.push(() => {
        push(connection, message);
      });
      return;
    }
    Promise.resolve(connection.send(encodeMessage(message))).catch((error: unknown) => {
      fault(connection, `sending ${message.type} to ${connection.peer}`, error);
    });
  };

  return {
    id: peer.id,
    send(to, message) {
      const connection = connections.get(to);
      if (connection !== undefined) {
        push(connection, message);
      }
    },
    broadcast(message) {
      for (const connection of connections.values()) {
        push(connection, message);
      }
    },
    disconnect(remote) {
      connections.get(remote)?.close();
    },
    onMessage(listener) {
      messageListeners.add(listener);
      return () => messageListeners.delete(listener);
    },
    onPeer(listener) {
      peerListeners.add(listener);
      return () => peerListeners.delete(listener);
    },
    async roundTripMs() {
      const measures: number[] = [];
      for (const connection of connections.values()) {
        const rtc = connection.peerConnection;
        const report = rtc instanceof RTCPeerConnection ? await rtc.getStats() : null;
        const rtt = roundTripFromStats(report?.values() ?? []);
        if (rtt !== null) {
          measures.push(rtt);
        }
      }
      return measures.length === 0 ? null : Math.min(...measures);
    },
    cut(ms) {
      cutting = true;
      setTimeout(() => {
        cutting = false;
        for (const held of heldBack.splice(0)) {
          held();
        }
      }, ms);
    },
    close() {
      closed = true;
      clearTimeout(retry);
      peer.destroy();
      connections.clear();
    },
  };
}
