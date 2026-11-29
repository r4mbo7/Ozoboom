import { TICKS_PER_BEAT } from '../shared/tempo';
import type { PlayerState, SimEvent, SimState } from '../sim/state';
import type { Burster } from './class-bursts';
import type { RenderContext } from './context';
import type { Frame } from './frame';
import { mixColor } from './palette';

const DUST = {
  darken: 0.45,
  peak: 0.55,
  wakeTicks: 2.5 * TICKS_PER_BEAT,
  puffTicks: TICKS_PER_BEAT,
};
const WAKE_PUFFS = [
  { share: 0.25, side: -1 },
  { share: 0.75, side: 1 },
] as const;
const PULL = { ticks: 7, inner: 0.15, peak: 0.85 };
const BLACK = 0x000000;

export function createChargeBursts(
  ctx: RenderContext,
  { spawn, tokenOf }: Burster,
  dust: Pick<Burster, 'spawn'>,
  blinkEnemy: (id: number, fromTick: number) => void,
) {
  const { textures: t } = ctx;
  const { classFx } = t;
  const gliding = new Set<number>();
  let seenTick = Number.NEGATIVE_INFINITY;

  function dustColor(player: PlayerState, frame: Frame): number {
    return mixColor(frame.palette[tokenOf(player)], BLACK, DUST.darken);
  }

  function puff(
    frame: Frame,
    now: number,
    tint: number,
    at: { x: number; y: number; radius: number; duration: number },
  ): void {
    dust.spawn(frame, {
      shape: t.halo,
      now,
      duration: at.duration,
      x: at.x,
      y: at.y,
      fromRadius: at.radius,
      toRadius: at.radius * 1.6,
      tint,
      peak: DUST.peak,
    });
  }

  function crouch(state: SimState, player: PlayerState, frame: Frame): void {
    const tint = dustColor(player, frame);
    const sideX = -player.aim.y * player.radius;
    const sideY = player.aim.x * player.radius;
    for (const side of [-1, 1]) {
      puff(frame, state.tick, tint, {
        x: player.x + side * sideX,
        y: player.y + side * sideY,
        radius: player.radius * 0.7,
        duration: DUST.puffTicks,
      });
    }
  }

  function wake(state: SimState, frame: Frame): void {
    if (state.tick === seenTick) {
      return;
    }
    seenTick = state.tick;
    for (const player of state.players) {
      const was = gliding.delete(player.id);
      if (player.charging !== undefined) {
        const dx = player.x - player.prevX;
        const dy = player.y - player.prevY;
        const moved = Math.hypot(dx, dy);
        if (moved > 0) {
          gliding.add(player.id);
          const tint = dustColor(player, frame);
          const sideX = (-dy / moved) * player.radius * 0.35;
          const sideY = (dx / moved) * player.radius * 0.35;
          for (const { share, side } of WAKE_PUFFS) {
            puff(frame, state.tick, tint, {
              x: player.prevX + dx * share + side * sideX,
              y: player.prevY + dy * share + side * sideY,
              radius: player.radius * 0.9,
              duration: DUST.wakeTicks,
            });
          }
          continue;
        }
      }
      if (was) {
        puff(frame, state.tick, dustColor(player, frame), {
          x: player.x,
          y: player.y,
          radius: player.radius,
          duration: DUST.puffTicks,
        });
      }
    }
  }

  function pull(state: SimState, event: SimEvent & { type: 'taunted' }, frame: Frame): void {
    spawn(frame, {
      shape: t.ring,
      now: state.tick,
      duration: PULL.ticks,
      x: event.x,
      y: event.y,
      fromRadius: event.radius,
      toRadius: event.radius * PULL.inner,
      tint: frame.palette.or,
      peak: PULL.peak,
      outline: true,
    });
    for (const enemy of state.enemies) {
      const reach = event.radius + enemy.radius;
      const dx = enemy.x - event.x;
      const dy = enemy.y - event.y;
      if (dx * dx + dy * dy <= reach * reach) {
        blinkEnemy(enemy.id, state.tick);
      }
    }
  }

  function nova(state: SimState, player: PlayerState, radius: number, frame: Frame): void {
    const color = frame.palette[tokenOf(player)];
    const base = {
      now: state.tick,
      duration: TICKS_PER_BEAT,
      x: 0,
      y: 0,
      anchor: 'player',
      anchorId: player.id,
      tint: color,
    } as const;
    spawn(frame, {
      ...base,
      shape: classFx.mandala,
      duration: TICKS_PER_BEAT * 1.6,
      fromRadius: player.radius,
      toRadius: radius,
      spin: 1.4,
      peak: 0.95,
      outline: true,
    });
    spawn(frame, {
      ...base,
      shape: t.halo,
      fromRadius: player.radius * 1.5,
      toRadius: radius * 0.9,
      peak: 0.4,
    });
  }

  function reset(): void {
    gliding.clear();
    seenTick = Number.NEGATIVE_INFINITY;
  }

  return { crouch, wake, nova, pull, reset };
}
