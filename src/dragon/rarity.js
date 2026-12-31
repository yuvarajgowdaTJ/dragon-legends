// Dragon rarity tiers and weighted rolls. Pure data/logic — no THREE, no DOM.
//
// Weights are percentages and sum to 100. `glow` is a relative emissive/particle
// intensity hint for renderers (Common 0.25 up to Mythic 1.2).

export const RARITIES = [
  { name: 'Common',    weight: 45, color: '#b8c4ce', glow: 0.25, tier: 0 },
  { name: 'Uncommon',  weight: 28, color: '#5fd68a', glow: 0.4,  tier: 1 },
  { name: 'Rare',      weight: 15, color: '#4db2ff', glow: 0.55, tier: 2 },
  { name: 'Epic',      weight: 8,  color: '#b45cff', glow: 0.75, tier: 3 },
  { name: 'Legendary', weight: 3,  color: '#ffcf4d', glow: 0.95, tier: 4 },
  { name: 'Mythic',    weight: 1,  color: '#ff5fa2', glow: 1.2,  tier: 5 },
];

export const totalWeight = RARITIES.reduce((sum, r) => sum + r.weight, 0);

/**
 * Roll a rarity by weight.
 * @param {(() => number) | number} [rand] RNG returning [0, 1), or a fixed
 *   value in [0, 1) for deterministic tests. Defaults to Math.random.
 * @returns {object} one of the RARITIES entries (the shared object, not a copy)
 */
export function rollRarity(rand = Math.random) {
  const value = typeof rand === 'function' ? rand() : rand;
  // Clamp so a rand() of exactly 1 (or a stray out-of-range value) still lands.
  const roll = Math.min(Math.max(Number(value) || 0, 0), 1 - Number.EPSILON) * totalWeight;
  let acc = 0;
  for (const rarity of RARITIES) {
    acc += rarity.weight;
    if (roll < acc) return rarity;
  }
  return RARITIES[RARITIES.length - 1];
}

/**
 * Look up a rarity by name (case-insensitive).
 * @returns {object | undefined} the RARITIES entry, or undefined if unknown
 */
export function rarityByName(name) {
  if (typeof name !== 'string') return undefined;
  const wanted = name.trim().toLowerCase();
  return RARITIES.find((r) => r.name.toLowerCase() === wanted);
}
