import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DAY_CYCLE_SECONDS, WEATHER_CYCLE_SECONDS, REGIONS,
  createAtmosphere, dayPhase, normalizeRegion, sunElevation, weatherFor,
} from '../src/world/atmosphere.js';

test('day cycle is ~240s and starts in the morning', () => {
  assert.equal(DAY_CYCLE_SECONDS, 240);
  assert.equal(dayPhase(0), 'morning');
  assert.ok(sunElevation(0) > 0.2, `sun already up at t=0, got ${sunElevation(0)}`);
});

test('phases progress morning -> day -> dusk -> night -> dawn and wrap', () => {
  const seen = [];
  for (let t = 0; t < DAY_CYCLE_SECONDS; t += 2) {
    const p = dayPhase(t);
    if (seen[seen.length - 1] !== p) seen.push(p);
  }
  assert.deepEqual(seen, ['morning', 'day', 'dusk', 'night', 'dawn']);
  assert.equal(dayPhase(DAY_CYCLE_SECONDS), 'morning');
  assert.equal(dayPhase(-1), 'dawn'); // negative t wraps
  assert.equal(dayPhase(DAY_CYCLE_SECONDS * 3 + 10), dayPhase(10));
});

test('sun elevation peaks in the day and is below horizon at night', () => {
  let peak = -Infinity, trough = Infinity;
  for (let t = 0; t < DAY_CYCLE_SECONDS; t += 0.5) {
    peak = Math.max(peak, sunElevation(t));
    trough = Math.min(trough, sunElevation(t));
  }
  assert.ok(peak > 0.95, `peak ${peak}`);
  assert.ok(trough < -0.7, `trough ${trough}`);
  // Continuous across the wrap (no dawn pop).
  assert.ok(Math.abs(sunElevation(-0.01) - sunElevation(0.01)) < 0.02);
  assert.ok(sunElevation(DAY_CYCLE_SECONDS * 0.75) < 0, 'mid-night is dark');
});

test('weatherFor is deterministic and periodic', () => {
  for (const region of REGIONS) {
    assert.deepEqual(weatherFor(region, 37.5), weatherFor(region, 37.5));
    assert.deepEqual(
      weatherFor(region, 37.5),
      weatherFor(region, 37.5 + WEATHER_CYCLE_SECONDS),
    );
  }
});

test('each region has its own weather type', () => {
  assert.equal(weatherFor('emerald', 0).type, 'rain');
  assert.equal(weatherFor('frozen', 0).type, 'snow');
  assert.equal(weatherFor('volcanic', 0).type, 'ember-ash');
  assert.equal(weatherFor('desert', 0).type, 'sandstorm');
  assert.equal(weatherFor('sky', 0).type, 'sparkle-mist');
});

test('weather intensity stays in [0,1] with clear and active spells', () => {
  for (const region of REGIONS) {
    let min = Infinity, max = -Infinity;
    for (let t = 0; t < WEATHER_CYCLE_SECONDS; t += 0.25) {
      const { intensity } = weatherFor(region, t);
      assert.ok(intensity >= 0 && intensity <= 1, `${region} intensity ${intensity}`);
      min = Math.min(min, intensity);
      max = Math.max(max, intensity);
    }
    assert.equal(min, 0, `${region} should have clear spells`);
    assert.ok(max > 0.9, `${region} should reach full weather, max ${max}`);
  }
  // Regions are phase-shifted: not all storming at the same moment.
  const at = (t) => REGIONS.map((r) => weatherFor(r, t).intensity);
  assert.ok(at(20).some((i) => i < 0.2) && at(20).some((i) => i > 0.2));
});

test('region ids normalize from aliases, indices and unknowns', () => {
  assert.equal(normalizeRegion('emerald'), 'emerald');
  assert.equal(normalizeRegion('Ice Peaks'), 'frozen');
  assert.equal(normalizeRegion('lava-fields'), 'volcanic');
  assert.equal(normalizeRegion('sand-dunes'), 'desert');
  assert.equal(normalizeRegion('sky-realm'), 'sky');
  assert.equal(normalizeRegion(2), 'volcanic');
  assert.equal(normalizeRegion(undefined), 'emerald');
  assert.equal(normalizeRegion('nowhere'), 'emerald');
  assert.equal(weatherFor('lava', 5).region, 'volcanic');
});

test('weatherFor reuses a supplied out object', () => {
  const out = {};
  assert.equal(weatherFor('desert', 10, out), out);
  assert.equal(out.type, 'sandstorm');
});

function makeScene() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#c9a3c4', 90, 540);
  const hemi = new THREE.HemisphereLight('#bcd0ff', '#5d6a3c', 1.35);
  const sun = new THREE.DirectionalLight('#ffd09a', 2.6);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(800, 8, 8),
    new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, sunDir: { value: new THREE.Vector3(0, 1, 0) } },
      vertexShader: 'void main(){gl_Position=vec4(0.);}',
      fragmentShader: 'void main(){gl_FragColor=vec4(1.);}',
    }),
  );
  scene.add(hemi, sun, sun.target, dome);
  return { scene, hemi, sun, dome };
}

test('createAtmosphere drives fog, lights and sky uniforms', () => {
  const { scene, hemi, sun, dome } = makeScene();
  const atmo = createAtmosphere(scene);
  const pos = new THREE.Vector3(10, 2, -5);

  const morning = atmo.update(0.016, 0, pos, 'emerald');
  assert.equal(morning.phase, 'morning');
  assert.equal(morning.isNight, false);
  assert.equal(morning.weather, 'rain');
  assert.ok(sun.intensity > 1, `morning sun ${sun.intensity}`);
  assert.equal(dome.material.uniforms.time.value, 0);
  const morningFogFar = scene.fog.far;

  const night = atmo.update(0.016, DAY_CYCLE_SECONDS * 0.75, pos, 'emerald');
  assert.equal(night.phase, 'night');
  assert.equal(night.isNight, true);
  assert.ok(sun.intensity < 0.6, `moonlight ${sun.intensity}`);
  assert.ok(hemi.intensity >= 0.55 && hemi.intensity < 0.75, `night hemi floor ${hemi.intensity}`);
  assert.ok(scene.fog.far < morningFogFar, 'fog pulls in at night');
  assert.equal(dome.material.uniforms.time.value, DAY_CYCLE_SECONDS * 0.75);
  assert.ok(dome.material.uniforms.sunDir.value.y < 0, 'sun below horizon');

  // Result object is reused (no per-frame allocation).
  assert.equal(atmo.update(0.016, 1, pos, 'emerald'), night);
  atmo.dispose();
});

test('region switch retints fog and changes weather; dispose restores', () => {
  const { scene, sun } = makeScene();
  const atmo = createAtmosphere(scene);
  const pos = new THREE.Vector3();
  atmo.update(0.016, 30, pos, 'emerald');
  const emeraldFog = scene.fog.color.clone();

  // Blend for a few seconds of frames into volcanic.
  let state;
  for (let i = 0; i < 240; i++) state = atmo.update(1 / 60, 30 + i / 60, pos, 'volcanic');
  assert.equal(state.weather, 'ember-ash');
  assert.ok(scene.fog.color.r / scene.fog.color.g > emeraldFog.r / emeraldFog.g,
    'volcanic fog is warmer/redder by hue');
  assert.ok(scene.fog.far < 420, `volcanic fog is closer, far=${scene.fog.far}`);

  atmo.setMuted(true);
  atmo.setMuted(false);
  atmo.dispose();
  assert.equal(scene.fog.near, 90);
  assert.equal(scene.fog.far, 540);
  assert.equal(sun.intensity, 2.6);
  assert.equal(scene.children.some((c) => c.name === 'atmosphere'), false);
  atmo.dispose(); // idempotent
});

test('update tolerates missing player position and region', () => {
  const { scene } = makeScene();
  const atmo = createAtmosphere(scene);
  const state = atmo.update(0.016, 5, null, undefined);
  assert.equal(state.phase, 'morning');
  assert.equal(state.weather, 'rain');
  atmo.dispose();
});
