// V9 Stage 1+2: Dragon Palace layout/collision/doors + bug regressions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PALACE, PALACE_ROOMS, PALACE_DOORS, PALACE_WALLS, palaceRoomAt,
  reachableRooms, createDoorState, toggleDoor, stepDoor,
  doorColliderEnabled, doorwayBlocked, wallCollider, doorCollider,
} from '../src/world/palace-core.js';
import {
  colliderDistance, colliderBlocksPoint, nearColliders, resolveColliders,
} from '../src/world/collision.js';
import { heightAt } from '../src/world/terrain.js';
import { FAST_TRAVEL_POINTS } from '../src/world/regions.js';
import { createSave } from '../src/dragon/save.js';

const wallColliders = PALACE_WALLS.map(wallCollider);

test('palace plateau is dead flat at floor height across the footprint', () => {
  for (const [lx, lz] of [[0, 0], [-34, -34], [34, 34], [0, -34], [-30, 16], [30, 16]])
    assert.equal(heightAt(PALACE.x + lx, PALACE.z + lz), PALACE.y, `(${lx},${lz})`);
});

test('every room is reachable from outside through the door graph', () => {
  const seen = reachableRooms();
  for (const r of PALACE_ROOMS) assert.ok(seen.has(r.id), r.id);
});

test('gate and sanctuary doors are wide enough to ride a dragon through', () => {
  const gate = PALACE_DOORS.find((d) => d.id === 'gate');
  assert.ok(gate.width >= 12 && gate.height >= 10, 'gate clears a ridden dragon');
  for (const id of ['sanctuary', 'sanctuary-side', 'main']) {
    const d = PALACE_DOORS.find((o) => o.id === id);
    assert.ok(d.width >= 5, `${id} width ${d.width}`);
  }
  for (const d of PALACE_DOORS) assert.ok(d.width >= 3.4, `${d.id} player-clear`);
});

test('room lookup names each space and the outside', () => {
  assert.equal(palaceRoomAt(0, -18), 'courtyard');       // fountain
  assert.equal(palaceRoomAt(0, 6), 'mission');
  assert.equal(palaceRoomAt(-20, 6), 'equipment');
  assert.equal(palaceRoomAt(20, 6), 'healing');
  assert.equal(palaceRoomAt(-20, 24), 'treasure');
  assert.equal(palaceRoomAt(0, 24), 'throne');
  assert.equal(palaceRoomAt(20, 24), 'sanctuary');
  assert.equal(palaceRoomAt(0, -60), 'outside');
});

// Grid pathfinding over the real wall colliders (player radius 0.45):
// proves a player can physically walk gate -> courtyard -> every room
// with doors open, and cannot when the gate is shut.
function canWalk(from, to, colliders) {
  const step = 0.5, R = 0.45;
  const blocked = (x, z) => colliders.some((c) =>
    c.enabled !== false && colliderDistance(c, x, z) < c.r + R);
  const key = (x, z) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const seen = new Set([key(from[0], from[1])]);
  const queue = [from];
  while (queue.length) {
    const [x, z] = queue.pop();
    if (Math.hypot(x - to[0], z - to[1]) < 1) return true;
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nx = x + dx, nz = z + dz, k = key(nx, nz);
      if (seen.has(k) || Math.abs(nx - PALACE.x) > 44 || Math.abs(nz - PALACE.z) > 46) continue;
      if (blocked(nx, nz)) continue;
      seen.add(k); queue.push([nx, nz]);
    }
  }
  return false;
}
const W = (lx, lz) => [PALACE.x + lx, PALACE.z + lz];

test('player can walk from outside the gate into every room (doors open)', () => {
  const open = PALACE_DOORS.map((d) => ({ ...doorCollider(d), enabled: false }));
  const colliders = [...wallColliders, ...open];
  for (const [name, lx, lz] of [
    ['courtyard fountain', 0, -10], ['mission', 0, 6], ['equipment', -20, 6],
    ['healing', 20, 6], ['treasure', -20, 24], ['throne', 0, 22],
    ['sanctuary', 20, 24],
  ]) assert.ok(canWalk(W(0, -42), W(lx, lz), colliders), `walk to ${name}`);
});

test('closed gate and closed room doors actually block the player', () => {
  const shut = PALACE_DOORS.map(doorCollider);
  assert.equal(canWalk(W(0, -42), W(0, -18), [...wallColliders, ...shut]), false,
    'shut gate keeps player out of the courtyard');
  const gateOpenOnly = PALACE_DOORS.map((d) =>
    ({ ...doorCollider(d), enabled: d.id !== 'gate' }));
  assert.ok(canWalk(W(0, -42), W(0, -10), [...wallColliders, ...gateOpenOnly]),
    'open gate admits to courtyard');
  assert.equal(canWalk(W(0, -42), W(0, 6), [...wallColliders, ...gateOpenOnly]), false,
    'shut palace doors keep player out of the Mission Hall');
});

test('door state machine: swing, collider arming, doorway block check', () => {
  const def = PALACE_DOORS.find((d) => d.id === 'main');
  const s = createDoorState(def);
  assert.equal(doorColliderEnabled(s), true, 'shut door collides');
  toggleDoor(s);
  assert.equal(doorColliderEnabled(s), false, 'opening door stops colliding at once');
  for (let i = 0; i < 40; i++) stepDoor(s, 0.05);
  assert.equal(s.amount, 1, 'fully open');
  toggleDoor(s); // closing
  stepDoor(s, 0.05);
  assert.equal(doorColliderEnabled(s), false, 'still disarmed early in the swing');
  for (let i = 0; i < 40; i++) stepDoor(s, 0.05);
  assert.equal(s.amount, 0);
  assert.equal(doorColliderEnabled(s), true, 'shut again');
  assert.ok(doorwayBlocked(def, 0, -2), 'standing in the doorway');
  assert.ok(!doorwayBlocked(def, 0, 3), 'clear of the doorway');
  const side = PALACE_DOORS.find((d) => d.id === 'equipment');
  assert.ok(doorwayBlocked(side, -9, 6));
  assert.ok(!doorwayBlocked(side, -4, 6));
});

test('segment collision pushes out and slides; corners do not stick', () => {
  const wall = { seg: true, x1: -10, z1: 0, x2: 10, z2: 0, x: 0, z: 0, r: 0.45, top: 15 };
  const pos = { x: 0, z: -0.5 }, vel = { x: 3, z: 4 };
  resolveColliders(pos, 0.45, [wall], 6, vel);
  assert.ok(pos.z <= -0.9 + 1e-9, `pushed clear, z=${pos.z}`);
  assert.equal(vel.z, 0, 'inward velocity killed');
  assert.equal(vel.x, 3, 'tangential velocity kept (slide)');
  // Dead-centre on the wall line still resolves (no NaN / no trap)
  const c = { x: 2, z: 0 };
  resolveColliders(c, 0.45, [wall], 6, null);
  assert.ok(Math.abs(c.z) >= 0.9 - 1e-9 && Number.isFinite(c.x));
  // Standing on a low platform reports its floor instead of pushing
  const dais = { x: 0, z: 20, r: 4.7, top: 6.52 };
  const onTop = { x: 0, z: 20 };
  assert.equal(resolveColliders(onTop, 0.45, [dais], 6.2, null), 6.52);
  assert.deepEqual(onTop, { x: 0, z: 20 });
  // Disabled (open door) colliders are ignored everywhere
  const open = { ...wall, enabled: false };
  const p2 = { x: 0, z: 0 };
  resolveColliders(p2, 0.45, [open], 6, null);
  assert.deepEqual(p2, { x: 0, z: 0 });
  assert.equal(colliderBlocksPoint(open, 0, 0, 6, 0.25), false);
  assert.equal(colliderBlocksPoint(wall, 0, 0, 6, 0.25), true);
  assert.equal(colliderBlocksPoint(wall, 0, 0, 16, 0.25), false, 'above the wall');
});

test('broadphase keeps only colliders that can reach the actor', () => {
  const far = { x: 300, z: 300, r: 2, top: 10 };
  const near = nearColliders([...wallColliders, far], PALACE.x + 9, PALACE.z - 34, 3.2);
  assert.ok(!near.includes(far));
  assert.ok(near.length >= 1, 'gate wall segment kept');
  assert.ok(near.length < wallColliders.length, 'far walls culled');
});

test('palace fast-travel shrine sits outside the gate on flat ground', () => {
  const p = FAST_TRAVEL_POINTS.find((o) => o.id === 'dragon-palace');
  assert.ok(p, 'palace point exists');
  assert.equal(p.region, 'emerald');
  assert.ok(Math.hypot(p.x - PALACE.x, p.z - (PALACE.z - 34)) > 8, 'clear of the gate swing');
  assert.ok(heightAt(p.x, p.z) > 4, 'above water');
});

// --- Stage 1 regression: duplicate owned dragons in a stored save ---
test('save load dedupes duplicate dragon ids, later entry wins', () => {
  const store = {
    v: JSON.stringify({
      dragons: [
        { id: 'a', name: 'Old', level: 3, xp: 40 },
        { id: 'b', name: 'Bee', level: 2 },
        { id: 'a', name: 'New', level: 9 },
      ],
    }),
    getItem() { return this.v; },
    setItem(k, v) { this.v = v; },
  };
  const s = createSave(store).load();
  assert.equal(s.dragons.length, 2, 'no duplicated dragon');
  const a = s.dragons.find((d) => d.id === 'a');
  assert.equal(a.name, 'New');
  assert.equal(a.level, 9);
  assert.equal(a.xp, 40, 'fields only on the earlier copy survive the merge');
});
