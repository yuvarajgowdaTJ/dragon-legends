// V9 Stage 3: Dragon Sanctuary stable — perch assignment, ownership
// switching, rename, non-destructive release, save round-trip/no-dupe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SANCTUARY_SLOTS, slotById, stableCapacity, assignPerches,
  sanctuaryDisplay, releaseFromStable, assignToStable,
  setStableSelected, dragonKind, dragonElement, dragonHealth,
} from '../src/dragon/stable-core.js';
import {
  createSave, defaultState, addDragon, setActive, renameDragon,
} from '../src/dragon/save.js';
import { palaceRoomAt } from '../src/world/palace-core.js';

const baby = (id, extra = {}) => ({
  id, name: 'Pip' + id, species: 'Sproutwing', rarity: 'Rare', age: 'Baby',
  level: 3, xp: 40, eggId: 'meadow',
  palette: { body: '#bfe8a8', belly: '#fff3d6', accent: '#4db2ff', wing: '#3f9a5c' },
  ...extra,
});
const legend = (id, legendaryId, extra = {}) => ({
  id, name: legendaryId, species: 'X', element: 'Fire', rarity: 'Legendary',
  age: 'Legendary', level: 5, xp: 10, legendaryId, ...extra,
});
// eggs.collection() shape: Zephyra first, then owned records.
const collectionOf = (state) => [
  { id: 'zephyra', name: 'Zephyra', species: 'Azure Crestwing', element: 'Sky',
    rarity: 'Legendary', age: 'Adult', level: state.zephyraProg.level,
    xp: state.zephyraProg.xp, active: state.activeId === 'zephyra' },
  ...state.dragons.map((d) => ({ ...d, active: state.activeId === d.id })),
];
function fakeStore(initial) {
  return {
    v: initial === undefined ? null : JSON.stringify(initial),
    getItem() { return this.v; },
    setItem(k, v) { this.v = v; },
  };
}

test('slots live inside the sanctuary room and cover every ownable dragon', () => {
  for (const s of SANCTUARY_SLOTS)
    assert.equal(palaceRoomAt(s.x, s.z), 'sanctuary', s.id);
  // Zephyra + 5 legendaries; 10 baby eggs.
  assert.deepEqual(stableCapacity(1), { adult: 6, baby: 10, total: 16 });
  assert.equal(new Set(SANCTUARY_SLOTS.map((s) => s.id)).size, SANCTUARY_SLOTS.length);
});

test('auto-assignment: adults to nests, babies to perches, nobody twice', () => {
  const state = defaultState();
  addDragon(state, legend('legend-inferno', 'inferno'));
  addDragon(state, legend('legend-frostbane', 'frostbane'));
  addDragon(state, baby('d1')); addDragon(state, baby('d2')); addDragon(state, baby('d3'));
  const { assignments, unassigned } = assignPerches(collectionOf(state), state.stable);
  assert.deepEqual(unassigned, []);
  assert.equal(Object.keys(assignments).length, 6); // Zephyra + 2 + 3
  assert.equal(new Set(Object.values(assignments)).size, 6, 'no slot double-booked');
  for (const [id, slotId] of Object.entries(assignments)) {
    const entry = collectionOf(state).find((d) => d.id === id);
    assert.equal(slotById(slotId).kind, dragonKind(entry), `${id} kind matches slot`);
  }
});

test('saved assignments are kept exactly; invalid ones are repaired', () => {
  const state = defaultState();
  addDragon(state, baby('d1')); addDragon(state, baby('d2'));
  state.stable.assignments = {
    d1: 'cushion-e',               // valid: kept
    d2: 'nest-sw',                 // wrong kind for a baby: repaired
    ghost: 'nest-se',              // not owned: dropped
    zephyra: 'cushion-e',          // slot clash + wrong kind: repaired
  };
  const { assignments } = assignPerches(collectionOf(state), state.stable);
  assert.equal(assignments.d1, 'cushion-e');
  assert.equal(slotById(assignments.d2).kind, 'baby');
  assert.equal(slotById(assignments.zephyra).kind, 'adult');
  assert.ok(!('ghost' in assignments));
  assert.equal(new Set(Object.values(assignments)).size, 3);
});

test('full stable: overflow is unassigned but still owned', () => {
  const state = defaultState();
  for (let i = 0; i < 12; i++) addDragon(state, baby('d' + i));
  const { assignments, unassigned } = assignPerches(collectionOf(state), state.stable);
  assert.equal(Object.keys(assignments).length, 11); // Zephyra + 10 babies
  assert.equal(unassigned.length, 2);
  assert.equal(state.dragons.length, 12, 'overflow dragons are not deleted');
});

test('display: active companion is a marker, never a duplicated body', () => {
  const state = defaultState();
  addDragon(state, legend('legend-inferno', 'inferno'));
  addDragon(state, baby('d1'));
  const { assignments } = assignPerches(collectionOf(state), state.stable);
  // Legendary active: it is embodied in the world; Zephyra + baby display.
  let disp = sanctuaryDisplay(collectionOf(state), assignments, 'legend-inferno');
  assert.deepEqual(disp.markers, ['legend-inferno']);
  assert.deepEqual(new Set(disp.displayed), new Set(['zephyra', 'd1']));
  // Baby active: baby embodied + Zephyra embodied as the adult slot.
  disp = sanctuaryDisplay(collectionOf(state), assignments, 'd1');
  assert.deepEqual(new Set(disp.markers), new Set(['zephyra', 'd1']));
  assert.deepEqual(disp.displayed, ['legend-inferno']);
  // Zephyra active: only she is a marker.
  disp = sanctuaryDisplay(collectionOf(state), assignments, 'zephyra');
  assert.deepEqual(disp.markers, ['zephyra']);
  assert.equal(disp.displayed.length, 2);
});

test('switching active preserves identity/progression and never duplicates', () => {
  const state = defaultState();
  addDragon(state, legend('legend-inferno', 'inferno', { name: 'Ember', level: 7, xp: 33 }));
  addDragon(state, baby('d1', { name: 'Momo', level: 4, xp: 12 }));
  const before = structuredClone(state.dragons);
  for (const id of ['legend-inferno', 'd1', 'zephyra', 'legend-inferno']) {
    setActive(state, id);
    const { assignments } = assignPerches(collectionOf(state), state.stable);
    assert.equal(Object.keys(assignments).length, 3);
    const disp = sanctuaryDisplay(collectionOf(state), assignments, state.activeId);
    assert.equal(disp.displayed.length + disp.markers.length, 3,
      'every dragon accounted for exactly once');
  }
  assert.deepEqual(state.dragons, before, 'records untouched by switching');
  assert.equal(state.activeId, 'legend-inferno');
});

test('rename keeps id/progression/appearance; blank rename ignored', () => {
  const state = defaultState();
  addDragon(state, baby('d1', { name: 'Pip' }));
  renameDragon(state, 'd1', '  Sprout  ');
  let d = state.dragons.find((x) => x.id === 'd1');
  assert.equal(d.name, 'Sprout');
  assert.equal(d.level, 3); assert.equal(d.xp, 40);
  assert.equal(d.palette.body, '#bfe8a8');
  renameDragon(state, 'd1', '   ');
  d = state.dragons.find((x) => x.id === 'd1');
  assert.equal(d.name, 'Sprout');
});

test('release frees the perch only; dragon stays owned and can return', () => {
  const state = defaultState();
  addDragon(state, baby('d1', { name: 'Momo' }));
  let { assignments } = assignPerches(collectionOf(state), state.stable);
  assert.ok(assignments.d1);
  releaseFromStable(state, 'd1');
  ({ assignments } = assignPerches(collectionOf(state), state.stable));
  assert.ok(!assignments.d1, 'perch freed');
  const d = state.dragons.find((x) => x.id === 'd1');
  assert.ok(d && d.name === 'Momo' && d.level === 3, 'still owned, progression kept');
  // Releasing the active companion does not un-activate or delete it.
  setActive(state, 'd1');
  releaseFromStable(state, 'd1');
  assert.equal(state.activeId, 'd1');
  assert.equal(state.dragons.length, 1);
  // Assign back: auto perch returns.
  assignToStable(state, 'd1', null);
  ({ assignments } = assignPerches(collectionOf(state), state.stable));
  assert.ok(assignments.d1, 'assigned back to a perch');
});

test('save round-trip: assignments, selection, release, active restored, no dupes', () => {
  const store = fakeStore();
  const save = createSave(store);
  const state = defaultState();
  addDragon(state, legend('legend-eclipse', 'eclipse', { name: 'Umbra', level: 9, xp: 5 }));
  addDragon(state, baby('d1', { name: 'Nixie' }));
  addDragon(state, baby('d2'));
  setActive(state, 'legend-eclipse');
  const { assignments } = assignPerches(collectionOf(state), state.stable);
  state.stable.assignments = { ...assignments };
  releaseFromStable(state, 'd2');
  setStableSelected(state, 'd1');
  assert.ok(save.persist(state));

  const loaded = createSave(store).load();
  assert.equal(loaded.dragons.length, 3, 'no duplicated dragons after reload');
  assert.equal(new Set(loaded.dragons.map((d) => d.id)).size, 3);
  assert.equal(loaded.activeId, 'legend-eclipse');
  assert.equal(loaded.stable.selectedId, 'd1');
  assert.deepEqual(loaded.stable.released, ['d2']);
  const again = assignPerches(collectionOf(loaded), loaded.stable);
  assert.equal(again.assignments.zephyra, assignments.zephyra, 'Zephyra perch restored');
  assert.equal(again.assignments['legend-eclipse'], assignments['legend-eclipse']);
  assert.equal(again.assignments.d1, assignments.d1);
  assert.ok(!again.assignments.d2, 'released dragon stays released after restart');
  const umbra = loaded.dragons.find((d) => d.id === 'legend-eclipse');
  assert.equal(umbra.name, 'Umbra'); assert.equal(umbra.level, 9); assert.equal(umbra.xp, 5);
  // Persisting the loaded state again is stable (idempotent).
  const store2 = fakeStore();
  createSave(store2).persist(loaded);
  assert.deepEqual(createSave(store2).load().stable, loaded.stable);
});

test('old saves without stable migrate; corrupt stable is sanitized', () => {
  const old = createSave(fakeStore({
    dragons: [{ id: 'd1', name: 'Old', level: 2 }], activeId: 'd1',
  })).load();
  assert.deepEqual(old.stable, { assignments: {}, selectedId: null, released: [], palaceLevel: 1 });
  assert.equal(old.dragons.length, 1);

  const corrupt = createSave(fakeStore({
    dragons: [{ id: 'd1' }, { id: 'd1', name: 'Dupe' }],
    stable: {
      assignments: { d1: 'not-a-slot', zephyra: 'nest-sw', other: 'nest-sw' },
      selectedId: 42, released: ['d1', 'd1', 7], palaceLevel: -3,
    },
  })).load();
  assert.equal(corrupt.dragons.length, 1, 'duplicate ids still deduped');
  assert.equal(corrupt.stable.assignments.zephyra, 'nest-sw');
  assert.ok(!('other' in corrupt.stable.assignments), 'slot clash resolved');
  assert.ok(!('d1' in corrupt.stable.assignments), 'released holds no perch');
  assert.equal(corrupt.stable.selectedId, null);
  assert.deepEqual(corrupt.stable.released, ['d1']);
  assert.equal(corrupt.stable.palaceLevel, 1);
});

test('element and health derivation for the panel', () => {
  assert.equal(dragonElement({ id: 'zephyra' }), 'Sky');
  assert.equal(dragonElement(baby('d1')), 'Nature');
  assert.equal(dragonElement(baby('d2', { species: 'Umbrakit' })), 'Shadow');
  assert.equal(dragonElement(legend('legend-inferno', 'inferno')), 'Fire');
  assert.deepEqual(dragonHealth({ level: 1 }), { hp: 100, maxHp: 100 });
  assert.deepEqual(dragonHealth({ level: 5 }), { hp: 160, maxHp: 160 });
});
