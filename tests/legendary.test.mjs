import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  LEGENDARIES, ZEPHYRA_ABILITIES, legendaryById,
  createLegendaryModel, createLegendaryAnimator,
  dragonXpForLevel, applyDragonXp,
} from '../src/dragon/legendary.js';

const SLOTS = ['breath', 'wing', 'roar', 'shield'];
const BONES = ['hips', 'spine', 'chest', 'neck1', 'neck2', 'look', 'head', 'jaw',
  ...[0, 1, 2, 3, 4, 5].map((i) => 'tail' + i),
  ...['L', 'R'].flatMap((n) => ['fu', 'fl', 'ff', 'hu', 'hl', 'hf', 'wa', 'wb', 'wc',
    'f0', 'f1', 'f2', 'f3', 'lid', 'eye'].map((b) => b + n))];

function meshCount(root) {
  let n = 0, shadow = 0;
  root.traverse((o) => { if (o.isMesh) { n++; if (o.castShadow) shadow++; } });
  return { n, shadow };
}
function bbox(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  return { box, size: box.getSize(new THREE.Vector3()) };
}
// Drive an animator and report the range a bone rotation sweeps.
function sweep(anim, model, mode, bone, axis, seconds = 3) {
  anim.play(mode, 0.01);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    anim.mixer.update(1 / 60);
    const v = model.bones[bone].rotation[axis];
    lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  return hi - lo;
}

test('five legendary defs: unique ids/elements/regions/eggs, full contract shape', () => {
  assert.equal(LEGENDARIES.length, 5);
  assert.deepEqual(LEGENDARIES.map((d) => d.id),
    ['inferno', 'frostbane', 'stormwing', 'verdant', 'eclipse']);
  for (const key of ['element', 'species', 'region', 'eggId', 'name'])
    assert.equal(new Set(LEGENDARIES.map((d) => d[key])).size, 5, `unique ${key}`);
  assert.deepEqual(LEGENDARIES.map((d) => d.region),
    ['volcanic', 'frozen', 'sky', 'emerald', 'desert']);
  for (const d of LEGENDARIES) {
    assert.equal(legendaryById(d.id), d);
    assert.equal(d.eggPos.length, 2);
    assert.ok(d.eggPos.every(Number.isFinite));
    assert.ok(d.scale > 1 && d.scale < 1.6);
    assert.equal(d.saddle.length, 3);
    assert.ok(d.saddle[1] > 2.5, 'saddle sits on the back');
    for (const c of ['body', 'belly', 'accent', 'wing', 'glow'])
      assert.match(d.colors[c], /^#[0-9a-f]{6}$/i, `${d.id} colors.${c}`);
    assert.ok(d.lore.length > 40);
    for (const a of ['flapAmp', 'flapSpeed', 'gait', 'tailAmp'])
      assert.ok(d.anim[a] > 0, `${d.id} anim.${a}`);
    assert.equal(d.abilities.length, 4);
    assert.deepEqual(d.abilities.map((a) => a.slot), SLOTS);
  }
  assert.equal(legendaryById('nope'), null);
  // Stormwing's egg floats on a sky island; the rest sit on the ground.
  assert.ok(legendaryById('stormwing').eggY > 28);
  // Distinct animation character per dragon.
  assert.equal(new Set(LEGENDARIES.map((d) => d.anim.flapSpeed)).size, 5);
  assert.equal(new Set(LEGENDARIES.map((d) => d.anim.flapAmp)).size, 5);
});

test('abilities: distinct names/icons/cooldowns and the promised effects', () => {
  const all = LEGENDARIES.flatMap((d) => d.abilities);
  assert.equal(new Set(all.map((a) => a.name)).size, 20);
  assert.equal(new Set(all.map((a) => a.icon)).size, 20);
  assert.equal(new Set(all.map((a) => a.cooldown)).size, 20);
  for (const a of all) {
    assert.ok(a.cooldown > 0 && a.radius > 0 && a.damage >= 0);
    assert.ok(a.effect && a.icon && a.name);
  }
  const fx = (id) => legendaryById(id).abilities.map((a) => a.effect);
  assert.deepEqual(fx('inferno'), ['burn', 'burn', 'burn', 'shield']);
  assert.deepEqual(fx('frostbane'), ['freeze', 'freeze', 'freeze', 'shield']);
  assert.deepEqual(fx('stormwing'), ['chain', 'dash', 'stun', 'shield']);
  assert.deepEqual(fx('verdant'), ['root', 'root', 'root', 'heal']);
  assert.deepEqual(fx('eclipse'), ['weaken', 'shadowstep', 'weaken', 'shield']);
  // V8.2 spec names, exactly (Verdant deliberately shares Wing Gust /
  // Aegis Shield with Zephyra; uniqueness above is among legendaries).
  const names = (id) => legendaryById(id).abilities.map((a) => a.name);
  assert.deepEqual(names('verdant'),
    ['Nature Energy Breath', 'Wing Gust', 'Forest Wrath', 'Aegis Shield']);
  assert.deepEqual(names('inferno'),
    ['Magma Torrent', 'Cinder Cyclone', 'Eruption Roar', 'Obsidian Aegis']);
  assert.deepEqual(names('frostbane'),
    ['Glacial Breath', 'Ice Spikes', 'Frozen Tempest', 'Crystal Barrier']);
  assert.deepEqual(names('stormwing'),
    ['Thunder Breath', 'Lightning Dash', 'Storm Roar', 'Thunder Shield']);
  assert.deepEqual(names('eclipse'),
    ['Shadow Breath', 'Void Surge', 'Dark Roar', 'Shadow Shield']);
  assert.deepEqual(ZEPHYRA_ABILITIES.map((a) => a.name),
    ['Ember Breath', 'Wing Gust', 'Fearsome Roar', 'Aegis Shield']);
  // Charge-up prep: every ability (legendaries + Zephyra) has a distinct
  // prep in [0.25, 0.7]s.
  const preps = [...all, ...ZEPHYRA_ABILITIES].map((a) => a.prep);
  assert.equal(new Set(preps).size, 24);
  for (const prep of preps) assert.ok(prep >= 0.25 && prep <= 0.7, `prep ${prep}`);
  // Verdant heals on roar and shield.
  const verdant = legendaryById('verdant').abilities;
  assert.ok(verdant[2].heal > 0 && verdant[3].heal > verdant[2].heal);
  // Legendary breaths hit harder than Zephyra's.
  for (const d of LEGENDARIES) assert.ok(d.abilities[0].damage > ZEPHYRA_ABILITIES[0].damage);
});

test('Zephyra abilities: same 4-slot shape, wind breath / gust / fear / shield', () => {
  assert.equal(ZEPHYRA_ABILITIES.length, 4);
  assert.deepEqual(ZEPHYRA_ABILITIES.map((a) => a.slot), SLOTS);
  assert.deepEqual(ZEPHYRA_ABILITIES.map((a) => a.effect), ['wind', 'wind', 'fear', 'shield']);
  for (const a of ZEPHYRA_ABILITIES) {
    assert.ok(a.name && a.icon && a.cooldown > 0 && a.radius > 0 && a.damage >= 0);
  }
});

test('models build in Node: bones, part budget, feet on ground, facing +Z', () => {
  for (const d of LEGENDARIES) {
    const model = createLegendaryModel(d);
    assert.ok(model.root.isGroup);
    for (const name of BONES) {
      assert.ok(model.bones[name]?.isGroup, `${d.id} bone ${name}`);
      assert.equal(model.bones[name].name, name);
    }
    const { n, shadow } = meshCount(model.root);
    assert.ok(n > 120 && n < 220, `${d.id} part count ${n}`);
    assert.ok(shadow > n * 0.6, `${d.id} main parts cast shadows (${shadow}/${n})`);
    const { box, size } = bbox(model.root);
    assert.ok(box.min.y > -0.05 && box.min.y < 0.15, `${d.id} feet at y=${box.min.y}`);
    assert.ok(size.x > 12 && size.y > 3.5 && size.z > 9, `${d.id} legendary size ${size.toArray()}`);
    // Head end is +Z, tail tip is -Z.
    const head = new THREE.Vector3(), tail = new THREE.Vector3();
    model.bones.head.getWorldPosition(head);
    model.bones.tail5.getWorldPosition(tail);
    assert.ok(head.z > 2 && tail.z < -3, `${d.id} forward +Z`);
    // Saddle sits above the hips and below the head (on the back).
    const hips = new THREE.Vector3();
    model.bones.hips.getWorldPosition(hips);
    assert.ok(d.saddle[1] > hips.y && d.saddle[1] < head.y + 0.6, `${d.id} saddle height`);
  }
});

test('models are not recolours: dimensions and part counts all differ', () => {
  const stats = LEGENDARIES.map((d) => {
    const model = createLegendaryModel(d);
    return { id: d.id, size: bbox(model.root).size, parts: meshCount(model.root).n };
  });
  assert.equal(new Set(stats.map((s) => s.parts)).size, 5, 'part counts differ');
  for (let i = 0; i < stats.length; i++) {
    for (let j = i + 1; j < stats.length; j++) {
      const a = stats[i].size, b = stats[j].size;
      const rel = ['x', 'y', 'z'].map((k) => Math.abs(a[k] - b[k]) / Math.max(a[k], b[k]));
      assert.ok(Math.max(...rel) > 0.06,
        `${stats[i].id} vs ${stats[j].id} differ meaningfully (${rel.map((r) => r.toFixed(2))})`);
    }
  }
  // Signature silhouettes: Stormwing widest span, Frostbane tallest,
  // Eclipse longest tail (greatest length for its height), Inferno stockiest.
  const by = Object.fromEntries(stats.map((s) => [s.id, s.size]));
  assert.equal(Math.max(...stats.map((s) => s.size.x)), by.stormwing.x);
  assert.equal(Math.max(...stats.map((s) => s.size.y)), by.frostbane.y);
  assert.ok(by.eclipse.z / by.eclipse.y > by.inferno.z / by.inferno.y);
  assert.ok(by.inferno.x / by.inferno.z < by.stormwing.x / by.stormwing.z);
});

test('animator: fly flaps wings, walk moves legs, breath/roar open the jaw', () => {
  for (const d of LEGENDARIES) {
    const model = createLegendaryModel(d);
    const anim = createLegendaryAnimator(model, d);
    assert.equal(anim.current, 'idle');
    for (const mode of ['fly', 'glide', 'hover'])
      assert.equal(anim.actions[mode].timeScale, 1, `${mode} action timeScale`);
    assert.ok(sweep(anim, model, 'fly', 'waL', 'z') > 0.55, `${d.id} wing flap`);
    assert.ok(sweep(anim, model, 'fly', 'waR', 'z') > 0.55, `${d.id} right wing flap`);
    assert.ok(sweep(anim, model, 'walk', 'fuL', 'x') > 0.35, `${d.id} walk legs`);
    assert.ok(sweep(anim, model, 'walk', 'huR', 'x') > 0.35, `${d.id} walk hind legs`);
    assert.ok(sweep(anim, model, 'run', 'fuL', 'x') > 0.5, `${d.id} run stride`);
    // Jaw opens wide mid-breath / mid-roar, then the one-shot settles to idle.
    anim.play('breath', 0.01);
    let jaw = 0;
    for (let i = 0; i < 60; i++) { anim.mixer.update(1 / 60); jaw = Math.max(jaw, model.bones.jaw.rotation.x); }
    assert.ok(jaw > 0.6, `${d.id} breath jaw ${jaw}`);
    for (let i = 0; i < 180; i++) anim.mixer.update(1 / 60);
    assert.equal(anim.current, 'idle', `${d.id} breath returns to idle`);
    assert.ok(Math.abs(model.bones.jaw.rotation.x) < 0.25, `${d.id} jaw closes`);
    anim.play('roar', 0.01);
    jaw = 0;
    for (let i = 0; i < 90; i++) { anim.mixer.update(1 / 60); jaw = Math.max(jaw, model.bones.jaw.rotation.x); }
    assert.ok(jaw > 0.55, `${d.id} roar jaw ${jaw}`);
  }
});

test('animator: every mode runs, one-shots finish, glide is calmer than fly', () => {
  const d = legendaryById('stormwing');
  const model = createLegendaryModel(d);
  const anim = createLegendaryAnimator(model, d);
  for (const mode of ['idle', 'walk', 'run', 'fly', 'glide', 'hover',
    'takeoff', 'land', 'roar', 'breath', 'wingblast', 'shield', 'sleep']) {
    assert.equal(anim.play(mode, 0.05), true, `play ${mode}`);
    for (let i = 0; i < 300; i++) anim.mixer.update(1 / 60);
    for (const name of BONES) {
      const r = model.bones[name].rotation;
      assert.ok([r.x, r.y, r.z].every(Number.isFinite), `${mode} ${name} finite`);
    }
  }
  assert.equal(anim.play('bogus'), false);
  const flyRange = sweep(anim, model, 'fly', 'waL', 'z');
  const glideRange = sweep(anim, model, 'glide', 'waL', 'z');
  assert.ok(glideRange < flyRange * 0.4, `glide ${glideRange} calmer than fly ${flyRange}`);
  // Sleep lowers the hips; takeoff raises them.
  const hipsY = () => model.bones.hips.position.y;
  anim.play('idle', 0.01);
  for (let i = 0; i < 60; i++) anim.mixer.update(1 / 60);
  const idleY = hipsY();
  anim.play('sleep', 0.01);
  for (let i = 0; i < 120; i++) anim.mixer.update(1 / 60);
  assert.ok(hipsY() < idleY - 0.5, 'sleep settles down');
  // timeScale speeds the flap phase.
  anim.play('fly', 0.01);
  anim.actions.fly.timeScale = 2;
  const fast = sweep(anim, model, 'fly', 'waL', 'z', 1);
  anim.actions.fly.timeScale = 1;
  assert.ok(fast > 0.8, 'timeScale respected');
});

test('animator character differs per dragon (flap amplitude/speed, gait)', () => {
  const flap = {};
  for (const d of LEGENDARIES) {
    const model = createLegendaryModel(d);
    const anim = createLegendaryAnimator(model, d);
    flap[d.id] = sweep(anim, model, 'fly', 'waL', 'z');
    assert.ok(anim.actions.fly.duration > 0);
  }
  // Stormwing (flapAmp .95) beats much deeper than Inferno (.62).
  assert.ok(flap.stormwing > flap.inferno * 1.3, JSON.stringify(flap));
  // Faster flapSpeed => shorter fly cycle.
  const dur = (id) => {
    const d = legendaryById(id);
    return createLegendaryAnimator(createLegendaryModel(d), d).actions.fly.duration;
  };
  assert.ok(dur('stormwing') < dur('inferno'));
});

test('dragon XP: curve, multi-level gains, leftover, clamping', () => {
  assert.equal(dragonXpForLevel(1), 100);
  assert.equal(dragonXpForLevel(2), 150);
  assert.ok(dragonXpForLevel(10) > dragonXpForLevel(9));
  assert.equal(dragonXpForLevel(0), 100);
  assert.equal(dragonXpForLevel('x'), 100);

  const rec = { level: 1, xp: 0 };
  assert.equal(applyDragonXp(rec, 60), 0);
  assert.deepEqual(rec, { level: 1, xp: 60 });
  assert.equal(applyDragonXp(rec, 40), 1);
  assert.deepEqual(rec, { level: 2, xp: 0 });
  // Multi-level: 150 (L2) + 200 (L3) + 250 (L4) = 600 exactly -> level 5.
  assert.equal(applyDragonXp(rec, 600), 3);
  assert.deepEqual(rec, { level: 5, xp: 0 });
  assert.equal(applyDragonXp(rec, 10000) > 5, true);
  assert.ok(rec.xp < dragonXpForLevel(rec.level));
  // Negative / invalid gains never take XP away; broken records are repaired.
  const before = { ...rec };
  assert.equal(applyDragonXp(rec, -50), 0);
  assert.equal(applyDragonXp(rec, NaN), 0);
  assert.deepEqual(rec, before);
  const broken = {};
  assert.equal(applyDragonXp(broken, 100), 1);
  assert.deepEqual(broken, { level: 2, xp: 0 });
  assert.throws(() => applyDragonXp(null, 10), TypeError);
});
