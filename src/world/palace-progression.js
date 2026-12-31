// Dragon Palace progression — pure logic, no THREE/DOM, unit-testable.
//
// Stage 10: the palace is restored section by section. Restoration is
// earned, not bought: defeating dungeon bosses is the main source of
// "renown", and achievements (quests, treasures, dragons collected,
// legendaries awakened, replay clears) top it up, so a player who
// explores can restore a wing slightly ahead of the boss curve — but
// the five boss trophies themselves only ever come from the bosses.
//
//   level 1  Ruined Palace      courtyard, Mission Hall, Healing Hall,
//                               Throne Room, Dragon Sanctuary (base)
//   level 2  First Restoration  Equipment Room unlocked, +2 baby perches
//   level 3  Treasure Wing      Treasure Chamber unlocked, sky roost
//                               (+1 adult, +1 baby), Mission Board II
//   level 4  Royal Restoration  throne dais/banners, stronger healing,
//                               elemental garden (+2 baby)
//   level 5  Elemental Sanctuary fire/ice/storm dragon areas,
//                               +1 adult roost, +2 baby
//   level 6  Grand Palace       grand throne, full trophy hall,
//                               +1 baby (8 adult + 18 baby = 26)
//
// The restored level lives in state.palace.level and is mirrored into
// state.stable.palaceLevel (the Stage 3 hook) so sanctuary capacity
// expands through the existing stable logic. eligibleLevel() is what
// the player has earned; restoring happens at the Mission Hall board
// (or Treasure vault), one wing at a time, and is saved immediately.

export const PALACE_MAX_LEVEL = 6;

// Dungeon boss trophies, in dungeon order. Ids match adventure/core
// DUNGEONS; names match dungeon/core boss names.
export const PALACE_TROPHIES = [
  { dungeonId: 'mossy-hollow', boss: 'Briarheart', title: 'Heartwood Crown',
    color: '#57d977', element: 'Nature' },
  { dungeonId: 'frostfall-crypt', boss: 'The Rime Revenant', title: 'Rimeheart Shard',
    color: '#9fe8ff', element: 'Ice' },
  { dungeonId: 'ember-forge', boss: 'Magmorath', title: 'Forgemaster Core',
    color: '#ff8a3d', element: 'Fire' },
  { dungeonId: 'sunken-tomb', boss: 'Khaemwaset', title: 'Sunken Scarab Seal',
    color: '#ffd85a', element: 'Earth' },
  { dungeonId: 'sky-temple', boss: 'Astrael', title: 'Tempest Feather',
    color: '#b45cff', element: 'Lightning' },
];
const TROPHY_IDS = new Set(PALACE_TROPHIES.map((t) => t.dungeonId));

// Renown needed to restore each level (index = level). One boss (120)
// always crosses exactly one threshold; achievements accelerate.
export const PALACE_THRESHOLDS = [0, 0, 100, 220, 340, 460, 580];

export const PALACE_LEVELS = [
  null,
  { level: 1, name: 'Ruined Palace',
    unlocks: ['Courtyard & fountain', 'Mission Hall', 'Healing Hall',
      'Throne Room', 'Dragon Sanctuary (6 adult + 10 baby)'] },
  { level: 2, name: 'First Restoration',
    unlocks: ['Equipment Room restored & unlocked', '+2 baby perches',
      'Trophy hall gilded in the Throne Room'] },
  { level: 3, name: 'Treasure Wing',
    unlocks: ['Treasure Chamber restored & unlocked',
      'Sky roost (+1 adult, +1 baby)', 'Mission Board II (renown cache)'] },
  { level: 4, name: 'Royal Restoration',
    unlocks: ['Throne dais, banners & braziers', 'Healing Hall strengthened',
      'Elemental garden (+2 baby perches)'] },
  { level: 5, name: 'Elemental Sanctuary',
    unlocks: ['Fire, ice & storm dragon areas in the Sanctuary',
      '+1 adult roost, +2 baby perches'] },
  { level: 6, name: 'Grand Palace',
    unlocks: ['Grand throne & full trophy hall', '+1 baby perch (26 total)',
      'Palace fully restored'] },
];

// Which palace level a room/door needs. Rooms not listed are open from
// the start (preserving Stage 2 access to mission/healing/throne/
// sanctuary); the ruined wings unlock as they are restored.
export const ROOM_MIN_LEVEL = { equipment: 2, treasure: 3 };
export const DOOR_MIN_LEVEL = {
  equipment: 2, treasure: 3, 'treasure-side': 3,
};
export const roomUnlocked = (roomId, level) =>
  level >= (ROOM_MIN_LEVEL[roomId] ?? 1);
export const doorUnlocked = (doorId, level) =>
  level >= (DOOR_MIN_LEVEL[doorId] ?? 1);

// Healing Hall strength by level (HP/s in the pool ring).
export const healRateForLevel = (level) =>
  level >= 6 ? 16 : level >= 4 ? 12 : 7;

// One-time renown cache per restored level, claimed at the Treasure
// vault (level 3+) or Mission board. Claim-keyed in the save.
export const PALACE_CACHES = {
  2: { coins: 150, crystals: 2 },
  3: { coins: 250, crystals: 3 },
  4: { coins: 400, crystals: 4 },
  5: { coins: 600, crystals: 6 },
  6: { coins: 1000, crystals: 10 },
};

const isPlainObject = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Array.isArray(v) ? v.length : 0);
const clampLevel = (v) =>
  Math.min(PALACE_MAX_LEVEL, Math.max(1, Math.floor(Number(v)) || 1));

export function defaultPalace() {
  return { level: 1, trophies: [], claimedCaches: [], seenLevel: 1 };
}

/** Coerce state.palace into a valid shape in place. Never throws. */
export function sanitizePalace(state) {
  const raw = isPlainObject(state?.palace) ? state.palace : {};
  const trophies = Array.isArray(raw.trophies)
    ? [...new Set(raw.trophies.filter((id) => TROPHY_IDS.has(id)))] : [];
  const claimedCaches = Array.isArray(raw.claimedCaches)
    ? [...new Set(raw.claimedCaches
        .map((n) => Math.floor(Number(n)))
        .filter((n) => PALACE_CACHES[n]))]
        .sort((a, b) => a - b)
    : [];
  state.palace = {
    level: clampLevel(raw.level),
    trophies,
    claimedCaches,
    seenLevel: clampLevel(raw.seenLevel ?? raw.level),
  };
  return state.palace;
}

/**
 * Achievement/renown breakdown derived from the whole save. Pure read:
 * bosses come from world.dungeons, the rest from quests/treasures/
 * collection. Replay clears (beyond the first per dungeon) count a
 * little, so re-running dungeons still moves restoration forward.
 */
export function palaceRenown(state) {
  const world = isPlainObject(state?.world) ? state.world : {};
  const dungeons = isPlainObject(world.dungeons) ? world.dungeons : {};
  let bosses = 0, replayClears = 0;
  const trophyIds = [];
  for (const t of PALACE_TROPHIES) {
    const e = dungeons[t.dungeonId];
    if (!isPlainObject(e)) continue;
    if (e.bossDefeated === true || e.completed === true) {
      bosses++; trophyIds.push(t.dungeonId);
    }
    const clears = Math.max(0, Math.floor(Number(e.clears)) || 0);
    replayClears += Math.max(0, clears - 1);
  }
  const dragons = Array.isArray(state?.dragons) ? state.dragons : [];
  const legendaries = dragons.filter((d) => d?.legendaryId).length;
  const parts = {
    bosses: bosses * 120,
    replayClears: Math.min(60, replayClears * 15),
    quests: count(world.completedQuests) * 8,
    treasures: count(world.treasures) * 6,
    dragons: dragons.length * 12,
    legendaries: legendaries * 30,
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { total, parts, bosses, trophyIds, legendaries,
    dragonCount: dragons.length };
}

/** Highest level the player's renown has earned (1..6). */
export function eligibleLevel(state) {
  const { total } = palaceRenown(state);
  let lv = 1;
  for (let l = 2; l <= PALACE_MAX_LEVEL; l++)
    if (total >= PALACE_THRESHOLDS[l]) lv = l;
  return lv;
}

/**
 * Sync derived trophy list + stable.palaceLevel mirror from the save.
 * Trophies are unioned (a trophy once earned is never lost, even if an
 * older world state is merged in). Returns the progression snapshot
 * the UI renders.
 */
export function syncPalace(state) {
  const palace = sanitizePalace(state);
  const renown = palaceRenown(state);
  for (const id of renown.trophyIds)
    if (!palace.trophies.includes(id)) palace.trophies.push(id);
  palace.trophies.sort((a, b) =>
    PALACE_TROPHIES.findIndex((t) => t.dungeonId === a) -
    PALACE_TROPHIES.findIndex((t) => t.dungeonId === b));
  if (isPlainObject(state.stable))
    state.stable.palaceLevel = palace.level;
  const eligible = eligibleLevel(state);
  return {
    level: palace.level,
    eligible,
    canRestore: eligible > palace.level,
    nextLevel: palace.level < PALACE_MAX_LEVEL ? palace.level + 1 : null,
    nextThreshold: palace.level < PALACE_MAX_LEVEL
      ? PALACE_THRESHOLDS[palace.level + 1] : null,
    renown,
    trophies: PALACE_TROPHIES.map((t) => ({
      ...t, earned: palace.trophies.includes(t.dungeonId),
    })),
  };
}

/**
 * Restore the next wing if renown allows. One level per call so each
 * restoration is a moment; returns the new level or null.
 */
export function restoreNextLevel(state) {
  const snap = syncPalace(state);
  if (!snap.canRestore) return null;
  state.palace.level += 1;
  state.palace.seenLevel = state.palace.level;
  syncPalace(state); // mirror into stable.palaceLevel
  return state.palace.level;
}

/** Claim the one-time cache for a restored level. Returns reward|null. */
export function claimPalaceCache(state, level) {
  const palace = sanitizePalace(state);
  const lv = Math.floor(Number(level));
  if (!PALACE_CACHES[lv] || palace.level < lv ||
      palace.claimedCaches.includes(lv)) return null;
  palace.claimedCaches.push(lv);
  palace.claimedCaches.sort((a, b) => a - b);
  return { ...PALACE_CACHES[lv] };
}

/** Unclaimed caches for restored levels, oldest first. */
export function pendingCaches(state) {
  const palace = sanitizePalace(state);
  return Object.keys(PALACE_CACHES).map(Number)
    .filter((lv) => palace.level >= lv && !palace.claimedCaches.includes(lv));
}
