import test from 'node:test';
import assert from 'node:assert';
import * as THREE from 'three';
import { stepMixer } from '../src/dragon/mixerstep.js';

test('additive head offset does not accumulate on a constant track', () => {
  const root = new THREE.Object3D(), neck = new THREE.Object3D();
  neck.name = 'neck1'; root.add(neck);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(new THREE.AnimationClip('idle', 1, [
    new THREE.QuaternionKeyframeTrack('neck1.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1])])).play();
  for (let i = 0; i < 600; i++) { stepMixer(mixer, { neck }, 1 / 60); neck.rotation.y += 0.1; }
  assert.ok(Math.abs(neck.rotation.y - 0.1) < 1e-6, String(neck.rotation.y));
});
