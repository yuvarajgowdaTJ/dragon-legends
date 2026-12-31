import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LEGENDARIES, ZEPHYRA_ABILITIES, createLegendaryModel, createLegendaryAnimator } from '../src/dragon/legendary.js';
import { ANIM_MODES, ZEPHYRA_PERSONALITY, abilityPhase } from '../src/dragon/anims.js';

const EXPECTED = {
  inferno: ['Magma Torrent', 'Cinder Cyclone', 'Eruption Roar', 'Obsidian Aegis'],
  frostbane: ['Glacial Breath', 'Ice Spikes', 'Frozen Tempest', 'Crystal Barrier'],
  stormwing: ['Thunder Breath', 'Lightning Dash', 'Storm Roar', 'Thunder Shield'],
  verdant: ['Nature Energy Breath', 'Wing Gust', 'Forest Wrath', 'Aegis Shield'],
  eclipse: ['Shadow Breath', 'Void Surge', 'Dark Roar', 'Shadow Shield'],
};
const MODES = ['idle','walk','run','fly','glide','hover','takeoff','land','roar','breath','wingblast','shield','sleep','turn','rest','dive','stretch'];

test('V8.2 spec ability names, distinct prep charge times', () => {
  for (const d of LEGENDARIES) assert.deepEqual(d.abilities.map(a => a.name), EXPECTED[d.id], d.id);
  assert.deepEqual(ZEPHYRA_ABILITIES.map(a => a.name), ['Ember Breath','Wing Gust','Fearsome Roar','Aegis Shield']);
  const preps = [...LEGENDARIES.flatMap(d => d.abilities), ...ZEPHYRA_ABILITIES].map(a => a.prep);
  assert.ok(preps.every(p => p >= 0.25 && p <= 0.7), 'prep in range');
  assert.equal(new Set(preps).size, preps.length, 'all prep distinct');
  assert.equal(LEGENDARIES.find(d => d.id === 'stormwing').abilities[1].effect, 'dash');
});

test('V8.2 all 17 animation modes on Zephyra clips and every legendary', () => {
  for (const m of MODES) assert.ok(ANIM_MODES.includes(m), `Zephyra mode ${m}`);
  assert.ok(ZEPHYRA_PERSONALITY.headTilt > 0);
  for (const phase of ['prep','attack','recovery']) assert.ok(['breath','wingblast','roar','shield'].some(n => abilityPhase(n, phase === 'prep' ? 0.05 : phase === 'attack' ? 0.5 : 0.95).phase === phase));
  for (const d of LEGENDARIES) {
    const model = createLegendaryModel(d), anim = createLegendaryAnimator(model, d);
    for (const m of MODES) {
      assert.equal(anim.play(m, 0.01), true, `${d.id} ${m}`);
      for (let i = 0; i < 90; i++) anim.mixer.update(1 / 60);
      for (const b of Object.values(model.bones)) assert.ok([b.rotation.x, b.rotation.y, b.rotation.z].every(Number.isFinite), `${d.id} ${m} finite`);
    }
    // personality fields distinct-ish and present
    for (const k of ['headTilt','blinkRate','jawAmp','tailWave','idleEnergy','breathRate']) assert.ok(d.anim[k] > 0, `${d.id} ${k}`);
    // charge phase reporting
    anim.play('breath', 0.01); anim.mixer.update(0.05);
    assert.ok(['prep','attack','recovery'].includes(anim.chargePhase.phase));
  }
});

test('V8.2 reference silhouettes side by side', () => {
  const stats = {};
  for (const d of LEGENDARIES) {
    const model = createLegendaryModel(d);
    model.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model.root);
    let parts = 0, textured = 0;
    model.root.traverse(o => { if (o.isMesh) { parts++; if (o.material?.map || o.material?.bumpMap) textured++; } });
    stats[d.id] = { size: box.getSize(new THREE.Vector3()), parts, textured, minY: box.min.y };
    assert.ok(parts >= 120 && parts <= 220, `${d.id} parts ${parts}`);
    assert.ok(textured > 0, `${d.id} procedural scale/membrane textures`);
    assert.ok(Math.abs(stats[d.id].minY) < 0.16, `${d.id} grounded`);
  }
  assert.equal(Math.max(...Object.values(stats).map(s => s.size.x)), stats.stormwing.size.x, 'Stormwing widest');
  assert.equal(Math.max(...Object.values(stats).map(s => s.size.y)), stats.frostbane.size.y, 'Frostbane tallest');
  assert.ok(stats.eclipse.size.z / stats.eclipse.size.y > stats.inferno.size.z / stats.inferno.size.y, 'Eclipse serpentine');
  assert.ok(stats.inferno.size.x / stats.inferno.size.z < stats.stormwing.size.x / stats.stormwing.size.z, 'Inferno stockiest');
  // reference colors: dark Inferno/Eclipse/Stormwing, pale Frostbane, bark Verdant belly
  const lum = h => { const c = new THREE.Color(h); return c.r + c.g + c.b; };
  const by = Object.fromEntries(LEGENDARIES.map(d => [d.id, d]));
  assert.ok(lum(by.inferno.colors.body) < 0.6 && lum(by.eclipse.colors.body) < 0.6);
  assert.ok(lum(by.frostbane.colors.body) > 2.2);
  assert.ok(lum(by.stormwing.colors.body) < 1.0);
});
