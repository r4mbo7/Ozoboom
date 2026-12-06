import { isOneOf, isRecord } from '../shared/guards';
import { finite, flag, integer, list, oneOf, record, text } from '../shared/readers';
import { clamp } from '../shared/scalar';
import { EMOTES, REPLAY_BEATS, type PlayerAction, type PlayerCommand } from '../sim/commands';
import type { PlayerSlot } from '../sim/initial-state';
import { PLAYER_IDS } from '../sim/state';
import { type NetMessage, ROOM_SCREENS, type Seat } from './types';

const COMMAND = 1;
const FRAME = 2;
const FIRE = 1;
const SKILL = 2;
const ACTIONS = 4;
// 0 and 2 placed and took a trap before a trap could only be moved: an older peer's are refused.
const CHOOSE_UPGRADE = 1;
const DASH = 3;
const EMOTE = 4;
const LEAVE = 5;
const REROLL_OFFER = 6;
const MOVE_TRAP = 7;
const AXIS_SCALE = 32767;
const MAX_COUNT = 255;
const REFUSALS = ['version', 'full', 'started'] as const satisfies readonly Extract<
  NetMessage,
  { type: 'refused' }
>['reason'][];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

class Writer {
  private bytes = new Uint8Array(64);
  private view = new DataView(this.bytes.buffer);
  private length = 0;

  private reserve(extra: number): void {
    if (this.length + extra <= this.bytes.length) {
      return;
    }
    const grown = new Uint8Array(Math.max(this.bytes.length * 2, this.length + extra));
    grown.set(this.bytes);
    this.bytes = grown;
    this.view = new DataView(grown.buffer);
  }

  u8(value: number): void {
    this.reserve(1);
    this.bytes[this.length++] = value;
  }

  varint(value: number): void {
    let rest = value;
    while (rest >= 0x80) {
      this.u8((rest % 0x80) | 0x80);
      rest = Math.floor(rest / 0x80);
    }
    this.u8(rest);
  }

  i16(value: number): void {
    this.reserve(2);
    this.view.setInt16(this.length, value);
    this.length += 2;
  }

  id(value: string): void {
    const encoded = textEncoder.encode(value);
    if (encoded.length > MAX_COUNT) {
      throw new RangeError(`identifier too long for the wire: ${value}`);
    }
    this.u8(encoded.length);
    this.reserve(encoded.length);
    this.bytes.set(encoded, this.length);
    this.length += encoded.length;
  }

  done(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

class Reader {
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  private at = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private take(count: number): number {
    if (this.at + count > this.bytes.length) {
      throw new RangeError('message cut short');
    }
    const start = this.at;
    this.at += count;
    return start;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }

  varint(): number {
    let value = 0;
    let factor = 1;
    for (let i = 0; i < 8; i++) {
      const byte = this.u8();
      value += (byte & 0x7f) * factor;
      if (byte < 0x80) {
        return value;
      }
      factor *= 0x80;
    }
    throw new RangeError('varint too long');
  }

  i16(): number {
    return this.view.getInt16(this.take(2));
  }

  id(): string {
    const length = this.u8();
    const start = this.take(length);
    return textDecoder.decode(this.bytes.subarray(start, start + length));
  }

  end(): void {
    if (this.at !== this.bytes.length) {
      throw new RangeError('trailing bytes in message');
    }
  }
}

function axis(value: number): number {
  return Math.round(clamp(value, -1, 1) * AXIS_SCALE);
}

function unaxis(value: number): number {
  return value / AXIS_SCALE;
}

function writeAction(writer: Writer, action: PlayerAction): void {
  if (action.type === 'moveTrap') {
    writer.u8(MOVE_TRAP);
  } else if (action.type === 'dash') {
    writer.u8(DASH);
  } else if (action.type === 'emote') {
    writer.u8(EMOTE);
    writer.u8(EMOTES.indexOf(action.emote));
  } else if (action.type === 'leave') {
    writer.u8(LEAVE);
  } else if (action.type === 'rerollOffer') {
    writer.u8(REROLL_OFFER);
  } else {
    writer.u8(CHOOSE_UPGRADE);
    writer.id(action.upgradeId);
    writer.u8(action.replayBeats ?? 0);
  }
}

function readAction(reader: Reader): PlayerAction {
  const type = reader.u8();
  if (type === MOVE_TRAP) {
    return { type: 'moveTrap' };
  }
  if (type === CHOOSE_UPGRADE) {
    const upgradeId = reader.id();
    const beats = oneOf(reader.u8(), REPLAY_BEATS);
    return { type: 'chooseUpgrade', upgradeId, ...(beats === 0 ? {} : { replayBeats: beats }) };
  }
  if (type === DASH) {
    return { type: 'dash' };
  }
  if (type === LEAVE) {
    return { type: 'leave' };
  }
  if (type === REROLL_OFFER) {
    return { type: 'rerollOffer' };
  }
  if (type === EMOTE) {
    const index = reader.u8();
    const emote = EMOTES[index];
    if (emote === undefined) {
      throw new RangeError(`unknown emote ${String(index)}`);
    }
    return { type: 'emote', emote };
  }
  throw new RangeError(`unknown action ${String(type)}`);
}

function writeCommand(writer: Writer, command: PlayerCommand): void {
  const { input, actions } = command;
  if (actions.length > MAX_COUNT) {
    throw new RangeError(`too many actions in one command: ${String(actions.length)}`);
  }
  writer.u8(command.playerId);
  writer.u8(
    (input.fire ? FIRE : 0) | (input.skill ? SKILL : 0) | (actions.length > 0 ? ACTIONS : 0),
  );
  writer.i16(axis(input.move.x));
  writer.i16(axis(input.move.y));
  writer.i16(axis(input.aim.x));
  writer.i16(axis(input.aim.y));
  if (actions.length > 0) {
    writer.u8(actions.length);
    actions.forEach((action) => {
      writeAction(writer, action);
    });
  }
}

function readCommand(reader: Reader): PlayerCommand {
  const playerId = reader.u8();
  if (!isOneOf(playerId, PLAYER_IDS)) {
    throw new RangeError(`unknown player ${String(playerId)}`);
  }
  const flags = reader.u8();
  const move = { x: unaxis(reader.i16()), y: unaxis(reader.i16()) };
  const aim = { x: unaxis(reader.i16()), y: unaxis(reader.i16()) };
  const actions: PlayerAction[] = [];
  if ((flags & ACTIONS) !== 0) {
    for (let count = reader.u8(); count > 0; count--) {
      actions.push(readAction(reader));
    }
  }
  return {
    playerId,
    input: {
      move,
      aim,
      fire: (flags & FIRE) !== 0,
      skill: (flags & SKILL) !== 0,
    },
    actions,
  };
}

export function encodeMessage(message: NetMessage): string | Uint8Array {
  if (message.type !== 'command' && message.type !== 'frame') {
    return JSON.stringify(message);
  }
  const writer = new Writer();
  if (message.type === 'command') {
    writer.u8(COMMAND);
    writer.varint(message.tick);
    writeCommand(writer, message.command);
  } else {
    if (message.commands.length > MAX_COUNT) {
      throw new RangeError(`too many commands in one frame: ${String(message.commands.length)}`);
    }
    writer.u8(FRAME);
    writer.varint(message.tick);
    writer.varint(count(message.wait));
    writer.u8(message.commands.length);
    message.commands.forEach((command) => {
      writeCommand(writer, command);
    });
  }
  return writer.done();
}

// Throws on anything that is not a message of ours: the transport reports it as an error.
export function decodeMessage(data: unknown): NetMessage {
  if (typeof data === 'string') {
    return readText(JSON.parse(data));
  }
  let bytes: Uint8Array;
  if (data instanceof ArrayBuffer) {
    bytes = new Uint8Array(data);
  } else if (ArrayBuffer.isView(data)) {
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } else {
    throw new TypeError('not a message');
  }
  const reader = new Reader(bytes);
  const kind = reader.u8();
  const tick = reader.varint();
  let message: NetMessage;
  if (kind === COMMAND) {
    message = { type: 'command', tick, command: readCommand(reader) };
  } else if (kind === FRAME) {
    const wait = reader.varint();
    const commands: PlayerCommand[] = [];
    for (let count = reader.u8(); count > 0; count--) {
      commands.push(readCommand(reader));
    }
    message = { type: 'frame', tick, wait, commands };
  } else {
    throw new RangeError(`unknown message ${String(kind)}`);
  }
  reader.end();
  return message;
}

function readText(message: unknown): NetMessage {
  if (!isRecord(message)) {
    throw new TypeError('not a message');
  }
  switch (message.type) {
    case 'hello':
      return {
        type: 'hello',
        version: text(message.version),
        name: text(message.name),
        classId: text(message.classId),
      };
    case 'refused':
      return {
        type: 'refused',
        reason: oneOf(message.reason, REFUSALS),
        version: text(message.version),
      };
    case 'lobby':
      return {
        type: 'lobby',
        seats: list(message.seats, readSeat),
        ...(message.setId === undefined ? {} : { setId: text(message.setId) }),
        ...(message.endless === undefined ? {} : { endless: flag(message.endless) }),
        ...(message.festival === undefined ? {} : { festival: flag(message.festival) }),
        ...(message.screen === undefined ? {} : { screen: oneOf(message.screen, ROOM_SCREENS) }),
      };
    case 'seat':
      return {
        type: 'seat',
        ...(message.name === undefined ? {} : { name: text(message.name) }),
        ...(message.classId === undefined ? {} : { classId: text(message.classId) }),
        ...(message.ready === undefined ? {} : { ready: flag(message.ready) }),
      };
    case 'start':
      return {
        type: 'start',
        seed: integer(message.seed),
        setId: text(message.setId),
        trackId: text(message.trackId),
        players: list(message.players, readSlot),
        ...(message.endless === undefined ? {} : { endless: flag(message.endless) }),
        ...(message.festival === undefined ? {} : { festival: flag(message.festival) }),
      };
    case 'token':
      return { type: 'token', token: text(message.token) };
    case 'rejoin':
      return { type: 'rejoin', token: text(message.token), received: tick(message.received) };
    case 'hash':
      return { type: 'hash', tick: tick(message.tick), hash: text(message.hash) };
    case 'desync':
      return { type: 'desync', tick: tick(message.tick) };
    case 'resume':
      return { type: 'resume', tick: tick(message.tick), at: finite(message.at) };
    case 'ping':
      return {
        type: 'ping',
        sent: finite(message.sent),
        ...(message.oneWay === undefined ? {} : { oneWay: span(message.oneWay) }),
      };
    case 'pong':
      return {
        type: 'pong',
        sent: finite(message.sent),
        at: finite(message.at),
        delay: span(message.delay),
      };
    case 'bye':
      return { type: 'bye' };
    default:
      throw new TypeError(`not a message: ${String(message.type)}`);
  }
}

function readSeat(value: unknown): Seat {
  const seat = record(value);
  return {
    playerId: oneOf(seat.playerId, PLAYER_IDS),
    peer: seat.peer === null ? null : text(seat.peer),
    name: text(seat.name),
    classId: text(seat.classId),
    ...(seat.ready === undefined ? {} : { ready: flag(seat.ready) }),
  };
}

export function readSlot(value: unknown): PlayerSlot {
  const slot = record(value);
  return {
    id: oneOf(slot.id, PLAYER_IDS),
    classId: text(slot.classId),
    ...(slot.name === undefined ? {} : { name: text(slot.name) }),
  };
}

function tick(value: unknown): number {
  const ticks = integer(value);
  if (ticks < 0) {
    throw new RangeError(`negative tick ${String(ticks)}`);
  }
  return ticks;
}

function count(value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`not a count: ${String(value)}`);
  }
  return value;
}

function span(value: unknown): number {
  const ms = finite(value);
  if (ms < 0) {
    throw new RangeError(`negative duration ${String(ms)}`);
  }
  return ms;
}

// Online, every command enters the sim in this form, the host's own included.
export function quantizeCommand(command: PlayerCommand): PlayerCommand {
  const message = decodeMessage(encodeMessage({ type: 'command', tick: 0, command }));
  if (message.type !== 'command') {
    throw new Error('quantizeCommand: unreachable');
  }
  return message.command;
}
