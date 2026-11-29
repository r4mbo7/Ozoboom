import type {
  ClassDefinition,
  DashDefinition,
  GameContent,
  Rarity,
  RarityForm,
  SkillDefinition,
  StatKey,
  StatModifier,
  UpgradeDefinition,
  WeaponDefinition,
} from '../data/types';
import { compound, wholeTicks } from './effects';
import { isPotionBoost } from './potion-shield';
import type { PlayerState } from './state';

const ADDITIVE: Readonly<Record<StatKey, boolean>> = {
  maxHpAdd: true,
  speedMul: false,
  pickupRadiusMul: false,
  damageMul: false,
  attackCooldownMul: false,
  attackRadiusMul: false,
  projectileSpeedMul: false,
  projectileCountAdd: true,
  pierceAdd: true,
  skillCooldownMul: false,
  skillPowerMul: false,
  skillRadiusMul: false,
  trapDamageMul: false,
  trapRadiusMul: false,
  trapRechargeBarsAdd: true,
  trapWearMul: false,
  carrierIntervalMul: false,
  liftReachMul: false,
  dashRechargeMul: false,
  dashChargesAdd: true,
  weaponRateMul: false,
  weaponDamageMul: false,
  kiffDamageAdd: true,
  zoneCountAdd: true,
  rootsGrowthMul: false,
  skillCountAdd: true,
  echoCountAdd: true,
  echoPowerMul: false,
  twilightBeatsAdd: true,
  elementBeatsAdd: true,
  elementSpreadAdd: true,
  bouquetCountAdd: true,
  recruitCountAdd: true,
  recruitPowerMul: false,
  dishPowerMul: false,
  offerCardsAdd: true,
  oneLoveHealMul: false,
  bisBeatsAdd: true,
};

export function statValue(
  player: Pick<PlayerState, 'modifiers' | 'suppressedTicks' | 'boosts'>,
  key: StatKey,
  base: number,
): number {
  // An Intolérant's suppression puts out every bonus but the potion.
  const suppressed = (player.suppressedTicks ?? 0) > 0;
  let modifier = suppressed ? undefined : player.modifiers[key];
  if (player.boosts !== undefined) {
    for (const boost of player.boosts) {
      if (suppressed && !isPotionBoost(boost)) {
        continue;
      }
      for (const { stat, add = 0, mul = 1 } of boost.modifiers) {
        if (stat === key) {
          modifier = ((modifier ?? (ADDITIVE[key] ? 0 : 1)) + add) * mul;
        }
      }
    }
  }
  if (modifier === undefined) {
    return base;
  }
  return ADDITIVE[key] ? base + modifier : base * modifier;
}

export function skillCooldownTicks(
  player: Pick<PlayerState, 'modifiers'>,
  skill: Pick<SkillDefinition, 'cooldownTicks'>,
): number {
  return wholeTicks(statValue(player, 'skillCooldownMul', skill.cooldownTicks));
}

// What every hit of a prop at this level is multiplied by, before the player's own level.
export function weaponPower(
  player: Carded,
  weapon: Pick<WeaponDefinition, 'levelMul'>,
  level: number,
): number {
  return compound(weapon.levelMul, level - 1) * statValue(player, 'weaponDamageMul', 1);
}

type Carded = Pick<PlayerState, 'modifiers' | 'suppressedTicks' | 'boosts'>;

// The Tamatebako's cards more, read past `statValue`: the Intolérant's cut never takes them, since the
// offer pauses the game and the card would be lost for all of it.
export function offerCardsAdded(player: Pick<PlayerState, 'modifiers'>): number {
  return player.modifiers.offerCardsAdd ?? 0;
}

export function dashCharges(
  player: Carded,
  dash: Pick<DashDefinition, 'charges' | 'maxCharges'>,
): number {
  return Math.min(dash.maxCharges, statValue(player, 'dashChargesAdd', dash.charges));
}

export function dashRechargeBeats(
  player: Carded,
  dash: Pick<DashDefinition, 'rechargeBeats' | 'minRechargeBeats'>,
): number {
  const beats = Math.floor(statValue(player, 'dashRechargeMul', dash.rechargeBeats) + 0.5);
  return Math.max(dash.minRechargeBeats, beats);
}

export function upgradeForm(upgrade: UpgradeDefinition, rarity: Rarity): RarityForm {
  if (rarity === 'common') {
    return upgrade;
  }
  const form = upgrade.rarities?.[rarity];
  if (form === undefined) {
    throw new Error(`upgrade "${upgrade.id}" has no ${rarity} form`);
  }
  return form;
}

export function applyModifiers(
  player: Pick<PlayerState, 'modifiers'>,
  modifiers: readonly StatModifier[],
): void {
  for (const { stat, add = 0, mul = 1 } of modifiers) {
    const current = player.modifiers[stat] ?? (ADDITIVE[stat] ? 0 : 1);
    player.modifiers[stat] = (current + add) * mul;
  }
}

// Leaves hp untouched: a temporary effect (suppress) must not cost or grant hp.
export function applyDerivedStats(
  player: Pick<PlayerState, 'modifiers' | 'suppressedTicks' | 'boosts' | 'maxHp' | 'speed'>,
  definition: Pick<ClassDefinition, 'maxHp' | 'speed'>,
): void {
  player.maxHp = statValue(player, 'maxHpAdd', definition.maxHp);
  player.speed = statValue(player, 'speedMul', definition.speed);
}

// The hp follows the max hp the modifiers add, not the derived one: an Intolérant's suppression
// holds that one down, and the card's hp would be lost when it ends.
export function takeModifiers(
  player: PlayerState,
  modifiers: readonly StatModifier[],
  definition: Pick<ClassDefinition, 'maxHp' | 'speed'>,
): void {
  const maxHpAdded = player.modifiers.maxHpAdd ?? 0;
  applyModifiers(player, modifiers);
  applyDerivedStats(player, definition);
  player.hp += (player.modifiers.maxHpAdd ?? 0) - maxHpAdded;
}

export function onlyGrowsDash(content: Pick<GameContent, 'upgrades'>, id: string): boolean {
  const upgrade = content.upgrades.find((candidate) => candidate.id === id);
  return upgrade?.modifiers.every((modifier) => modifier.stat.startsWith('dash')) === true;
}

// The stat a card changes first, which names it.
export function leadStat(form: Pick<RarityForm, 'modifiers'>): StatKey | null {
  return form.modifiers[0]?.stat ?? null;
}

export function growsSkillAlone(form: Pick<RarityForm, 'modifiers'>): boolean {
  return (
    form.modifiers.length > 0 &&
    form.modifiers.every((modifier) => modifier.stat.startsWith('skill'))
  );
}
