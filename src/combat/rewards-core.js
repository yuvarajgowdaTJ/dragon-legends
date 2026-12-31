// Dragon Legends V9 Stage 9 — rewards, inventory, equipment (pure).
//
// Dungeon rewards scale with difficulty (tier 1-5): gold, player XP,
// dragon XP, crystals, equipment, accessories, rare eggs and legendary
// materials. First clears pay in full and grant the dungeon's unique
// item; replays pay a reduced, balanced rate and can never duplicate a
// unique. Every grant goes through claimReward() with a claim key, so a
// reward can never be paid twice for the same clear — completion is
// saved with the claim, before the loot is handed out.
//
// Equipment effects are real numbers consumed by combat.js (sword and
// ability damage, max HP, damage taken, cooldowns, dragon damage/HP,
// XP/coin gain) and shown in the inventory panel.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, f = 0) => (Number.isFinite(v) ? v : f);
const cleanId = (v) => (typeof v === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(v) ? v : null);

// ------------------------------------------------------------- catalogue
// slot: weapon | armor | accessory | dragon (dragon accessory)
// effects are additive/multiplicative deltas, see equipmentStats().
const item = (id, name, icon, slot, rarity, effects, blurb) =>
  Object.freeze({ id, name, icon, slot, rarity, effects: Object.freeze(effects), blurb });

export const ITEMS = Object.freeze(Object.fromEntries([
  // Weapons (sword damage)
  item('thornwood-blade', 'Thornwood Blade', '🌿', 'weapon', 'Rare',
    { swordDamageMul: 1.12 }, 'A living blade that drinks spore-light. +12% sword damage.'),
  item('rimebrand', 'Rimebrand', '❄️', 'weapon', 'Epic',
    { swordDamageMul: 1.2, abilityDamageMul: 1.06 }, 'Cold enough to slow a heartbeat. +20% sword, +6% ability damage.'),
  item('forgemaster-hammerblade', 'Forgemaster Hammerblade', '🔥', 'weapon', 'Epic',
    { swordDamageMul: 1.3 }, 'Half sword, half anvil. +30% sword damage.'),
  item('pharaoh-khopesh', "Pharaoh's Khopesh", '☀️', 'weapon', 'Legendary',
    { swordDamageMul: 1.38, xpMul: 1.08 }, 'It remembers every duel. +38% sword damage, +8% XP.'),
  item('tempest-edge', 'Tempest Edge', '⚡', 'weapon', 'Legendary',
    { swordDamageMul: 1.45, abilityCooldownMul: 0.9 }, 'Lightning, persuaded into a blade. +45% sword damage, abilities recharge 10% faster.'),
  // Armour (max HP + damage taken)
  item('mossweave-cloak', 'Mossweave Cloak', '🍃', 'armor', 'Rare',
    { maxHp: 18, damageTakenMul: 0.95 }, 'Soft as a forest floor. +18 max HP, take 5% less damage.'),
  item('cryptplate', 'Cryptplate', '🧊', 'armor', 'Epic',
    { maxHp: 30, damageTakenMul: 0.9 }, 'Ice over old iron. +30 max HP, take 10% less damage.'),
  item('obsidian-mail', 'Obsidian Mail', '🌋', 'armor', 'Epic',
    { maxHp: 42, damageTakenMul: 0.88 }, 'Forged in the Ember Forge itself. +42 max HP, take 12% less damage.'),
  item('sunward-regalia', 'Sunward Regalia', '👑', 'armor', 'Legendary',
    { maxHp: 55, damageTakenMul: 0.85, coinMul: 1.1 }, 'A pharaoh never pays full price. +55 max HP, take 15% less damage, +10% gold.'),
  item('stormweave-aegis', 'Stormweave Aegis', '🌩️', 'armor', 'Legendary',
    { maxHp: 65, damageTakenMul: 0.82 }, 'Woven thunder. +65 max HP, take 18% less damage.'),
  // Accessories (rider)
  item('sporecap-charm', 'Sporecap Charm', '🍄', 'accessory', 'Rare',
    { healMul: 1.25, maxHp: 8 }, 'Healing finds you faster. +25% healing, +8 max HP.'),
  item('aurora-pendant', 'Aurora Pendant', '🌌', 'accessory', 'Epic',
    { abilityDamageMul: 1.14, abilityCooldownMul: 0.94 }, 'A captured dawn. +14% ability damage, 6% faster recharge.'),
  item('emberheart-ring', 'Emberheart Ring', '💍', 'accessory', 'Epic',
    { abilityDamageMul: 1.18, swordDamageMul: 1.06 }, 'Warm to the touch, always. +18% ability, +6% sword damage.'),
  item('scarab-amulet', 'Scarab Amulet', '🪲', 'accessory', 'Legendary',
    { coinMul: 1.2, xpMul: 1.1 }, 'Luck, gilded. +20% gold, +10% XP.'),
  item('warden-sigil', 'Warden Sigil', '🔔', 'accessory', 'Legendary',
    { abilityDamageMul: 1.22, abilityCooldownMul: 0.88, maxHp: 15 }, 'The temple bells answer you. +22% ability damage, 12% faster recharge, +15 max HP.'),
  // Dragon accessories
  item('briar-saddle', 'Briar Saddle', '🐉', 'dragon', 'Rare',
    { dragonDamageMul: 1.12, dragonHpMul: 1.1 }, 'Your dragon strikes harder and lasts longer. +12% dragon damage, +10% dragon HP.'),
  item('rime-harness', 'Rime Harness', '❄️', 'dragon', 'Epic',
    { dragonDamageMul: 1.18, dragonHpMul: 1.16 }, 'Frost-stitched straps. +18% dragon damage, +16% dragon HP.'),
  item('magma-barding', 'Magma Barding', '🔥', 'dragon', 'Epic',
    { dragonDamageMul: 1.25, dragonHpMul: 1.22 }, 'Basalt plates, still warm. +25% dragon damage, +22% dragon HP.'),
  item('gilded-caparison', 'Gilded Caparison', '☀️', 'dragon', 'Legendary',
    { dragonDamageMul: 1.32, dragonHpMul: 1.28, dragonXpMul: 1.15 }, 'Fit for a pharaoh’s dragon. +32% damage, +28% HP, +15% dragon XP.'),
  item('tempest-tack', 'Tempest Tack', '⚡', 'dragon', 'Legendary',
    { dragonDamageMul: 1.4, dragonHpMul: 1.34, abilityCooldownMul: 0.92 }, 'Storm-charged tack. +40% dragon damage, +34% dragon HP, 8% faster recharge.'),
].map((it) => [it.id, it])));

export const MATERIALS = Object.freeze(Object.fromEntries([
  ['briarheart-core', { id: 'briarheart-core', name: 'Briarheart Core', icon: '🌿', element: 'Nature' }],
  ['rime-heart', { id: 'rime-heart', name: 'Rime Heart', icon: '❄️', element: 'Ice' }],
  ['magma-heart', { id: 'magma-heart', name: 'Magma Heart', icon: '🔥', element: 'Fire' }],
  ['sunken-heart', { id: 'sunken-heart', name: 'Sunken Heart', icon: '☀️', element: 'Shadow' }],
  ['tempest-heart', { id: 'tempest-heart', name: 'Tempest Heart', icon: '⚡', element: 'Lightning' }],
].map(([id, m]) => [id, Object.freeze(m)])));

export const RARE_EGGS = Object.freeze(Object.fromEntries([
  ['nature-egg', { id: 'nature-egg', name: 'Rare Nature Egg', icon: '🥚', element: 'Nature', rarity: 'Epic' }],
  ['ice-egg', { id: 'ice-egg', name: 'Rare Ice Egg', icon: '🥚', element: 'Ice', rarity: 'Epic' }],
  ['fire-egg', { id: 'fire-egg', name: 'Rare Fire Egg', icon: '🥚', element: 'Fire', rarity: 'Epic' }],
  ['shadow-egg', { id: 'shadow-egg', name: 'Rare Shadow Egg', icon: '🥚', element: 'Shadow', rarity: 'Legendary' }],
  ['lightning-egg', { id: 'lightning-egg', name: 'Rare Lightning Egg', icon: '🥚', element: 'Lightning', rarity: 'Legendary' }],
].map(([id, e]) => [id, Object.freeze(e)])));

// Per-dungeon unique loot: boss item, main-chest item, material, egg.
export const DUNGEON_LOOT = Object.freeze({
  'mossy-hollow': { bossItem: 'briar-saddle', chestItem: 'thornwood-blade',
    eliteItem: 'sporecap-charm', armorItem: 'mossweave-cloak',
    material: 'briarheart-core', egg: 'nature-egg' },
  'frostfall-crypt': { bossItem: 'rime-harness', chestItem: 'rimebrand',
    eliteItem: 'aurora-pendant', armorItem: 'cryptplate',
    material: 'rime-heart', egg: 'ice-egg' },
  'ember-forge': { bossItem: 'magma-barding', chestItem: 'forgemaster-hammerblade',
    eliteItem: 'emberheart-ring', armorItem: 'obsidian-mail',
    material: 'magma-heart', egg: 'fire-egg' },
  'sunken-tomb': { bossItem: 'gilded-caparison', chestItem: 'pharaoh-khopesh',
    eliteItem: 'scarab-amulet', armorItem: 'sunward-regalia',
    material: 'sunken-heart', egg: 'shadow-egg' },
  'sky-temple': { bossItem: 'tempest-tack', chestItem: 'tempest-edge',
    eliteItem: 'warden-sigil', armorItem: 'stormweave-aegis',
    material: 'tempest-heart', egg: 'lightning-egg' },
});

// -------------------------------------------------------------- inventory
export function defaultInventory() {
  return { items: {}, equipment: { weapon: null, armor: null, accessory: null, dragon: null },
    materials: {}, eggs: {}, upgrades: {}, claimed: {} };
}

function cleanCounts(raw, allowed) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, n] of Object.entries(raw)) {
    if (!allowed[id]) continue;
    const count = clamp(Math.floor(finite(n)), 0, 999);
    if (count > 0) out[id] = count;
  }
  return out;
}

/** Coerce arbitrary saved data into a valid inventory (additive migration). */
export function sanitizeInventory(raw) {
  const inv = defaultInventory();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return inv;
  inv.items = cleanCounts(raw.items, ITEMS);
  inv.materials = cleanCounts(raw.materials, MATERIALS);
  inv.eggs = cleanCounts(raw.eggs, RARE_EGGS);
  if (raw.equipment && typeof raw.equipment === 'object') {
    for (const slot of Object.keys(inv.equipment)) {
      const id = cleanId(raw.equipment[slot]);
      // Only equip what is owned and belongs in the slot.
      if (id && ITEMS[id]?.slot === slot && inv.items[id] > 0)
        inv.equipment[slot] = id;
    }
  }
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const [id, n] of Object.entries(raw.upgrades)) {
      if (!ITEMS[id]) continue;
      const lvl = clamp(Math.floor(finite(n)), 0, 3);
      if (lvl > 0) inv.upgrades[id] = lvl;
    }
  }
  if (raw.claimed && typeof raw.claimed === 'object' && !Array.isArray(raw.claimed)) {
    for (const [key, v] of Object.entries(raw.claimed)) {
      if (v === true && typeof key === 'string' && key.length <= 120)
        inv.claimed[key] = true;
    }
  }
  return inv;
}

/** Combined functional stats from equipped items (+ upgrade levels). */
export function equipmentStats(inventory) {
  const inv = sanitizeInventory(inventory);
  const stats = {
    swordDamageMul: 1, abilityDamageMul: 1, abilityCooldownMul: 1,
    maxHp: 0, damageTakenMul: 1, healMul: 1,
    dragonDamageMul: 1, dragonHpMul: 1, dragonXpMul: 1,
    xpMul: 1, coinMul: 1, equipped: {},
  };
  for (const [slot, id] of Object.entries(inv.equipment)) {
    if (!id) continue;
    const def = ITEMS[id];
    stats.equipped[slot] = def;
    const up = 1 + (inv.upgrades[id] ?? 0) * 0.35; // each upgrade +35% of effect
    for (const [key, value] of Object.entries(def.effects)) {
      if (key === 'maxHp') stats.maxHp += Math.round(value * up);
      else if (key.endsWith('Mul')) stats[key] *= 1 + (value - 1) * up;
    }
  }
  // Sane caps so stacking can never break the game.
  stats.swordDamageMul = clamp(stats.swordDamageMul, 1, 2.2);
  stats.abilityDamageMul = clamp(stats.abilityDamageMul, 1, 2);
  stats.abilityCooldownMul = clamp(stats.abilityCooldownMul, 0.65, 1);
  stats.damageTakenMul = clamp(stats.damageTakenMul, 0.6, 1);
  stats.dragonDamageMul = clamp(stats.dragonDamageMul, 1, 2.2);
  stats.dragonHpMul = clamp(stats.dragonHpMul, 1, 2);
  return stats;
}

export function equipItem(inventory, itemId) {
  const inv = sanitizeInventory(inventory);
  const def = ITEMS[itemId];
  if (!def || !(inv.items[itemId] > 0)) return { ok: false, inventory: inv };
  inv.equipment[def.slot] = inv.equipment[def.slot] === itemId ? null : itemId;
  return { ok: true, inventory: inv, equipped: inv.equipment[def.slot] === itemId };
}

/**
 * Forge upgrade: 2 legendary materials (any) + 2 crystals raise an owned
 * item by one level (max 3), scaling its effects. Mutates the passed
 * progress-like {inventory, crystals}; returns {ok, reason}.
 */
export function upgradeItem(progress, itemId) {
  const inv = sanitizeInventory(progress?.inventory);
  progress.inventory = inv;
  if (!ITEMS[itemId] || !(inv.items[itemId] > 0)) return { ok: false, reason: 'not-owned' };
  const level = inv.upgrades[itemId] ?? 0;
  if (level >= 3) return { ok: false, reason: 'max-level' };
  const materialTotal = Object.values(inv.materials).reduce((s, n) => s + n, 0);
  if (materialTotal < 2) return { ok: false, reason: 'need-materials' };
  if ((progress.crystals ?? 0) < 2) return { ok: false, reason: 'need-crystals' };
  let need = 2;
  for (const id of Object.keys(inv.materials)) {
    const take = Math.min(need, inv.materials[id]);
    inv.materials[id] -= take; need -= take;
    if (inv.materials[id] <= 0) delete inv.materials[id];
    if (!need) break;
  }
  progress.crystals -= 2;
  inv.upgrades[itemId] = level + 1;
  return { ok: true, level: level + 1 };
}

// ---------------------------------------------------------------- rewards
/**
 * Reward bundle for a dungeon source. First clear pays full and carries
 * the unique item/egg/material; replays pay REPLAY_RATE and only roll
 * consumable extras. `rng` injectable for tests.
 */
export const REPLAY_RATE = 0.35;
export function dungeonReward(def, { source = 'mainChest', firstClear = true,
  rng = Math.random } = {}) {
  const tier = clamp(Math.floor(finite(def?.tier, 1)) || 1, 1, 5);
  const loot = DUNGEON_LOOT[def?.id] ?? {};
  const base = def?.reward ?? { xp: 100 * tier, coins: 120 * tier, crystals: tier };
  const rate = firstClear ? 1 : REPLAY_RATE;
  const share = { boss: 0.55, mainChest: 1, eliteChest: 0.45, sideChest: 0.22 }[source] ?? 0.3;
  const reward = {
    source, firstClear, tier,
    xp: Math.round(base.xp * share * rate),
    coins: Math.round(base.coins * share * rate),
    crystals: Math.max(source === 'sideChest' && !firstClear ? 0 : 1,
      Math.round(base.crystals * share * rate)),
    dragonXp: Math.round((40 + tier * 35) * share * (firstClear ? 1 : 0.5)),
    items: [], materials: {}, eggs: {},
  };
  if (firstClear) {
    if (source === 'boss' && loot.bossItem) reward.items.push(loot.bossItem);
    if (source === 'mainChest') {
      if (loot.chestItem) reward.items.push(loot.chestItem);
      if (loot.armorItem) reward.items.push(loot.armorItem);
      if (loot.egg) reward.eggs[loot.egg] = 1;
    }
    if (source === 'eliteChest' && loot.eliteItem) reward.items.push(loot.eliteItem);
    if ((source === 'boss' || source === 'mainChest') && loot.material)
      reward.materials[loot.material] = source === 'boss' ? 1 : 1;
    if (source === 'eliteChest' && loot.material && rng() < 0.5)
      reward.materials[loot.material] = 1;
  } else {
    // Replay: materials/eggs stay rare, uniques never repeat.
    if (loot.material && rng() < 0.22 + tier * 0.04)
      reward.materials[loot.material] = 1;
    if (source === 'mainChest' && loot.egg && rng() < 0.12)
      reward.eggs[loot.egg] = 1;
  }
  return reward;
}

/**
 * Claim a reward exactly once. `progress` is the combat progress object
 * ({inventory, ...}); the claim key is recorded in the saved inventory
 * BEFORE loot is added, so a crash/reload can never double-pay.
 * Returns the applied reward, or null when already claimed.
 */
export function claimReward(progress, claimKey, reward) {
  if (!progress || typeof progress !== 'object' || !claimKey || !reward)
    return null;
  progress.inventory = sanitizeInventory(progress.inventory);
  const inv = progress.inventory;
  if (inv.claimed[claimKey]) return null;
  inv.claimed[claimKey] = true;
  const applied = { ...reward, items: [], materials: {}, eggs: {} };
  for (const id of reward.items ?? []) {
    if (!ITEMS[id]) continue;
    if (inv.items[id] > 0) {
      // Unique already owned (e.g. legacy save): convert to crystals
      // instead of duplicating the item.
      applied.crystals = (applied.crystals ?? 0) + 3;
      applied.converted = [...(applied.converted ?? []), id];
      continue;
    }
    inv.items[id] = 1;
    applied.items.push(id);
    // Auto-equip into an empty slot so the reward is felt immediately.
    const slot = ITEMS[id].slot;
    if (!inv.equipment[slot]) inv.equipment[slot] = id;
  }
  for (const [id, n] of Object.entries(reward.materials ?? {})) {
    if (!MATERIALS[id] || !(n > 0)) continue;
    inv.materials[id] = (inv.materials[id] ?? 0) + Math.floor(n);
    applied.materials[id] = Math.floor(n);
  }
  for (const [id, n] of Object.entries(reward.eggs ?? {})) {
    if (!RARE_EGGS[id] || !(n > 0)) continue;
    inv.eggs[id] = (inv.eggs[id] ?? 0) + Math.floor(n);
    applied.eggs[id] = Math.floor(n);
  }
  return applied;
}

/** Human-readable one-line summary of an applied reward. */
export function rewardSummary(reward) {
  if (!reward) return '';
  const parts = [];
  if (reward.xp) parts.push(`+${reward.xp} XP`);
  if (reward.dragonXp) parts.push(`🐉 +${reward.dragonXp} dragon XP`);
  if (reward.coins) parts.push(`🪙 +${reward.coins}`);
  if (reward.crystals) parts.push(`💎 +${reward.crystals}`);
  for (const id of reward.items ?? []) parts.push(`${ITEMS[id].icon} ${ITEMS[id].name}`);
  for (const [id, n] of Object.entries(reward.materials ?? {}))
    parts.push(`${MATERIALS[id].icon} ${MATERIALS[id].name} ×${n}`);
  for (const [id, n] of Object.entries(reward.eggs ?? {}))
    parts.push(`${RARE_EGGS[id].icon} ${RARE_EGGS[id].name} ×${n}`);
  return parts.join(' · ');
}
