import { clamp } from '../../shared/scalar';
import { normalize } from '../../shared/vec';
import { touches } from '../effects';
import { moveUntilBlocked } from '../obstacles';
import { keepAshore } from '../shore';
import type { PlayerState, SimState } from '../state';
import type { StepContext } from '../systems/types';
import { holdsItsPlayer } from '../walls';
import type { SkillModule, SkillOf } from './types';
import { inRun } from '../systems/departures';

type DashEffect = SkillOf<'dash'>;

const BLOCKED_SHORTFALL_SQUARED = 1e-6;

function easeOutCubic(share: number): number {
  const left = 1 - share;
  return 1 - left * left * left;
}

export const dash: SkillModule<DashEffect> = {
  cast(_ctx, player, effect, input, power) {
    const move = normalize(input.move);
    const direction = move.x === 0 && move.y === 0 ? player.aim : move;
    player.charging = {
      dx: direction.x,
      dy: direction.y,
      distance: effect.distance * power,
      elapsed: 0,
      windupTicks: effect.windupTicks,
      slideTicks: effect.slideTicks,
      invulnerableTicks: effect.invulnerableTicks,
      ...(effect.tauntRadius === undefined ? {} : { tauntRadius: effect.tauntRadius }),
    };
    delete player.walk;
    player.invulnerableTicks = Math.max(
      player.invulnerableTicks ?? 0,
      effect.windupTicks + effect.slideTicks,
    );
  },
  update(ctx) {
    for (const player of ctx.state.players) {
      if (player.charging !== undefined) {
        glide(ctx, player, player.charging);
      }
    }
  },
};

function glide(
  ctx: StepContext,
  player: PlayerState,
  charging: NonNullable<PlayerState['charging']>,
): void {
  const { state, obstacles, shore } = ctx;
  if (player.downed || !inRun(player) || holdsItsPlayer(state, player)) {
    delete player.charging;
    return;
  }
  charging.elapsed += 1;
  const step = charging.elapsed - charging.windupTicks;
  if (step <= 0) {
    return;
  }
  const length =
    charging.distance *
    (easeOutCubic(step / charging.slideTicks) - easeOutCubic((step - 1) / charging.slideTicks));
  const fromX = player.x;
  const fromY = player.y;
  const { width, height } = state.arena;
  const toX = clamp(fromX + charging.dx * length, player.radius, width - player.radius);
  const toY = clamp(fromY + charging.dy * length, player.radius, height - player.radius);
  moveUntilBlocked(player, toX - fromX, toY - fromY, obstacles);
  // A charge into the lake stops on its shore, as a walk does, before it draws the bad vibes.
  keepAshore(shore, player);
  const shortX = toX - player.x;
  const shortY = toY - player.y;
  const blocked = shortX * shortX + shortY * shortY > BLOCKED_SHORTFALL_SQUARED;
  if (step < charging.slideTicks && !blocked) {
    return;
  }
  delete player.charging;
  player.invulnerableTicks = Math.max(player.invulnerableTicks ?? 0, charging.invulnerableTicks);
  if (charging.tauntRadius !== undefined) {
    taunt(state, player, charging.tauntRadius);
  }
}

function taunt(state: SimState, player: PlayerState, radius: number): void {
  let count = 0;
  for (const enemy of state.enemies) {
    if (enemy.hp > 0 && touches(enemy, player, radius)) {
      enemy.target = player.id;
      count += 1;
    }
  }
  state.events.push({
    type: 'taunted',
    playerId: player.id,
    x: player.x,
    y: player.y,
    radius,
    count,
  });
}
