import type {
  EnemyDefinition,
  FusionDefinition,
  Rarity,
  RarityWeights,
  SetDefinition,
  UpgradeDefinition,
  WeaponDefinition,
} from '../data/types';
import { nextInt, nextU32, pick, seedRng } from '../shared/prng';
import type { ResolvedContent } from './content';
import type { PlayerState, RngState, SimState, UpgradeOffer } from './state';
import { offerCardsAdded } from './stats';
import { hasTrapRoom, trapCapacity } from './trap-moves';
import { drawCarriersTrap } from './trap-odds';

const OFFER_SIZE = 3;
const MAX_WEAPONS_PER_OFFER = 2;
const DEFAULT_WEAPON_SLOTS = 3;
const AFFINITY_WEIGHT = 2;
const FUSION_WEIGHT = 3;

interface Candidate {
  id: string;
  weight: number;
  weapon?: true;
  // Every card that gives a trap stands in the pool as one candidate, as often as one card: at most
  // one per offer, its form drawn once it is picked.
  gifts?: readonly UpgradeDefinition[];
}

export function isEligible(
  upgrade: UpgradeDefinition,
  player: PlayerState,
  content: Pick<ResolvedContent, 'classes'>,
): boolean {
  if (upgrade.family === 'class' && upgrade.classId !== player.classId) {
    return false;
  }
  if (upgrade.gives !== undefined) {
    return hasTrapRoom(player, trapCapacity(content, player));
  }
  const stacks = player.upgrades.filter((id) => id === upgrade.id).length;
  return stacks < upgrade.maxStacks;
}

export function openFusion(
  weapon: WeaponDefinition,
  player: PlayerState,
  state: SimState,
  content: ResolvedContent,
): FusionDefinition | undefined {
  if (
    weapon.evolvedFrom === undefined ||
    player.fused?.includes(weapon.id) ||
    !fusionsOpen(state, content)
  ) {
    return undefined;
  }
  return content.fusions.find((fusion) => {
    const base = content.weapons.get(fusion.weaponId);
    const upgrade = content.upgrades.get(fusion.upgradeId);
    const held = player.weapons?.find((slot) => slot.id === fusion.weaponId);
    return (
      fusion.resultId === weapon.id &&
      base !== undefined &&
      upgrade !== undefined &&
      held !== undefined &&
      held.level >= base.maxLevel &&
      player.upgrades.filter((id) => id === upgrade.id).length >= upgrade.maxStacks
    );
  });
}

export function weaponSlotCount(set: SetDefinition): number {
  return set.weaponSlots ?? DEFAULT_WEAPON_SLOTS;
}

export function isWeaponOffered(
  weapon: WeaponDefinition,
  player: PlayerState,
  state: SimState,
  set: SetDefinition,
  content: ResolvedContent,
): boolean {
  const held = player.weapons?.find((slot) => slot.id === weapon.id);
  if (held !== undefined) {
    return held.level < weapon.maxLevel;
  }
  if (weapon.evolvedFrom !== undefined || (player.weapons?.length ?? 0) >= weaponSlotCount(set)) {
    return false;
  }
  if (opensWithSpeaker(weapon, content) && !isOpened(weapon, state, set)) {
    return false;
  }
  return (weapon.unlockedBySpeakers ?? 0) <= pluggedSpeakers(state);
}

// Whatever the set: a set without its speaker, as a festival path, leaves the weapon closed.
function opensWithSpeaker(weapon: WeaponDefinition, content: ResolvedContent): boolean {
  return [...content.sets.values()].some((set) =>
    set.speakers?.some((speaker) => speaker.unlocksWeaponId === weapon.id),
  );
}

function isOpened(weapon: WeaponDefinition, state: SimState, set: SetDefinition): boolean {
  return (set.speakers ?? []).some(
    (speaker) => speaker.unlocksWeaponId === weapon.id && isPlugged(state, speaker.id),
  );
}

function isPlugged(state: SimState, speakerId: string): boolean {
  return (state.speakers ?? []).some((speaker) => speaker.id === speakerId && speaker.plugged);
}

// A set without speakers, as a festival path, has none to plug: closed, unless no set has any.
function fusionsOpen(state: SimState, content: ResolvedContent): boolean {
  const speakers = state.speakers ?? [];
  return speakers.length > 0
    ? speakers.every((speaker) => speaker.plugged)
    : ![...content.sets.values()].some((set) => (set.speakers?.length ?? 0) > 0);
}

function pluggedSpeakers(state: SimState): number {
  return (state.speakers ?? []).filter((speaker) => speaker.plugged).length;
}

// Draws nothing without rare nor legendary weight, so that it leaves the generator as is.
function drawRarity(rng: RngState, weights: RarityWeights | undefined): Rarity {
  if (weights === undefined || weights.rare + weights.legendary === 0) {
    return 'common';
  }
  const roll = nextInt(rng, weights.common + weights.rare + weights.legendary);
  if (roll < weights.common) {
    return 'common';
  }
  return roll < weights.common + weights.rare ? 'rare' : 'legendary';
}

function hasAffinity(
  content: Pick<ResolvedContent, 'classes'>,
  weapon: WeaponDefinition,
  classId: string,
): boolean {
  return (
    weapon.classAffinity === classId ||
    content.classes.get(classId)?.affinityWeaponIds?.includes(weapon.id) === true
  );
}

function candidates(
  state: SimState,
  content: ResolvedContent,
  set: SetDefinition,
  player: PlayerState,
  replaced: readonly string[],
): Candidate[] {
  const pool: Candidate[] = [];
  const gifts: UpgradeDefinition[] = [];
  for (const upgrade of content.upgrades.values()) {
    if (upgrade.family === 'relic' || !isEligible(upgrade, player, content)) {
      continue;
    }
    if (upgrade.gives === undefined) {
      pool.push({ id: upgrade.id, weight: 1 });
    } else {
      gifts.push(upgrade);
    }
  }
  // A reroll deals other cards than those shown: no trap card after one.
  if (gifts.length > 0 && !gifts.some((gift) => replaced.includes(gift.id))) {
    pool.push({ id: 'trap-card', weight: 1, gifts });
  }
  const excluded = content.classes.get(player.classId)?.excludedWeaponIds;
  for (const weapon of content.weapons.values()) {
    if (excluded?.includes(weapon.id) === true) {
      continue;
    }
    if (openFusion(weapon, player, state, content) !== undefined) {
      pool.push({ id: weapon.id, weight: FUSION_WEIGHT, weapon: true });
    } else if (isWeaponOffered(weapon, player, state, set, content)) {
      const weight = hasAffinity(content, weapon, player.classId) ? AFFINITY_WEIGHT : 1;
      pool.push({ id: weapon.id, weight, weapon: true });
    }
  }
  return pool.filter((candidate) => !replaced.includes(candidate.id));
}

function offerSize(player: PlayerState): number {
  return OFFER_SIZE + offerCardsAdded(player);
}

// Unit weights consume the generator as a uniform draw would; rarity right after its upgrade (ADR 0010).
export function drawOffer(
  rng: RngState,
  state: SimState,
  content: ResolvedContent,
  set: SetDefinition,
  player: PlayerState,
  // A reroll leaves out the cards it replaces.
  replaced: readonly string[] = [],
): Pick<UpgradeOffer, 'options' | 'rarities' | 'trapId'> {
  const pool = candidates(state, content, set, player, replaced);
  const { rarityWeights } = content;
  const weights = rarityWeights[Math.min(state.volume ?? 0, rarityWeights.length - 1)];
  let total = pool.reduce((sum, candidate) => sum + candidate.weight, 0);
  const options: string[] = [];
  const rarities: Rarity[] = [];
  let trapId: string | undefined;
  let weapons = 0;
  while (options.length < offerSize(player) && pool.length > 0) {
    let roll = nextInt(rng, total);
    let index = 0;
    while (roll >= (pool[index]?.weight ?? 0)) {
      roll -= pool[index]?.weight ?? 0;
      index += 1;
    }
    const [picked] = pool.splice(index, 1);
    if (picked === undefined) {
      continue;
    }
    total -= picked.weight;
    if (picked.gifts !== undefined) {
      const gift = pick(rng, picked.gifts);
      options.push(gift.id);
      rarities.push('common');
      if (gift.gives?.trap === 'shown') {
        trapId = drawCarriersTrap(rng, content.traps, state.trapDraw);
      }
    } else {
      options.push(picked.id);
      rarities.push(
        content.upgrades.get(picked.id)?.rarities === undefined
          ? 'common'
          : drawRarity(rng, weights),
      );
      weapons += picked.weapon === true ? 1 : 0;
      if (picked.weapon === true && weapons === MAX_WEAPONS_PER_OFFER) {
        total -= pool.reduce(
          (sum, candidate) => sum + (candidate.weapon ? candidate.weight : 0),
          0,
        );
        pool.splice(0, pool.length, ...pool.filter((candidate) => candidate.weapon !== true));
      }
    }
  }
  return { options, rarities, ...(trapId !== undefined && { trapId }) };
}

export function drawRelics(
  rng: RngState,
  content: ResolvedContent,
  player: PlayerState,
  replaced: readonly string[] = [],
): string[] {
  const pool = [...content.upgrades.values()].filter(
    (upgrade) =>
      upgrade.family === 'relic' &&
      isEligible(upgrade, player, content) &&
      !replaced.includes(upgrade.id),
  );
  const offer: string[] = [];
  while (offer.length < offerSize(player) && pool.length > 0) {
    const [picked] = pool.splice(nextInt(rng, pool.length), 1);
    if (picked !== undefined) {
      offer.push(picked.id);
    }
  }
  return offer;
}

const BOSS_STREAM = 0xb055;
const BOSS_ROUNDS_STREAM = 0xb0a7;

// Which rounds of the draw each boss joins: one in its joinsOneBossRoundIn, from an offset of the seed.
function roundMembers(
  seed: number,
  bosses: readonly EnemyDefinition[],
): (round: number) => string[] {
  const rng = seedRng((seed ^ BOSS_ROUNDS_STREAM) >>> 0);
  const offsets = bosses.map((boss) =>
    boss.joinsOneBossRoundIn === undefined ? 0 : nextInt(rng, boss.joinsOneBossRoundIn),
  );
  return (round) => {
    const members = bosses
      .filter((boss, i) => (round + (offsets[i] ?? 0)) % (boss.joinsOneBossRoundIn ?? 1) === 0)
      .map((boss) => boss.id);
    return members.length > 0 ? members : bosses.map((boss) => boss.id);
  };
}

// A stream from the seed alone: the game's draws leave the bosses as they are, and the other way round.
export function drawBoss(seed: number, content: ResolvedContent, drawn: readonly string[]): string {
  const rng = seedRng((seed ^ BOSS_STREAM) >>> 0);
  drawn.forEach(() => nextU32(rng));
  const membersOf = roundMembers(
    seed,
    [...content.enemies.values()].filter((enemy) => enemy.behaviour === 'boss'),
  );
  let round = 0;
  let inRound: string[] = [];
  for (const id of drawn) {
    inRound.push(id);
    if (membersOf(round).every((member) => inRound.includes(member))) {
      round += 1;
      inRound = [];
    }
  }
  const members = membersOf(round);
  // A new round leaves out the last boss, so that none comes twice in a row.
  const excluded = inRound.length > 0 ? inRound : drawn.slice(-1);
  const fresh = members.filter((id) => !excluded.includes(id));
  return pick(rng, fresh.length > 0 ? fresh : members);
}
