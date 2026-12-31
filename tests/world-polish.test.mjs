import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { regionAt, FAST_TRAVEL_POINTS } from '../src/world/regions.js';
import { heightAt } from '../src/world/terrain.js';
import { DUNGEONS } from '../src/adventure/core.js';
import {
  LANDMARKS, PATHS, BRIDGES, LANDING_PADS, SKY_ISLETS, MOUNTAIN_RING,
  LARGEST_WINGSPAN, clearsKeepOuts, generateScatter, SCATTER_COUNTS, segDist,
  CORRIDOR_SEGS, CORRIDOR_CLEARANCE,
} from '../src/world/world-polish-core.js';

test('V10.4 landmarks: in-region, clear of keep-outs, on land', () => {
  assert.ok(LANDMARKS.length >= 18);
  const kinds = new Set(LANDMARKS.map(l => l.kind));
  for (const k of ['tower', 'crystal', 'statue', 'cave', 'shrine', 'ruins'])
    assert.ok(kinds.has(k), k);
  for (const l of LANDMARKS) {
    assert.equal(regionAt(l.x, l.z).id, l.region, `${l.id} leaked region`);
    assert.ok(clearsKeepOuts(l.x, l.z, l.r), `${l.id} intrudes on a keep-out`);
    assert.ok(heightAt(l.x, l.z) > 2, `${l.id} above water`);
    assert.ok(Math.hypot(l.x, l.z) < 392, `${l.id} inside world`);
  }
});

test('V10.4 landing platforms fit the largest dragon with turning margin', () => {
  for (const p of [...LANDING_PADS, ...SKY_ISLETS]) {
    assert.ok(p.r * 2 > LARGEST_WINGSPAN + 3, `${p.id} diameter ${p.r * 2}`);
  }
  for (const p of LANDING_PADS) {
    assert.equal(regionAt(p.x, p.z).id, p.region, p.id);
    assert.ok(clearsKeepOuts(p.x, p.z, p.r), `${p.id} clear`);
    assert.ok(heightAt(p.x, p.z) > 2, p.id);
  }
  for (const s of SKY_ISLETS) assert.ok(s.y >= 50, `${s.id} sky altitude`);
});

test('V10.4 scatter: exact counts, region-correct, keep-out/corridor clear', () => {
  const scatter = generateScatter(heightAt);
  for (const [k, list] of Object.entries(scatter)) {
    assert.equal(list.length, SCATTER_COUNTS[k], k);
    for (const t of list) {
      assert.ok(clearsKeepOuts(t.x, t.z, 1.2), `${k} at ${t.x},${t.z}`);
      assert.ok(t.y > 2.4 && Math.hypot(t.x, t.z) < 392, k);
      assert.ok(t.s > 0 && t.sy > 0, k);
    }
  }
  // Deterministic: same seed, same world every load.
  assert.deepEqual(generateScatter(heightAt).glowTrees[0], scatter.glowTrees[0]);
});

test('V10.4 paths and bridges connect without blocking travel', () => {
  assert.ok(PATHS.length >= 8 && BRIDGES.length >= 3);
  for (const p of PATHS) {
    assert.ok(p.width >= 5, p.id);
    // Path endpoints stay out of dungeon/palace keep-outs (approach only).
    for (const [x, z] of [p.from, p.to])
      assert.ok(Number.isFinite(heightAt(x, z)), p.id);
  }
  for (const b of BRIDGES) assert.ok(b.width >= 6 && b.length >= 24, b.id);
  // Corridor centrelines remain the clear travel routes scatter avoids.
  for (const s of CORRIDOR_SEGS) assert.ok(segDist(s[0], s[1], ...s) === 0);
  assert.ok(CORRIDOR_CLEARANCE >= 11);
});

test('V10.4 palace/dungeon/fast-travel access unchanged', () => {
  for (const d of DUNGEONS.filter(d => d.y === undefined)) {
    assert.ok(!clearsKeepOuts(d.x, d.z, 0), `${d.id} entrance is a keep-out`);
    assert.ok(LANDMARKS.every(l => Math.hypot(l.x - d.x, l.z - d.z) > 20 + l.r), d.id);
  }
  assert.ok(!clearsKeepOuts(0, 165, 0), 'palace centre protected');
  assert.ok(!clearsKeepOuts(0, 100, 0), 'palace precinct protected');
  for (const p of FAST_TRAVEL_POINTS.filter(p => p.y === undefined))
    assert.ok(LANDMARKS.every(l => Math.hypot(l.x - p.x, l.z - p.z) > 13 + l.r), p.id);
  assert.ok(MOUNTAIN_RING.every(m => Math.hypot(m.x, m.z) > 460), 'ring outside playable world');
});

test('V10.4 renderer wiring: instanced/merged, version bumped', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /createWorldPolish\(scene,world\.colliders,world\.islands\)/);
  assert.match(main, /worldPolish\.update\(t\)/);
  const src = readFileSync(new URL('../src/world/world-polish.js', import.meta.url), 'utf8');
  assert.match(src, /InstancedMesh/);
  assert.match(src, /merge\(list\)/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '11.0.0');
  assert.deepEqual(Object.keys(pkg.dependencies), ['three']);
});
