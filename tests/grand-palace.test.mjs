// V10.3 Grand Dragon Palace: dragon accessibility + preserved systems.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PALACE, PALACE_GRAND, PALACE_DOORS, PALACE_ROOMS, reachableRooms } from '../src/world/palace-core.js';
import { heightAt } from '../src/world/terrain.js';
import { doorUnlocked, roomUnlocked } from '../src/world/palace-progression.js';

test('grand gate and dragon doors clear the largest dragon wingspan', () => {
  const gate = PALACE_DOORS.find(d => d.id === 'gate');
  assert.ok(gate.width > PALACE_GRAND.dragonWingspan, `gate ${gate.width}`);
  assert.ok(gate.height >= 15);
  for (const id of ['main','sanctuary']) assert.ok(PALACE_DOORS.find(d=>d.id===id).width >= 10, id);
  for (const d of PALACE_DOORS) assert.ok(d.width >= 5, `${d.id} widened`);
});

test('precinct, avenue and landing pads are huge and clear', () => {
  const p = PALACE_GRAND.precinct;
  assert.equal(p.x2-p.x1, 104); assert.equal(p.z2-p.z1, 48);
  assert.ok(PALACE_GRAND.avenue.x2-PALACE_GRAND.avenue.x1 > PALACE_GRAND.dragonWingspan);
  for (const pad of PALACE_GRAND.landingPads.slice(0,2)) {
    assert.ok(pad.r*2 >= PALACE_GRAND.clearTurnDiameter);
    assert.ok(pad.r*2 > PALACE_GRAND.dragonWingspan, 'turn/land/takeoff diameter');
    // pads do not intrude on the central avenue
    assert.ok(Math.abs(pad.x)-pad.r >= 12, `${pad.id} clear of avenue`);
  }
  for (const pad of PALACE_GRAND.landingPads.slice(2))
    assert.ok(pad.r*2 > PALACE_GRAND.dragonWingspan, `${pad.id} courtyard turn`);
});

test('grand precinct sits on the flat palace plateau', () => {
  for (const [lx,lz] of [[0,-82],[-52,-82],[52,-82],[-29,-60],[29,-60],[0,-40],[-52,-34],[52,40]])
    assert.equal(heightAt(PALACE.x+lx, PALACE.z+lz), PALACE.y, `(${lx},${lz})`);
});

test('all rooms reachable and progression locks preserved', () => {
  const seen = reachableRooms();
  for (const r of PALACE_ROOMS) assert.ok(seen.has(r.id), r.id);
  assert.equal(roomUnlocked('mission',1), true);
  assert.equal(roomUnlocked('equipment',1), false);
  assert.equal(roomUnlocked('equipment',2), true);
  assert.equal(doorUnlocked('gate',1), true);
});

test('grand architecture wired: towers bridges statues falls islets lights', () => {
  const src = readFileSync(new URL('../src/world/palace.js', import.meta.url), 'utf8');
  for (const k of ['GRAND DRAGON PALACE','dragonStatue','bridge(','grandFalls','Floating islets','grandLights','landing','balconies','mezzanine'])
    assert.ok(src.toLowerCase().includes(k.toLowerCase()), k);
});
