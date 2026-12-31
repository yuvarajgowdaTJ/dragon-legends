import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCharacter} from '../src/player/character.js';
import {createAnimator} from '../src/dragon/brain.js';
import {applyFlightLegs} from '../src/dragon/legpose.js';

const bodyOf = hero => hero.root.children[0].children[0]; // rig -> body

test('sword attack is upper-body only: body never pitches into the ground', () => {
  const hero = createCharacter();
  let maxPitch = 0, maxYaw = 0;
  // Repeated heavy attacks, standing and running — the old code added
  // pitch onto body.rotation every frame and accumulated past 2.5 rad.
  for (let i = 0; i < 600; i++) {
    const attack = {t: Math.min(1, (i % 40) / 25), type: i % 80 < 40 ? 'heavy' : 'basic'};
    hero.animate(1 / 60, i / 60, {speed: i < 300 ? 0 : 8, grounded: true, attack});
    const body = bodyOf(hero);
    maxPitch = Math.max(maxPitch, Math.abs(body.rotation.x));
    maxYaw = Math.max(maxYaw, Math.abs(body.rotation.y));
    assert.ok(Math.abs(body.position.y + 1.15) < 0.12, `body Y offset ${body.position.y}`);
  }
  assert.ok(maxPitch < 0.65, `max body pitch ${maxPitch} rad (was >2.5)`);
  assert.ok(maxYaw < 1.1, `max body twist ${maxYaw} rad`);
  // And it settles back upright once attacks stop.
  for (let i = 0; i < 120; i++) hero.animate(1 / 60, 10 + i / 60, {speed: 0, grounded: true});
  assert.ok(Math.abs(bodyOf(hero).rotation.x) < 0.05);
});

function fakeDragon() {
  const names = ['hips','spine','chest','neck1','neck2','head','jaw',
    ...[0,1,2,3,4,5].map(i => 'tail' + i),
    ...['L','R'].flatMap(n => ['fu','fl','ff','hu','hl','hf','wa','wb','wc','f0','f1','f2','f3'].map(b => b + n))];
  const root = new THREE.Group(), bones = {};
  for (const n of names) {
    const b = new THREE.Bone(); b.name = n;
    if (n === 'hips') b.position.set(0, 1.7, -0.7);
    bones[n] = b; root.add(b);
  }
  return {root, bones};
}

test('wings flap in flight and resume after an ability clip', () => {
  const model = fakeDragon();
  const anim = createAnimator(model);
  const wingRange = seconds => {
    let lo = 9, hi = -9;
    for (let i = 0; i < seconds * 60; i++) {
      anim.mixer.update(1 / 60);
      lo = Math.min(lo, model.bones.waL.rotation.z);
      hi = Math.max(hi, model.bones.waL.rotation.z);
    }
    return hi - lo;
  };
  anim.play('fly'); anim.actions.fly.timeScale = 1.4;
  assert.ok(wingRange(4) > 0.8, 'natural flap amplitude in flight');
  // Ability owns the body, then flight resumes (abilityT expiry in
  // brain.update is what triggers this play() call while mounted).
  anim.play('breath', 0.18);
  wingRange(2); // breath finishes and clamps
  anim.play('fly', 0.6); anim.actions.fly.timeScale = 1.4;
  assert.ok(wingRange(4) > 0.8, 'flapping resumes after ability, not frozen');
  for (const clip of ['glide', 'hover', 'takeoff', 'idle']) {
    anim.play(clip, 0.3);
    assert.ok(Number.isFinite(wingRange(2)), `${clip} produces finite wing angles`);
  }
});

test('flight legs stay tucked through turns, reach only near ground', () => {
  const model = fakeDragon();
  const anim = createAnimator(model);
  anim.play('breath', 0.18); // ability clip: legs at standing rest pose (0)
  for (let i = 0; i < 120; i++) anim.mixer.update(1 / 60);
  assert.ok(Math.abs(model.bones.fuL.rotation.x) < 0.05, 'ability clip legs start straight');
  // Simulate a banking turn in flight with the overlay applied per frame.
  let prev = null, maxStep = 0;
  for (let i = 0; i < 240; i++) {
    anim.mixer.update(1 / 60);
    applyFlightLegs(model.bones, 0, Math.sin(i / 10) * 0.02);
    const fu = model.bones.fuL.rotation.x;
    if (prev !== null && i > 30) maxStep = Math.max(maxStep, Math.abs(fu - prev)); // skip initial tuck transition
    prev = fu;
    assert.equal(model.bones.fuL.rotation.y, 0);
    assert.equal(model.bones.fuL.rotation.z, 0);
  }
  assert.ok(model.bones.fuL.rotation.x > 0.4, `legs tucked, fu=${model.bones.fuL.rotation.x}`);
  assert.ok(model.bones.huL.rotation.x > 0.45, 'hind legs tucked');
  assert.ok(maxStep < 0.05, `no leg spinning, max per-frame step ${maxStep}`);
  // Final approach: reach extends legs down/forward.
  applyFlightLegs(model.bones, 1, 0, 1);
  assert.ok(model.bones.fuL.rotation.x < -0.4, 'front legs reach for ground');
  assert.ok(model.bones.huL.rotation.x < -0.4, 'hind legs reach for ground');
});
