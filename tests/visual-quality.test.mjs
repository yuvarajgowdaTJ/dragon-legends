// V7.1 visual quality: HUD layout math at the three target resolutions,
// responsive CSS contract, and lighting floors (day + sunset) so the
// player / vegetation never render silhouette-black.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createAtmosphere, sunElevation } from '../src/world/atmosphere.js';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const src = (p) => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Mirror of the V7.1 CSS formulas.
function layout(W, H) {
  const edge = clamp(W * 0.01, 8, 18);
  const font = clamp(W * 0.0042 + H * 0.0072, 12, 16);
  const sideW = Math.min(clamp(W * (W <= 1280 ? 0.19 : 0.165), W <= 1280 ? 155 : 175, W <= 1280 ? 220 : 250),
    W / 2 - edge * 1.5);
  const helpW = Math.min(Math.max(230, W * 0.42), W * 0.42);
  const buttonsW = 3 * 128 + 16; // Inventory/Dragons/Map, nowrap, generous
  const abilityW = H <= 820 ? 54 : clamp(W * 0.042, 54, 68);
  const combatW = 4 * abilityW + 24;
  const staminaW = Math.min(clamp(W * 0.16, 165, 240), W / 2 - edge * 1.5);
  return { edge, font, sideW, helpW, buttonsW, combatW, staminaW,
    stats: [edge, edge, sideW], quest: [W - edge - sideW, edge, sideW],
    dock: [edge, edge + helpW], buttons: [W - edge - buttonsW, buttonsW],
    combat: [(W - combatW) / 2, combatW], stamina: [edge, staminaW] };
}

for (const [W, H] of [[1366, 768], [1920, 1080], [2560, 1440]]) {
  test(`HUD fits inside ${W}x${H}`, () => {
    const L = layout(W, H);
    // Stats + quest fully on screen and not overlapping each other.
    assert.ok(L.stats[0] >= 0 && L.stats[0] + L.stats[2] <= W / 2, 'stats clipped');
    assert.ok(L.quest[0] >= W / 2 && L.quest[0] + L.quest[2] <= W - L.edge + 0.01, 'quest clipped');
    // Dock: help bottom-left + buttons bottom-right, no overlap.
    assert.ok(L.dock[0] + L.helpW < L.buttons[0], 'help overlaps buttons');
    assert.ok(L.buttons[0] + L.buttons[1] <= W - L.edge + 0.01, 'buttons clipped');
    // Abilities centred and clear of stamina.
    assert.ok(Math.abs(L.combat[0] + L.combat[1] / 2 - W / 2) < 0.01, 'abilities not centred');
    assert.ok(L.stamina[0] + L.stamina[1] < L.combat[0], 'stamina overlaps abilities');
    assert.ok(L.font >= 12 && L.font <= 16);
  });
}

test('responsive CSS contract present', () => {
  for (const needle of ['--edge:clamp(8px,1vw,18px)', '--stats', '100dvh',
    'grid-template-columns:minmax(230px,42vw) auto', 'flex-wrap:nowrap',
    '@media(max-width:1280px)', '@media(max-height:820px)', '@media(max-width:760px)',
    '#questtracker{top:calc(var(--stats)'])
    assert.ok(css.includes(needle), 'missing CSS: ' + needle);
  assert.ok(src('ui/hud.js').includes("setProperty('--stats'"), 'hud must measure stats');
});

test('lighting floors: ambient, fill, emissive, hero light, shadows', () => {
  const sky = src('world/sky.js');
  assert.ok(sky.includes('AmbientLight'), 'ambient floor');
  assert.ok(sky.includes('noAtmosphere'), 'fill light excluded from atmosphere');
  assert.ok(sky.includes('left:-58'), 'wider shadow frustum');
  assert.ok(src('world/atmosphere.js').includes('noAtmosphere'));
  assert.ok(src('player/character.js').includes('heroGlow'), 'hero follow light');
  assert.ok(src('world/vegetation.js').includes("emissive:'#1c2f16'"), 'foliage emissive floor');
  assert.ok(src('main.js').includes('toneMappingExposure=1.14'));
});

test('atmosphere keeps readable light at day and sunset', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc9a3c4, 105, 640);
  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x72854e, 1.6);
  const sun = new THREE.DirectionalLight(0xffd09a, 2.7);
  const fill = new THREE.DirectionalLight(0xbcd6ff, 0.55);
  fill.userData.noAtmosphere = true;
  scene.add(hemi, sun, sun.target, fill, fill.target);
  const atm = createAtmosphere(scene, {});
  const pos = new THREE.Vector3(0, 5, 0);
  // t=30: daytime. t=126: sunset (low positive elevation).
  for (const [t, label] of [[30, 'day'], [126, 'sunset']]) {
    atm.update(0.016, t, pos, 'emerald');
    assert.ok(hemi.intensity >= 0.75, `${label} hemi too dim: ${hemi.intensity}`);
    assert.ok(sun.intensity >= 0.75, `${label} sun too dim: ${sun.intensity}`);
    assert.equal(fill.intensity, 0.55, 'fill light must not be driven by atmosphere');
    assert.ok(scene.fog.far >= 380, `${label} fog too close: ${scene.fog.far}`);
  }
  assert.ok(sunElevation(126) > 0 && sunElevation(126) < 0.35, 'sunset sample sanity');
  atm.dispose();
});
