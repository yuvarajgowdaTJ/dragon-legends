import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LEGENDARIES, createLegendaryModel } from '../src/dragon/legendary.js';

// V8.2 eye fix: irises were buried inside the skull so only a black pupil
// bead showed (user screenshot). Every dragon now has a dark socket, a
// large almond glowing iris protruding clear of the skull, slit pupil,
// glint, and a lid that still covers the eye when blinking shut.
const EYE = { inferno: 'ff2d16', frostbane: '1479ff', stormwing: 'ffc81f', verdant: '2dff62', eclipse: 'b45cff' };
test('legendary eyes: glowing almond iris, pupil, glint, blink lid', () => {
  for (const d of LEGENDARIES) {
    const m = createLegendaryModel(d);
    m.root.updateMatrixWorld(true);
    for (const n of ['L', 'R']) {
      const s = n === 'L' ? 1 : -1;
      const eye = m.bones['eye' + n];
      assert.equal(eye.children.length, 5, `${d.id} ${n} socket+iris+core+pupil+glint`);
      const [socket, iris, core, pupil, glint] = eye.children;
      const box = (o) => new THREE.Box3().setFromObject(o);
      const irisBox = box(iris), size = irisBox.getSize(new THREE.Vector3());
      assert.ok(size.y > 0.1 && size.y < 0.32 && size.z > size.y * 1.2, `${d.id} ${n} small almond iris ${size.toArray()}`);
      assert.ok(iris.material.emissiveIntensity >= 1 && iris.material.emissiveIntensity <= 1.6, `${d.id} iris saturated not blown out`);
      assert.ok(core.material.emissiveIntensity >= 1.8, `${d.id} bright core`);
      assert.equal(iris.material.emissive.getHexString(), EYE[d.id], `${d.id} iris colour`);
      // Iris protrudes well beyond the eye-bone centre (out of the skull).
      const eyeX = eye.getWorldPosition(new THREE.Vector3()).x;
      const outer = s > 0 ? irisBox.max.x : -irisBox.min.x;
      assert.ok(outer > Math.abs(eyeX) + 0.06, `${d.id} ${n} iris protrudes`);
      assert.ok(box(pupil).getSize(new THREE.Vector3()).y > size.y * 0.45, `${d.id} slit pupil tall`);
      assert.ok(glint.material.emissiveIntensity >= 2, `${d.id} glint bright`);
      assert.ok(box(socket).getSize(new THREE.Vector3()).z > size.z, `${d.id} socket outline`);
      // Blink: rotating the lid shut (brain overlay pose) covers the pupil.
      m.bones['lid' + n].rotation.z = s * -1.57;
      m.root.updateMatrixWorld(true);
      const lidBox = box(m.bones['lid' + n].children[0]);
      const lidOuter = s > 0 ? lidBox.max.x : -lidBox.min.x;
      const pupilOuter = s > 0 ? box(pupil).max.x : -box(pupil).min.x;
      assert.ok(lidOuter > pupilOuter, `${d.id} ${n} lid covers eye when shut`);
      m.bones['lid' + n].rotation.z = 0;
    }
  }
});

test('Zephyra eyes: bright cyan almond iris clear of the skull', async () => {
  globalThis.document = { createElement: () => ({ width: 0, height: 0,
    getContext: () => new Proxy({}, { get: (t, k) =>
      (k === 'createRadialGradient' || k === 'createLinearGradient')
        ? () => ({ addColorStop() {} }) : () => {} }) }) };
  const { createDragonModel } = await import('../src/dragon/model.js');
  const m = createDragonModel();
  assert.ok(Math.abs(m.bones.eyeL.position.x) >= 0.35, 'eye bone on skull surface');
  // Glow-group vertices near the eye: iris must reach x>0.5 (skull ~0.42)
  // with bright cyan colour values (>1 = unlit glow), both sides.
  const pos = m.mesh.geometry.attributes.position, col = m.mesh.geometry.attributes.color;
  for (const s of [1, -1]) {
    let maxX = 0, bright = 0, almond = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) * s, y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(y - 3.56) < 0.2 && Math.abs(z - 2.57) < 0.25 && x > 0.4) {
        maxX = Math.max(maxX, x);
        if (col.getZ(i) > 1.8 && col.getY(i) > 0.9) bright++;
        if (Math.abs(z - 2.57) > 0.14) almond++;
      }
    }
    assert.ok(maxX > 0.5, `side ${s} iris protrudes x=${maxX}`);
    assert.ok(bright > 40, `side ${s} glowing cyan vertices ${bright}`);
    assert.ok(almond > 20, `side ${s} almond length vertices ${almond}`);
  }
});

test('fade shader compiles for MeshBasicMaterial (Zephyra glow/eyes)', async () => {
  const { fadeable } = await import('../src/world/fade.js');
  for (const mat of [new THREE.MeshBasicMaterial({ vertexColors: true }),
                     new THREE.MeshStandardMaterial({ vertexColors: true })]) {
    fadeable(mat);
    const shader = { uniforms: {},
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <clipping_planes_fragment>' };
    mat.onBeforeCompile(shader, null);
    assert.ok(!shader.fragmentShader.includes('vViewPosition'),
      'no vViewPosition (undeclared in MeshBasicMaterial — broke the eye glow group)');
    assert.ok(shader.vertexShader.includes('varying vec3 vFadeViewPos'));
    assert.ok(shader.fragmentShader.includes('varying vec3 vFadeViewPos'));
  }
});
