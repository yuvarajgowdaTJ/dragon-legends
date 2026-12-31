// localStorage save for Dragon Legends v4: discovered species, owned dragons
// (each with level/xp), which dragon is active, whether Zephyra has been
// befriended, Zephyra's own progression, combat and open-world/story state.
// All helpers sanitize through sanitize() below, so new fields (world.story,
// zephyraProg, dragon level/xp) are never dropped by a helper.
//
// createSave(storage) wraps a Web Storage-like object ({ getItem, setItem });
// the addDragon/setActive/renameDragon/markDiscovered helpers are pure with
// respect to storage/DOM — they mutate the passed state and return it, so the
// caller decides when to persist().

import {sanitizeWorldState,defaultWorldState} from '../adventure/core.js';
import {sanitizeStable,defaultStable} from './stable-core.js';
import {sanitizeInventory,defaultInventory} from '../combat/rewards-core.js';
import {sanitizePalace,defaultPalace,syncPalace} from '../world/palace-progression.js';
export const SAVE_KEY = 'dragonLegendsV4';

export function defaultState() {
  return { discovered: [], dragons: [], activeId: 'zephyra', zephyraFriend: false,
    // Zephyra's own progression (she is not an owned-dragons entry).
    zephyraProg: { level: 1, xp: 0 },
    combat: { level: 1, xp: 0, coins: 0, crystals: 0, kills: 0, bossDefeated: false, rareRewards: 0, rareItems: [], inventory: defaultInventory() },
    // V9 Dragon Sanctuary stable: perch assignments/selection/releases.
    stable: defaultStable(),
    // V9 Stage 10 palace restoration (level/trophies/caches).
    palace: defaultPalace(),
    world: defaultWorldState() };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Coerce arbitrary parsed/stored data into a valid state, in place. */
function sanitize(state) {
  if (!isPlainObject(state)) return defaultState();
  state.discovered = Array.isArray(state.discovered)
    ? [...new Set(state.discovered.filter((id) => typeof id === 'string' && id))]
    : [];
  const num = (v, d, min=0) => Number.isFinite(v) ? Math.max(min, Math.floor(v)) : d;
  // Owned dragons: keep every other field, guarantee level >= 1, xp >= 0
  // (old saves without progression migrate to level 1 / xp 0).
  // Dedupe by id (later entry wins, like addDragon's replace): a save
  // written by an older/duplicated write must not resurrect two copies
  // of the same dragon in the collection.
  const rawDragons = Array.isArray(state.dragons) ? state.dragons : [];
  const byId = new Map();
  for (const d of rawDragons) {
    if (!isPlainObject(d) || typeof d.id !== 'string' || !d.id) continue;
    const merged = { ...byId.get(d.id), ...d };
    merged.level = num(merged.level, 1, 1);
    merged.xp = num(merged.xp, 0);
    byId.set(d.id, merged);
  }
  state.dragons = [...byId.values()];
  if (typeof state.activeId !== 'string' || !state.activeId) state.activeId = 'zephyra';
  state.zephyraFriend = state.zephyraFriend === true;
  const zp = isPlainObject(state.zephyraProg) ? state.zephyraProg : {};
  state.zephyraProg = { level: num(zp.level, 1, 1), xp: num(zp.xp, 0) };
  // V6 combat progression (additive: old V4/V5 saves load unchanged).
  const c = isPlainObject(state.combat) ? state.combat : {};
  state.combat = {
    level: num(c.level, 1, 1), xp: num(c.xp, 0), coins: num(c.coins, 0),
    crystals: num(c.crystals, 0), kills: num(c.kills, 0),
    bossDefeated: c.bossDefeated === true,
    rareRewards: num(c.rareRewards, 0),
    rareItems: Array.isArray(c.rareItems)
      ? [...new Set(c.rareItems.filter((r) => typeof r === 'string' && r))] : [],
    // V9 Stage 9 inventory/equipment/claims (additive: old saves migrate).
    inventory: sanitizeInventory(c.inventory),
  };
  sanitizeStable(state); // V9 stable assignments (additive, old saves migrate)
  state.world=sanitizeWorldState(state.world);
  sanitizePalace(state); // V9 Stage 10 palace restoration (additive)
  // Trophies derive from defeated dungeon bosses; stable.palaceLevel
  // mirrors the restored palace level (sanctuary capacity hook).
  syncPalace(state);
  return state;
}

/**
 * @param {{getItem: Function, setItem: Function} | null} [storage]
 *   Defaults to globalThis.localStorage; pass a fake in tests. May be
 *   undefined/null where storage is unavailable — load/persist then degrade
 *   to defaults / a no-op instead of throwing.
 */
export function createSave(storage = globalThis.localStorage) {
  return {
    key: SAVE_KEY,

    /** Load and merge saved state over the defaults. Never throws. */
    load() {
      let raw = null;
      try {
        raw = storage?.getItem(SAVE_KEY);
      } catch {
        return defaultState(); // storage blocked (private mode, permissions…)
      }
      if (!raw) return defaultState();
      try {
        const parsed = JSON.parse(raw);
        if (!isPlainObject(parsed)) return defaultState();
        // Keep unknown fields (forward compatibility), then fix known ones.
        return sanitize({ ...defaultState(), ...parsed });
      } catch {
        return defaultState(); // corrupted JSON
      }
    },

    /** Persist state. Returns true on success, false on quota/blocked errors. */
    persist(state) {
      try {
        storage?.setItem(SAVE_KEY, JSON.stringify(sanitize({ ...state })));
        return Boolean(storage);
      } catch {
        return false; // quota exceeded or storage unavailable
      }
    },
  };
}

/** Record a species id as discovered (idempotent). Mutates + returns state. */
export function markDiscovered(state, speciesId) {
  sanitize(state);
  if (typeof speciesId === 'string' && speciesId && !state.discovered.includes(speciesId)) {
    state.discovered.push(speciesId);
  }
  return state;
}

/**
 * Add a dragon ({ id, name?, speciesId?/species?, rarity?, ... }). Re-adding
 * an existing id replaces that entry instead of duplicating it. Also marks
 * its species (or id) as discovered. Mutates + returns state.
 */
export function addDragon(state, dragon) {
  sanitize(state);
  if (!isPlainObject(dragon) || typeof dragon.id !== 'string' || !dragon.id) return state;
  const i = state.dragons.findIndex((d) => d.id === dragon.id);
  if (i >= 0) state.dragons[i] = { ...state.dragons[i], ...dragon };
  else state.dragons.push({ ...dragon });
  markDiscovered(state, dragon.speciesId ?? dragon.species ?? dragon.id);
  return state;
}

/** Set the active dragon id (e.g. 'zephyra' or an owned dragon's id). */
export function setActive(state, id) {
  sanitize(state);
  if (typeof id === 'string' && id) state.activeId = id;
  return state;
}

/** Rename an owned dragon; blank names are ignored, names capped at 40 chars. */
export function renameDragon(state, id, name) {
  sanitize(state);
  const clean = typeof name === 'string' ? name.trim().slice(0, 40) : '';
  const dragon = state.dragons.find((d) => d.id === id);
  if (dragon && clean) dragon.name = clean;
  return state;
}
