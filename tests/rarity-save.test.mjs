// Run: node --test tests/rarity-save.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RARITIES, totalWeight, rollRarity, rarityByName } from '../src/dragon/rarity.js';
import {
  SAVE_KEY, createSave, addDragon, setActive, renameDragon, markDiscovered,
} from '../src/dragon/save.js';

/** Deterministic RNG (mulberry32) so distribution checks never flake. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    map,
  };
}

test('rarity weights sum to 100', () => {
  assert.equal(totalWeight, 100);
  assert.equal(RARITIES.reduce((s, r) => s + r.weight, 0), 100);
  assert.deepEqual(
    RARITIES.map((r) => [r.name, r.weight, r.color]),
    [
      ['Common', 45, '#b8c4ce'],
      ['Uncommon', 28, '#5fd68a'],
      ['Rare', 15, '#4db2ff'],
      ['Epic', 8, '#b45cff'],
      ['Legendary', 3, '#ffcf4d'],
      ['Mythic', 1, '#ff5fa2'],
    ],
  );
  assert.equal(RARITIES[0].glow, 0.25);
});

test('rollRarity boundaries land in the right tier', () => {
  assert.equal(rollRarity(() => 0).name, 'Common');
  assert.equal(rollRarity(() => 0.4499).name, 'Common');
  assert.equal(rollRarity(() => 0.45).name, 'Uncommon'); // 45/100 edge
  assert.equal(rollRarity(() => 0.73).name, 'Rare'); // 45+28
  assert.equal(rollRarity(() => 0.88).name, 'Epic'); // +15
  assert.equal(rollRarity(() => 0.96).name, 'Legendary'); // +8
  assert.equal(rollRarity(() => 0.99).name, 'Mythic'); // +3
  assert.equal(rollRarity(() => 0.999999).name, 'Mythic');
  assert.equal(rollRarity(() => 1).name, 'Mythic'); // clamped, never crashes
});

test('rollRarity distribution over 200k seeded rolls matches weights', () => {
  const N = 200_000;
  const rand = seeded(20261229);
  const counts = Object.fromEntries(RARITIES.map((r) => [r.name, 0]));
  for (let i = 0; i < N; i++) counts[rollRarity(rand).name]++;

  for (const { name, weight } of RARITIES) {
    const p = weight / 100;
    const observed = counts[name] / N;
    // 6-sigma binomial tolerance (min 0.4pp) — tight, but seed makes it stable.
    const tol = Math.max(6 * Math.sqrt((p * (1 - p)) / N), 0.004);
    assert.ok(
      Math.abs(observed - p) <= tol,
      `${name}: observed ${(observed * 100).toFixed(2)}% vs expected ${weight}% (tol ${(tol * 100).toFixed(2)}pp)`,
    );
  }
});

test('rarityByName is case-insensitive and safe on junk', () => {
  assert.equal(rarityByName('Epic').color, '#b45cff');
  assert.equal(rarityByName(' mythic ').weight, 1);
  assert.equal(rarityByName('Nope'), undefined);
  assert.equal(rarityByName(null), undefined);
  assert.equal(rarityByName(42), undefined);
});

test('save defaults when storage is empty, corrupt, or unavailable', () => {
  const defaults = { discovered: [], dragons: [], activeId: 'zephyra', zephyraFriend: false, zephyraProg: { level: 1, xp: 0 },
    combat: { level: 1, xp: 0, coins: 0, crystals: 0, kills: 0, bossDefeated: false, rareRewards: 0, rareItems: [], inventory: { items: {}, equipment: { weapon: null, armor: null, accessory: null, dragon: null }, materials: {}, eggs: {}, upgrades: {}, claimed: {} } },
    stable: { assignments: {}, selectedId: null, released: [], palaceLevel: 1 },
    palace: { level: 1, trophies: [], claimedCaches: [], seenLevel: 1 },
    world: { regions: ['emerald'], quests: {}, completedQuests: [], treasures: [], collectibles: [], unlocked: ['emerald'], npcsMet: [], dungeons: {}, secrets: [], story: { bosses: [], cinematics: [], finalBoss: false } } };
  assert.deepEqual(createSave(fakeStorage()).load(), defaults);
  assert.deepEqual(createSave(fakeStorage({ [SAVE_KEY]: '{not json' })).load(), defaults);
  assert.deepEqual(createSave(fakeStorage({ [SAVE_KEY]: '"a string"' })).load(), defaults);
  assert.deepEqual(createSave(null).load(), defaults);
  assert.equal(createSave(null).persist(defaults), false);
});

test('save roundtrip: add, rename, set active, discovered, persist, reload', () => {
  const storage = fakeStorage();
  const save = createSave(storage);

  const state = save.load();
  addDragon(state, { id: 'd1', speciesId: 'emberwing', name: 'Ember', rarity: 'Rare' });
  addDragon(state, { id: 'd2', speciesId: 'tidewyrm', name: 'Splash', rarity: 'Common' });
  addDragon(state, { id: 'd1', speciesId: 'emberwing', name: 'Ember', rarity: 'Epic' }); // re-add: replace, no dup
  renameDragon(state, 'd1', '  Cinder  ');
  renameDragon(state, 'd2', '   '); // blank ignored
  renameDragon(state, 'missing', 'Ghost'); // unknown id ignored
  setActive(state, 'd1');
  markDiscovered(state, 'zephyra');
  markDiscovered(state, 'zephyra'); // idempotent
  state.zephyraFriend = true;

  assert.equal(state.dragons.length, 2);
  assert.equal(state.dragons[0].name, 'Cinder');
  assert.equal(state.dragons[0].rarity, 'Epic');
  assert.equal(state.dragons[1].name, 'Splash');
  assert.equal(state.activeId, 'd1');
  assert.deepEqual(state.discovered, ['emberwing', 'tidewyrm', 'zephyra']);

  assert.equal(save.persist(state), true);
  assert.ok(storage.map.has('dragonLegendsV4'));

  const reloaded = createSave(storage).load();
  assert.deepEqual(reloaded, state);
});

test('load merges partial/legacy data safely over defaults', () => {
  const storage = fakeStorage({
    [SAVE_KEY]: JSON.stringify({
      dragons: [{ id: 'd9', name: 'Old' }, { name: 'no id' }, 'junk'],
      discovered: ['emberwing', 'emberwing', 42, null],
      activeId: 123,
      zephyraFriend: 'yes',
    }),
  });
  const state = createSave(storage).load();
  assert.deepEqual(state.dragons, [{ id: 'd9', name: 'Old', level: 1, xp: 0 }]);
  assert.deepEqual(state.discovered, ['emberwing']);
  assert.equal(state.activeId, 'zephyra');
  assert.equal(state.zephyraFriend, false);
});

test('persist survives quota errors and helpers tolerate partial state', () => {
  const quota = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
  assert.equal(createSave(quota).persist({ discovered: [], dragons: [] }), false);

  const partial = {};
  addDragon(partial, { id: 'd1', speciesId: 'emberwing' });
  setActive(partial, 'd1');
  renameDragon(partial, 'd1', 'Pip');
  assert.equal(partial.dragons[0].name, 'Pip');
  assert.equal(partial.activeId, 'd1');
  assert.deepEqual(partial.discovered, ['emberwing']);
  assert.equal(partial.zephyraFriend, false);
});
