// V10.2 — massive dragon-friendly dungeons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CELL, CEILING, DOOR_WIDTH, DOOR_HEIGHT, ENTRANCE, LARGEST_DRAGON,
  DUNGEON_DEFS, buildLayout, reachableCells, findPath, worldToCell,
} from '../src/dungeon/core.js';
import { dungeonSpaceAt, mountedSpace } from '../src/combat/dragon-core.js';

const ALL_OPEN = { 'west-door': true, 'east-door': true, 'elite-door': true, 'boss-door': true };
const layouts = DUNGEON_DEFS.map((d) => buildLayout(d));
const rectSize = (l, name) => [l.rects[name][2] * CELL, l.rects[name][3] * CELL];

test('massive scale: footprint, ceiling, doors and entrance fit largest dragon', () => {
  assert.equal(CELL, 6);
  assert.ok(CEILING >= 28, 'vaulted ceiling for flight');
  assert.ok(DOOR_WIDTH >= 18 && DOOR_HEIGHT >= 18);
  assert.ok(ENTRANCE.width > LARGEST_DRAGON.bodyWidth * 3, 'cave mouth >> body');
  assert.ok(ENTRANCE.height > LARGEST_DRAGON.height * 2, 'cave mouth >> dragon height');
  for (const l of layouts) {
    const [bw, bd] = rectSize(l, 'boss');
    assert.ok(bw >= LARGEST_DRAGON.wingspan * 3 && bd >= LARGEST_DRAGON.wingspan * 2.5,
      'boss arena turning room');
    const [cw, cd] = rectSize(l, 'central');
    assert.ok(cw > LARGEST_DRAGON.wingspan * 2.5 && cd > LARGEST_DRAGON.wingspan * 2,
      'central dragon arena');
    assert.ok(l.bossArena.radius >= 30 && l.arena.radius >= 24);
  }
});

test('flight space: corridors, arena and boss chamber are flyable', () => {
  for (const l of layouts) {
    for (const p of [l.entry, l.arena, l.bossArena]) {
      const space = dungeonSpaceAt(l, p);
      assert.equal(mountedSpace(space).canFly, true,
        `${l.def.id} flyable at ${space.room} span=${space.span ?? Math.min(space.width, space.depth)}`);
    }
    // Entry corridor centre: 18-wide span under a 30 ceiling.
    const corr = dungeonSpaceAt(l, { x: l.entry.x, z: l.entry.z + CELL * 6 });
    assert.ok(Math.min(corr.width, corr.depth) >= 18);
    assert.equal(mountedSpace(corr).canFly, true);
  }
});

test('multiple exits: all reachable with doors open, boss gate sealed until boss door', () => {
  for (const def of DUNGEON_DEFS) {
    const l = buildLayout(def);
    assert.ok(l.exits.length >= 3, 'main + sky shaft + boss sky gate');
    const open = reachableCells(l, ALL_OPEN);
    for (const ex of l.exits) {
      const c = worldToCell(def, ex.x, ex.z);
      assert.ok(open.has(`${c.col},${c.row}`), `${ex.id} reachable`);
      assert.ok(findPath(l, l.entry, ex, ALL_OPEN).length >= 2, `path to ${ex.id}`);
    }
    const shut = reachableCells(l, { ...ALL_OPEN, 'boss-door': false });
    const bossGate = l.exits.find((e) => e.id === 'boss-sky-gate');
    const bc = worldToCell(def, bossGate.x, bossGate.z);
    assert.ok(!shut.has(`${bc.col},${bc.row}`), 'boss gate behind boss door');
    const main = l.exits[0], mc = worldToCell(def, main.x, main.z);
    assert.ok(shut.has(`${mc.col},${mc.row}`), 'main exit always reachable');
  }
});

test('progression unchanged: spawns, chests, rewards, boss door lock', () => {
  for (const l of layouts) {
    assert.equal(l.spawns.length, 10);
    assert.deepEqual(l.chests.map((c) => c.id), ['west', 'east', 'elite', 'main']);
    assert.deepEqual(l.chests.find((c) => c.id === 'main').reward, l.def.reward);
    assert.equal(l.doors.filter((d) => d.locked).length, 1);
  }
});

test('wiring: giant entrance statues/courtyard, skeleton, stream, exit gates in runtime', () => {
  const rt = readFileSync(new URL('../src/dungeon/dungeons.js', import.meta.url), 'utf8');
  assert.match(rt, /gigantic cave mouth/);
  assert.match(rt, /Dragon statue guarding the courtyard/);
  assert.match(rt, /entrance courtyard/);
  assert.match(rt, /ancient dragon skeleton ribs/);
  assert.match(rt, /layout\.exits/);
  assert.match(rt, /Fly out of/);
});
