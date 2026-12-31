// V9 Stages 10-13: palace progression, UI lanes, performance broadphase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PALACE_LEVELS, PALACE_TROPHIES, PALACE_THRESHOLDS, palaceRenown,
  eligibleLevel, syncPalace, restoreNextLevel, claimPalaceCache,
  pendingCaches, sanitizePalace, doorUnlocked, roomUnlocked,
  healRateForLevel,
} from '../src/world/palace-progression.js';
import {
  SANCTUARY_SLOTS, stableCapacity, unlockedSlots, assignPerches,
} from '../src/dragon/stable-core.js';
import { palaceRoomAt } from '../src/world/palace-core.js';
import { createSave, defaultState, addDragon } from '../src/dragon/save.js';
import {
  nearColliders, nearCollidersInto, colliderIndexStats,
  invalidateColliderIndex,
} from '../src/world/collision.js';
import { DUNGEON_DEFS, MAX_DUNGEON_ENEMIES, buildLayout } from '../src/dungeon/core.js';

const bossState = (n) => {
  const state = defaultState();
  PALACE_TROPHIES.slice(0, n).forEach((t) => {
    state.world.dungeons[t.dungeonId] =
      { completed: true, solved: true, chestOpened: true, bossDefeated: true, clears: 1 };
  });
  return state;
};
function fakeStore(initial) {
  return {
    v: initial === undefined ? null : JSON.stringify(initial),
    getItem() { return this.v; },
    setItem(k, v) { this.v = v; },
  };
}

// ---- Stage 10: progression ---------------------------------------------
test('palace levels: thresholds crossed one boss at a time', () => {
  for (let n = 0; n <= 5; n++)
    assert.equal(eligibleLevel(bossState(n)), n + 1, `${n} bosses`);
  assert.equal(PALACE_LEVELS.length, 7);
  assert.equal(PALACE_THRESHOLDS[6], 580);
});

test('achievements top up renown and can restore ahead of bosses', () => {
  const state = defaultState();
  addDragon(state, { id: 'd1', species: 'Sproutwing', level: 2 });
  addDragon(state, { id: 'legend-inferno', legendaryId: 'inferno', level: 5 });
  // (set after addDragon: its sanitize would drop unknown quest ids)
  state.world.completedQuests = Array.from({ length: 10 }, (_, i) => 'q' + i);
  state.world.treasures = ['a', 'b', 'c'];
  const r = palaceRenown(state);
  assert.equal(r.parts.quests, 80);
  assert.equal(r.parts.treasures, 18);
  assert.equal(r.parts.legendaries, 30);
  assert.ok(r.total >= 100, 'renown ' + r.total);
  assert.equal(eligibleLevel(state), 2);
  // Replay clears count, capped.
  const s2 = bossState(1);
  s2.world.dungeons['mossy-hollow'].clears = 99;
  assert.equal(palaceRenown(s2).parts.replayClears, 60);
});

test('restore one wing at a time, mirrors stable.palaceLevel, saves', () => {
  const state = bossState(3);
  assert.equal(syncPalace(state).level, 1);
  assert.equal(syncPalace(state).canRestore, true);
  assert.equal(restoreNextLevel(state), 2);
  assert.equal(state.stable.palaceLevel, 2);
  assert.equal(restoreNextLevel(state), 3);
  assert.equal(restoreNextLevel(state), 4);
  assert.equal(restoreNextLevel(state), null, 'no renown for level 5');
  assert.equal(state.palace.level, 4);
  // Save round-trip keeps level + trophies exactly.
  const store = fakeStore();
  createSave(store).persist(state);
  const loaded = createSave(store).load();
  assert.equal(loaded.palace.level, 4);
  assert.equal(loaded.stable.palaceLevel, 4);
  assert.deepEqual(loaded.palace.trophies,
    PALACE_TROPHIES.slice(0, 3).map((t) => t.dungeonId));
});

test('trophies derive from dungeon bosses and are never lost', () => {
  const state = bossState(2);
  const snap = syncPalace(state);
  assert.deepEqual(snap.trophies.map((t) => t.earned),
    [true, true, false, false, false]);
  // Even if world state is later wiped, earned trophies stay.
  state.world.dungeons = {};
  assert.equal(syncPalace(state).trophies.filter((t) => t.earned).length, 2);
  // Junk trophy ids are sanitized away.
  state.palace.trophies = ['mossy-hollow', 'nope', 42, 'mossy-hollow'];
  assert.deepEqual(sanitizePalace(state).trophies, ['mossy-hollow']);
});

test('rooms and doors unlock by palace level; healing strengthens', () => {
  assert.equal(roomUnlocked('equipment', 1), false);
  assert.equal(roomUnlocked('equipment', 2), true);
  assert.equal(roomUnlocked('treasure', 2), false);
  assert.equal(roomUnlocked('treasure', 3), true);
  for (const id of ['mission', 'healing', 'throne', 'sanctuary', 'courtyard'])
    assert.equal(roomUnlocked(id, 1), true, id + ' open from the start');
  assert.equal(doorUnlocked('equipment', 1), false);
  assert.equal(doorUnlocked('treasure', 3), true);
  assert.equal(doorUnlocked('treasure-side', 2), false);
  assert.equal(doorUnlocked('gate', 1), true);
  assert.ok(healRateForLevel(6) > healRateForLevel(4));
  assert.ok(healRateForLevel(4) > healRateForLevel(1));
});

test('renown caches claim once per restored level', () => {
  const state = bossState(2);
  restoreNextLevel(state); restoreNextLevel(state);
  assert.deepEqual(pendingCaches(state), [2, 3]);
  assert.deepEqual(claimPalaceCache(state, 2), { coins: 150, crystals: 2 });
  assert.equal(claimPalaceCache(state, 2), null, 'no double claim');
  assert.equal(claimPalaceCache(state, 6), null, 'not restored yet');
  assert.deepEqual(pendingCaches(state), [3]);
  const store = fakeStore();
  createSave(store).persist(state);
  assert.deepEqual(createSave(store).load().palace.claimedCaches, [2]);
});

test('sanctuary capacity expands through the palaceLevel hook', () => {
  assert.deepEqual(stableCapacity(1), { adult: 6, baby: 10, total: 16 });
  assert.deepEqual(stableCapacity(2), { adult: 6, baby: 12, total: 18 });
  assert.deepEqual(stableCapacity(3), { adult: 7, baby: 13, total: 20 });
  assert.deepEqual(stableCapacity(4), { adult: 7, baby: 15, total: 22 });
  assert.deepEqual(stableCapacity(5), { adult: 8, baby: 17, total: 25 });
  assert.deepEqual(stableCapacity(6), { adult: 8, baby: 18, total: 26 });
  for (const s of SANCTUARY_SLOTS)
    assert.equal(palaceRoomAt(s.x, s.z), 'sanctuary', s.id);
  assert.equal(new Set(SANCTUARY_SLOTS.map((s) => s.id)).size,
    SANCTUARY_SLOTS.length, 'slot ids unique');
  // Extra dragons beyond base capacity get perches once restored.
  const babies = Array.from({ length: 14 }, (_, i) => ({
    id: 'b' + i, name: 'B' + i, species: 'Sproutwing', rarity: 'Rare', level: 2,
  }));
  const collection = [{ id: 'zephyra', name: 'Zephyra', rarity: 'Legendary', level: 3 },
    ...babies];
  const at1 = assignPerches(collection,
    { assignments: {}, selectedId: null, released: [], palaceLevel: 1 });
  assert.equal(at1.unassigned.length, 4, 'overflow at level 1');
  const at4 = assignPerches(collection,
    { assignments: {}, selectedId: null, released: [], palaceLevel: 4 });
  assert.equal(at4.unassigned.length, 0, 'all perched at level 4');
  assert.equal(unlockedSlots(6).length, 26);
});

test('old saves migrate: palace defaults, boss trophies backfilled', () => {
  const old = { dragons: [], world: { dungeons: {
    'ember-forge': { completed: true, solved: true, chestOpened: true },
  } } };
  const loaded = createSave(fakeStore(old)).load();
  assert.equal(loaded.palace.level, 1);
  assert.deepEqual(loaded.palace.trophies, ['ember-forge']);
  assert.equal(loaded.stable.palaceLevel, 1);
  assert.equal(eligibleLevel(loaded), 2, 'restoration waiting at the board');
});

// ---- Stage 11: UI lane contract (layout verified headless too) ---------
test('UI lanes: prompts/commands/abilities stack without sharing space', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  for (const v of ['--lane-combat', '--lane-command', '--lane-prompt',
                   '--lane-prompt2', '--centerw', '--side'])
    assert.ok(css.includes(v), v);
  assert.ok(css.includes('#palacepanel'), 'palace panel styled');
  assert.ok(css.includes('body:has(#dungeontracker:not([hidden]))'),
    'dungeon tracker pushes dragon card down');
  for (const mq of ['max-width:1100px', 'max-width:900px',
                    'max-height:700px', 'max-width:760px'])
    assert.ok(css.includes(mq), mq);
});

// ---- Stage 12: performance ----------------------------------------------
test('collision broadphase matches brute force and stays local', () => {
  // Deterministic pseudo-random registry: circles + segments + dynamic.
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const colliders = [];
  for (let i = 0; i < 900; i++)
    colliders.push({ x: rnd() * 800 - 400, z: rnd() * 800 - 400, r: 0.5 + rnd() * 2, top: 10 });
  for (let i = 0; i < 80; i++) {
    const x = rnd() * 800 - 400, z = rnd() * 800 - 400;
    colliders.push({ seg: true, x1: x, z1: z, x2: x + rnd() * 30 - 15,
      z2: z + rnd() * 30 - 15, x, z, r: 0.45, top: 12 });
  }
  colliders.push({ x: 5, z: 5, r: 1.5, top: 8, own: true });
  colliders.push({ x: -5, z: -5, r: 1, top: 8, dynamic: true });
  colliders.push({ x: 0, z: 0, r: 2, top: 8, enabled: false });

  const brute = (x, z, range) => colliders.filter((c) => {
    if (c.enabled === false) return false;
    const reach = range + c.r;
    if (c.seg)
      return !(x < Math.min(c.x1, c.x2) - reach || x > Math.max(c.x1, c.x2) + reach ||
               z < Math.min(c.z1, c.z2) - reach || z > Math.max(c.z1, c.z2) + reach);
    return Math.abs(x - c.x) <= reach && Math.abs(z - c.z) <= reach;
  });
  const scratch = [];
  for (const [x, z, range] of [[0, 0, 3.2], [100, -200, 10], [-350, 350, 4],
                               [720, 720, 3.4], [5, 5, 2], [-400, -400, 12]]) {
    const got = nearCollidersInto(colliders, x, z, range, scratch);
    assert.equal(got, scratch, 'reuses caller scratch array');
    assert.deepEqual(new Set(got), new Set(brute(x, z, range)),
      `query ${x},${z},${range}`);
  }
  const stats = colliderIndexStats(colliders);
  assert.equal(stats.total, colliders.length);
  assert.equal(stats.dynamic, 2);
  assert.ok(stats.avgCandidates < colliders.length / 8,
    `avg candidates ${stats.avgCandidates.toFixed(1)} of ${stats.total}`);
  // Length change rebuilds; explicit invalidation works.
  colliders.push({ x: 0, z: 3, r: 1, top: 5 });
  assert.ok(nearColliders(colliders, 0, 0, 3.2).length >= 1);
  invalidateColliderIndex(colliders);
  assert.ok(nearColliders(colliders, 0, 0, 3.2).length >= 1);
});

test('dungeon enemy cap covers every layout spawn set', () => {
  assert.ok(MAX_DUNGEON_ENEMIES >= 10);
  for (const def of DUNGEON_DEFS) {
    const layout = buildLayout(def);
    assert.ok(layout.spawns.length <= MAX_DUNGEON_ENEMIES, def.id);
    assert.equal(layout.spawns.filter((s) => s.boss).length, 1, def.id);
  }
});
