import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REGIONS, WORLD_RADIUS, SKY_Y, regionAt, regionById, FAST_TRAVEL_POINTS,
} from '../src/world/regions.js';
import { heightAt, riverX, PADS, FROZEN_LAKE, VOLCANO } from '../src/world/terrain.js';
import { fbm, noise } from '../src/world/noise.js';
import * as THREE from 'three';

const slopeAt = (x, z) => {
  const e = 1.5;
  return Math.hypot(
    heightAt(x + e, z) - heightAt(x - e, z),
    heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
};
// Worst |dh|/step walking a straight line — corridor walkability check.
function pathSlope(ax, az, bx, bz, from = 0) {
  const L = Math.hypot(bx - ax, bz - az);
  let worst = 0, prev = null;
  for (let d = from; d <= L; d += 4) {
    const v = heightAt(ax + (bx - ax) * d / L, az + (bz - az) * d / L);
    if (prev !== null) worst = Math.max(worst, Math.abs(v - prev) / 4);
    prev = v;
  }
  return worst;
}

test('REGIONS carries the five V7 regions with presentation data', () => {
  assert.equal(WORLD_RADIUS, 410);
  assert.deepEqual(REGIONS.map(r => r.id),
    ['emerald', 'frozen', 'volcanic', 'desert', 'sky']);
  const centers = Object.fromEntries(REGIONS.map(r => [r.id, r.center]));
  assert.deepEqual(centers.emerald, [0, 0]);
  assert.deepEqual(centers.frozen, [0, -235]);
  assert.deepEqual(centers.volcanic, [-235, 30]);
  assert.deepEqual(centers.desert, [235, 40]);
  for (const r of REGIONS) {
    assert.ok(r.name && r.description, r.id);
    for (const key of ['color', 'fog', 'ambient']) {
      assert.match(r[key], /^#[0-9a-f]{6}$/i, `${r.id}.${key}`);
    }
  }
  assert.equal(regionById('frozen'), REGIONS[1]);
  assert.equal(regionById('nowhere'), null);
});

test('regionAt resolves centres, nearest ground region and sky altitude', () => {
  assert.equal(regionAt(0, 0).id, 'emerald');
  assert.equal(regionAt(0, -235).id, 'frozen');
  assert.equal(regionAt(-235, 30).id, 'volcanic');
  assert.equal(regionAt(235, 40).id, 'desert');
  assert.equal(regionAt(60, 160).id, 'emerald');       // southern plain
  assert.equal(regionAt(-120, -160).id, 'frozen');     // nearer frozen than volcanic
  // Sky wins at altitude regardless of xz, and near a floating island
  // even below SKY_Y; the ground under that island is still emerald.
  assert.equal(regionAt(0, 0, SKY_Y).id, 'sky');
  assert.equal(regionAt(300, 300, 80).id, 'sky');
  assert.equal(regionAt(-62, -60, 20).id, 'sky');
  assert.equal(regionAt(-62, -60, 0).id, 'emerald');
  assert.equal(regionAt(5, -150, 64).id, 'sky');
});

test('heightAt is exactly the original island height for r < 80', () => {
  // Original formula (its sea falloff factor was 0 inside r 86).
  const original = (x, z) => {
    let h = 2 + fbm(x * .04, z * .04) * 7 + noise(x * .15, z * .15) * .5;
    if (z > -53) h = THREE.MathUtils.lerp(-.2, h,
      THREE.MathUtils.smoothstep(Math.abs(x - riverX(z)), 4, 13));
    return h;
  };
  for (let x = -78; x <= 78; x += 6.5) {
    for (let z = -78; z <= 78; z += 6.5) {
      if (Math.hypot(x, z) >= 79) continue;
      assert.equal(heightAt(x, z), original(x, z), `at ${x},${z}`);
    }
  }
});

test('heightAt is finite and continuous across the whole world', () => {
  let worstStep = 0;
  for (let x = -440; x <= 440; x += 5) {
    for (let z = -440; z <= 440; z += 5) {
      const h = heightAt(x, z);
      assert.ok(Number.isFinite(h), `finite at ${x},${z}`);
      if (Math.hypot(x, z) < 400 && x < 435) {
        worstStep = Math.max(worstStep, Math.abs(heightAt(x + 5, z) - h));
      }
    }
  }
  // No cliffs/discontinuities beyond the crater wall and old island crags.
  assert.ok(worstStep < 9.5, `worst 5u step ${worstStep}`);
  // Edge falls to sea by the world radius in every cardinal direction.
  for (const [x, z] of [[410, 0], [-410, 0], [0, 410], [0, -410]]) {
    assert.ok(heightAt(x, z) < 0, `sea at ${x},${z}: ${heightAt(x, z)}`);
  }
});

test('region centres and fast-travel points sit on gentle ground', () => {
  for (const r of REGIONS) {
    if (r.id === 'sky') continue;
    const [x, z] = r.center;
    assert.ok(slopeAt(x, z) < .35, `${r.id} centre slope ${slopeAt(x, z)}`);
    assert.ok(heightAt(x, z) > 0, `${r.id} centre above sea`);
  }
  const seenRegions = new Set();
  for (const p of FAST_TRAVEL_POINTS) {
    seenRegions.add(p.region);
    assert.ok(Math.hypot(p.x, p.z) < WORLD_RADIUS, `${p.id} inside world`);
    assert.equal(regionAt(p.x, p.z, p.y ?? 0).id, p.region, `${p.id} region`);
    if (p.region !== 'sky') {
      assert.ok(slopeAt(p.x, p.z) < .35, `${p.id} slope ${slopeAt(p.x, p.z)}`);
      assert.ok(heightAt(p.x, p.z) > 1, `${p.id} above water`);
    }
  }
  // One point per region, plus the extra emerald village point and the
  // V9 Dragon Palace shrine (also emerald).
  assert.deepEqual([...seenRegions].sort(),
    ['desert', 'emerald', 'frozen', 'sky', 'volcanic']);
  assert.equal(FAST_TRAVEL_POINTS.length, 7);
  assert.equal(new Set(FAST_TRAVEL_POINTS.map(p => p.id)).size, 7);
});

test('corridors from the centre to each region are walkable', () => {
  // From just outside the preserved island (r 56 sample start is still
  // original terrain; the carved valley takes over as it blends out).
  assert.ok(pathSlope(0, 0, 0, -235, 56) < .3, 'frozen corridor');
  assert.ok(pathSlope(0, 0, 235, 40, 56) < .3, 'desert corridor');
  // Volcanic corridor is a ramp up the cone flank: steeper, still a path.
  assert.ok(pathSlope(0, 0, -235, 30, 56) < .5, 'volcanic ramp');
  // Branch paths to outlying landmarks.
  assert.ok(pathSlope(0, -235, -46, -266) < .45, 'ice castle path');
  assert.ok(pathSlope(0, -235, 55, -215) < .45, 'frozen lake path');
  assert.ok(pathSlope(235, 40, 262, 104) < .3, 'treasure path');
});

test('frozen lake is a flat ice sheet at y ~1.4', () => {
  for (let a = 0; a < Math.PI * 2; a += .5) {
    for (const d of [0, 6, 12, 16]) {
      const h = heightAt(FROZEN_LAKE.x + Math.cos(a) * d,
        FROZEN_LAKE.z + Math.sin(a) * d);
      assert.ok(Math.abs(h - FROZEN_LAKE.y) < .05, `lake h ${h} at d=${d}`);
    }
  }
});

test('volcano rim peaks ~42 with a crater dip, far above emerald centre', () => {
  let rim = -Infinity;
  for (let a = 0; a < Math.PI * 2; a += .04) {
    rim = Math.max(rim, heightAt(
      VOLCANO.x + Math.cos(a) * 25, VOLCANO.z + Math.sin(a) * 25));
  }
  assert.ok(rim > 38 && rim < 47, `rim peak ${rim}`);
  assert.ok(rim > heightAt(0, 0) + 28, 'peak towers over emerald centre');
  const crater = heightAt(VOLCANO.x, VOLCANO.z);
  assert.ok(crater < rim - 6, `crater ${crater} vs rim ${rim}`);
  assert.ok(crater > 24, 'crater floor is a high lava pool, not a hole to sea');
});

test('structure pads are level at their target heights', () => {
  for (const p of PADS) {
    assert.ok(Math.abs(heightAt(p.x, p.z) - p.target) < .35,
      `${p.id} height ${heightAt(p.x, p.z)} vs target ${p.target}`);
    assert.ok(slopeAt(p.x, p.z) < .08, `${p.id} slope ${slopeAt(p.x, p.z)}`);
    assert.ok(Math.hypot(p.x, p.z) > 80, `${p.id} outside preserved island`);
  }
});
