// V10.4 main-world environment polish renderer. All placement comes from
// world-polish-core.js (region-checked, keep-out-clear). Geometry is
// merged into a handful of material bags or instanced, so the whole
// layer costs ~30 draw calls. No gameplay systems are touched; solid
// landmarks/pads register ordinary colliders, paths/bridges/decor do not.
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { paint, tint, merge, lumpy, glowPoints } from './noise.js';
import { LANDMARKS, PATHS, BRIDGES, LANDING_PADS, SKY_ISLETS,
  MOUNTAIN_RING, generateScatter } from './world-polish-core.js';

export function createWorldPolish(scene, colliders = [], islands = []) {
  const group = new THREE.Group(); group.name = 'world-polish-v104'; scene.add(group);
  const stone = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: '#241c30' });
  const smooth = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1c2f16', emissiveIntensity: 1.3 });
  const glowMat = c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.25, roughness: .25, flatShading: true });
  const part = (geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
    tint(geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z), color);
  const bags = { stone: [], smooth: [] };
  const glowBags = new Map();
  const glow = (geo, color) => {
    if (!glowBags.has(color)) glowBags.set(color, []);
    // Normalise to painted non-indexed geometry so merges never mix
    // indexed (torus) and non-indexed (octahedron) attribute sets.
    glowBags.get(color).push(geo.attributes.color ? geo : tint(geo, '#ffffff'));
  };
  const blob = (r, x, y, z, c, d = 1) => paint(lumpy(new THREE.IcosahedronGeometry(r, d), .45, 2.2 / r).translate(x, y, z),
    (col, py, ny, k) => col.set(c).multiplyScalar(.9 + ny * .24 + k * .2));
  const crystalGeo = (r, h, x, y, z, rz = 0) =>
    new THREE.OctahedronGeometry(r).scale(1, h, 1).rotateZ(rz).translate(x, y, z);

  // ---- Landmarks -------------------------------------------------------
  for (const l of LANDMARKS) {
    const y = heightAt(l.x, l.z) - .3, ry = Math.atan2(-l.x, -l.z);
    const put = (geo, bag = 'stone') => bags[bag].push(geo.rotateY(ry).translate(l.x, y, l.z));
    const putGlow = geo => glow(geo.rotateY(ry).translate(l.x, y, l.z), l.color);
    if (l.kind === 'tower') {
      put(merge([
        part(new THREE.CylinderGeometry(3.2, 4, 17, 10), l.color, 0, 8.5, 0),
        part(new THREE.CylinderGeometry(4.1, 4.1, 1.2, 10), l.color, 0, 17.4, 0),
        part(new THREE.ConeGeometry(4.6, 6, 10), l.accent, 0, 21, 0),
        part(new THREE.BoxGeometry(2.2, 4.6, .4), '#2a2438', 0, 2.3, 3.9),
        ...[0, 1, 2].map(i => part(new THREE.BoxGeometry(.9, 1.6, .3), '#ffe9a8', Math.sin(i * 2.1) * 3.4, 7 + i * 4, Math.cos(i * 2.1) * 3.4, 0, i * 2.1)),
      ]));
      putGlow(crystalGeo(.55, 2.2, 0, 25.2, 0));
      colliders.push({ x: l.x, z: l.z, r: l.r, top: y + 18 });
    } else if (l.kind === 'crystal') {
      put(merge([0, 1, 2, 3, 4].map(i => part(
        lumpy(new THREE.IcosahedronGeometry(1.6 - i * .2, 1), .5, 1.2), '#7d718c',
        Math.cos(i * 1.26) * 3.4, .6, Math.sin(i * 1.26) * 3.4))));
      putGlow(merge([crystalGeo(1.7, 4.6, 0, 6.4, 0), crystalGeo(1, 3.4, 2.6, 4.2, 1, -.4),
        crystalGeo(.9, 3, -2.5, 3.8, -.8, .42), crystalGeo(.7, 2.6, .8, 3.2, -2.4, .2)]));
      colliders.push({ x: l.x, z: l.z, r: l.r, top: y + 11 });
    } else if (l.kind === 'statue') {
      // Stylised dragon statue: plinth, coiled body, neck/head, wings, tail.
      put(merge([
        part(new THREE.CylinderGeometry(3.6, 4.4, 2.2, 10), '#6a5a8f', 0, 1.1, 0),
        part(new THREE.TorusGeometry(2, .85, 8, 18), l.color, 0, 3.1, 0, Math.PI / 2),
        part(new THREE.CylinderGeometry(.75, 1.15, 5.2, 8), l.color, 0, 6.2, 1.2, .5),
        part(new THREE.ConeGeometry(1.05, 3, 7), l.color, 0, 9.6, 2.6, 1.9),
        part(new THREE.ConeGeometry(.32, 1.7, 5), l.accent, -.7, 10.6, 1.7, -.7, 0, .5),
        part(new THREE.ConeGeometry(.32, 1.7, 5), l.accent, .7, 10.6, 1.7, -.7, 0, -.5),
        part(new THREE.BoxGeometry(5.6, .35, 2.6), l.color, -3.4, 7.6, -.6, 0, .35, .5),
        part(new THREE.BoxGeometry(5.6, .35, 2.6), l.color, 3.4, 7.6, -.6, 0, -.35, -.5),
        part(new THREE.ConeGeometry(.55, 5.5, 6), l.color, 0, 3.4, -3.6, -1.25),
      ]));
      putGlow(merge([crystalGeo(.4, 1.8, 0, 12.4, 2.2)]));
      colliders.push({ x: l.x, z: l.z, r: l.r, top: y + 10 });
    } else if (l.kind === 'cave') {
      put(merge([
        part(lumpy(new THREE.IcosahedronGeometry(6.5, 1), .45, .5), l.color, 0, 3.4, -2),
        part(new THREE.TorusGeometry(3.4, 1, 7, 14, Math.PI), '#8d89a0', 0, .4, 2.6),
        part(new THREE.CircleGeometry(3.3, 14), '#120e1c', 0, 3, 2.55),
      ]));
      putGlow(merge([crystalGeo(.5, 2.4, -4.2, 2.4, 2.4, .3), crystalGeo(.45, 2.1, 4.2, 2.1, 2.4, -.3)]));
      colliders.push({ x: l.x, z: l.z, r: l.r, top: y + 9 });
    } else if (l.kind === 'shrine') {
      put(merge([
        part(new THREE.CylinderGeometry(4.2, 4.8, .8, 10), '#6a5a8f', 0, .4, 0),
        part(new THREE.CylinderGeometry(3, 3.5, .8, 10), '#7a5c8f', 0, 1.15, 0),
        ...[0, 1, 2, 3].map(i => part(new THREE.CylinderGeometry(.42, .55, 5.4, 7), '#8d89a0',
          Math.cos(i * 1.57 + .78) * 3.3, 3.4, Math.sin(i * 1.57 + .78) * 3.3)),
        part(new THREE.TorusGeometry(3.3, .34, 7, 22), '#e8b94f', 0, 6.3, 0, Math.PI / 2),
      ]));
      putGlow(crystalGeo(1.05, 3.2, 0, 4.6, 0));
      colliders.push({ x: l.x, z: l.z, r: l.r, top: y + 7 });
    } else { // ruins: broken columns, fallen arch, rubble
      const parts = [part(new THREE.BoxGeometry(11, .9, 9), l.color, 0, .45, 0)];
      for (let i = 0; i < 6; i++) {
        const h = 3 + ((i * 37) % 5);
        parts.push(part(new THREE.CylinderGeometry(.75, .9, h, 8), l.color,
          -4.5 + (i % 3) * 4.5, h / 2 + .8, i < 3 ? -3.4 : 3.4));
      }
      parts.push(part(new THREE.BoxGeometry(10.5, 1, 1.4), l.color, 0, 8.6, -3.4));
      parts.push(part(new THREE.CylinderGeometry(.7, .7, 5, 8), l.color, 2.5, 1.2, .5, 0, .6, Math.PI / 2));
      put(merge(parts));
      colliders.push({ x: l.x, z: l.z, r: l.r, top: y + 9 });
    }
  }

  // ---- Landing pads + sky islets --------------------------------------
  const padTops = [];
  for (const p of LANDING_PADS) {
    const y = heightAt(p.x, p.z);
    const top = y + 1.1; padTops.push({ ...p, top });
    bags.stone.push(part(new THREE.CylinderGeometry(p.r, p.r * 1.12, 2.2, 22), '#7a5c8f', p.x, y, p.z));
    bags.smooth.push(part(new THREE.CylinderGeometry(p.r * .92, p.r * .92, .35, 22), '#62c25a', p.x, top, p.z));
    glow(new THREE.TorusGeometry(p.r * .78, .16, 7, 36).rotateX(Math.PI / 2).translate(p.x, top + .3, p.z), '#7ff6ff');
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + .78;
      glow(crystalGeo(.45, 2.4, p.x + Math.cos(a) * (p.r + 1.6), y + 2.2, p.z + Math.sin(a) * (p.r + 1.6)), '#7ff6ff');
    }
    colliders.push({ x: p.x, z: p.z, r: p.r, top: top + .18 });
  }
  const isletGroups = [];
  for (const s of SKY_ISLETS) {
    const g = new THREE.Group(); g.position.set(s.x, s.y, s.z); group.add(g);
    const rock = new THREE.Mesh(paint(lumpy(new THREE.ConeGeometry(s.r, s.r * 1.7, 18, 8), .35, .6).rotateX(Math.PI),
      (c, py, ny, k) => c.set('#9a7a90').multiplyScalar(.78 + k * .55)), stone);
    rock.position.y = -s.r * .85; rock.castShadow = true; g.add(rock);
    const topMesh = new THREE.Mesh(tint(new THREE.CylinderGeometry(s.r * 1.02, s.r * .94, 1.8, 22), '#62c25a'), stone);
    topMesh.position.y = .6; topMesh.receiveShadow = true; g.add(topMesh);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(s.r * .72, .16, 7, 40).rotateX(Math.PI / 2), glowMat(s.color));
    ring.position.y = 1.75; g.add(ring);
    const shard = new THREE.Mesh(crystalGeo(1.1, 3.4, 0, 0, 0), glowMat(s.color));
    shard.position.set(s.r * .62, 5, -s.r * .4); g.add(shard);
    g.add(glowPoints([0, 4, 0, 0, -s.r * 1.5, 0], s.color, 9, .7));
    const isl = { g, y: s.y, x: s.x, z: s.z, r: s.r * .92, topY: () => g.position.y + 1.5 };
    islands.push(isl); isletGroups.push(isl);
  }

  // ---- Distant mountain ring ------------------------------------------
  for (const m of MOUNTAIN_RING) {
    const g = lumpy(new THREE.ConeGeometry(m.r, m.h, 9, 4), .5, .05);
    bags.stone.push(paint(g.translate(m.x, m.h / 2 - 6, m.z), (c, py, ny, k) => {
      const u = (py + 6) / m.h;
      c.set(m.snow && u > .62 ? '#eef4ff' : u < .3 ? '#4a7a52' : '#756a8c').multiplyScalar(.85 + k * .35);
    }));
  }

  // ---- Paths (flat slabs following terrain, no colliders) -------------
  const slabGeo = tint(new THREE.BoxGeometry(1, .22, 1), '#cbb98f');
  const slabs = [];
  for (const p of PATHS) {
    const L = Math.hypot(p.to[0] - p.from[0], p.to[1] - p.from[1]);
    const n = Math.floor(L / 3.2);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = p.from[0] + (p.to[0] - p.from[0]) * t, z = p.from[1] + (p.to[1] - p.from[1]) * t;
      slabs.push({ x, y: heightAt(x, z) + .14, z, s: 1, w: p.width, d: 3.4,
        ry: Math.atan2(p.to[0] - p.from[0], p.to[1] - p.from[1]) });
    }
  }
  // ---- Bridges ----------------------------------------------------------
  for (const b of BRIDGES) {
    const y = Math.max(heightAt(b.x, b.z), 1.6) + 1.4;
    const deck = [
      part(new THREE.BoxGeometry(b.width, .7, b.length), '#9a6a3a', 0, 0, 0),
      part(new THREE.BoxGeometry(.5, 1.3, b.length), '#765034', -b.width / 2, 1, 0),
      part(new THREE.BoxGeometry(.5, 1.3, b.length), '#765034', b.width / 2, 1, 0),
      ...[-.38, 0, .38].map(t => part(new THREE.CylinderGeometry(.8, 1.1, 6, 7), '#8d89a0', 0, -3.4, t * b.length)),
    ];
    bags.stone.push(merge(deck).rotateY(b.angle).translate(b.x, y, b.z));
    glow(crystalGeo(.4, 2, b.x - Math.cos(b.angle) * b.width / 2, y + 2.6, b.z + Math.sin(b.angle) * b.width / 2), '#ffd84a');
  }
  // Ponds + a magical stream ribbon (flat emissive discs, no colliders).
  const pondMat = new THREE.MeshStandardMaterial({ color: '#2a7ab8', emissive: '#1a4a72', emissiveIntensity: .7, roughness: .15, transparent: true, opacity: .88 });
  const ponds = [[-88, 84, 13], [108, 66, 11], [-58, -118, 12], [148, 128, 12]];
  for (const [x, z, r] of ponds) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 26).rotateX(-Math.PI / 2), pondMat);
    m.position.set(x, heightAt(x, z) + .32, z); m.receiveShadow = true; group.add(m);
  }

  // ---- Instanced scatter -------------------------------------------------
  const scatter = generateScatter(heightAt);
  const counts = {};
  function instanced(geo, mat, list, shadow = false) {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D();
    list.forEach((t, i) => {
      d.position.set(t.x, t.y - .12, t.z); d.rotation.set(0, t.ry, 0);
      d.scale.set(t.s, t.s * t.sy, t.s); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere();
    m.castShadow = shadow; m.receiveShadow = true; group.add(m);
  }
  const trunk = h => tint(new THREE.CylinderGeometry(.22, .5, h, 7).translate(0, h / 2, 0), '#ab7d4f');
  const glowTreeCols = ['#ff8fc0', '#b45cff', '#35e8ff', '#ffd84a'];
  glowTreeCols.forEach((c, v) => {
    const geo = merge([trunk(4.2), blob(2.3, 0, 5.6, 0, c), blob(1.5, 1.7, 4.6, .4, c),
      blob(1.6, -1.5, 5, -.5, c), blob(1.3, .1, 7.3, .3, '#ffffff')]);
    instanced(geo, smooth, scatter.glowTrees.filter(t => t.v === v), true);
  });
  instanced(merge([tint(new THREE.CylinderGeometry(.24, .42, 6.5, 7).rotateZ(.14).translate(0, 3.2, 0), '#9a7a4a'),
    ...[0, 1, 2, 3, 4, 5].map(i => blob(1.9, Math.cos(i * 1.05) * 1.7, 6.9 - (i % 2) * .5, Math.sin(i * 1.05) * 1.7, '#3fae5a'))]),
    smooth, scatter.palms, true);
  ['#ff6fae', '#b45cff', '#35e8ff', '#ff9a3d'].forEach((c, v) => {
    instanced(merge([tint(new THREE.CylinderGeometry(.34, .5, 1.5, 8).translate(0, .75, 0), '#f2e6d0'),
      tint(new THREE.ConeGeometry(1.35, 1.1, 10).translate(0, 1.95, 0), c)]),
      smooth, scatter.mushrooms.filter(t => t.v === v));
  });
  ['#46aa50', '#ff8fc0', '#5cbc4e', '#8f7ae0'].forEach((c, v) => {
    instanced(merge([blob(.85, 0, .5, 0, c, 0), blob(.6, .75, .38, .15, c, 0), blob(.55, -.65, .34, -.2, '#37965a', 0)]),
      smooth, scatter.bushes.filter(t => t.v === v));
  });
  instanced(paint(lumpy(new THREE.ConeGeometry(1.5, 6.5, 7, 3), .5, .8).translate(0, 3, 0),
    (c, py, ny, k) => c.set(py > 4.6 ? '#eef4ff' : '#8d89a0').multiplyScalar(.8 + k * .4)),
    stone, scatter.rockSpires, true);
  ['#b45cff', '#35e8ff', '#ff7a2a', '#ffd84a'].forEach((c, v) => {
    instanced(merge([crystalGeo(.55, 3.2, 0, 1.7, 0), crystalGeo(.4, 2.5, .75, 1.3, .3, -.4),
      crystalGeo(.36, 2.2, -.7, 1.15, -.25, .42)]),
      glowMat(c), scatter.crystalClusters.filter(t => t.v === v));
  });
  instanced(merge([tint(new THREE.CylinderGeometry(.14, .2, 3.4, 6).translate(0, 1.7, 0), '#5a4a6a'),
    tint(new THREE.BoxGeometry(.85, .95, .85).translate(0, 3.8, 0), '#ffe9a8'),
    tint(new THREE.ConeGeometry(.85, .7, 4).translate(0, 4.6, 0), '#6a5a8f')]),
    smooth, scatter.lanterns);
  for (const [k, v] of Object.entries(scatter)) counts[k] = v.length;
  // Path slabs as one instanced mesh with per-slab width/depth scale.
  {
    const m = new THREE.InstancedMesh(slabGeo, smooth, slabs.length), d = new THREE.Object3D();
    slabs.forEach((t, i) => {
      d.position.set(t.x, t.y, t.z); d.rotation.set(0, t.ry, 0);
      d.scale.set(t.w, 1, t.d); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere();
    m.receiveShadow = true; group.add(m); counts.pathSlabs = slabs.length;
  }
  // Ambient magical particles over the new landmarks/pads.
  const motes = glowPoints(
    [...LANDMARKS, ...LANDING_PADS].flatMap(l => [l.x, heightAt(l.x, l.z) + 6, l.z,
      l.x + 4, heightAt(l.x, l.z) + 9, l.z - 3]), '#c9a8ff', 1.6, .75);
  group.add(motes);
  const lanternGlow = glowPoints(scatter.lanterns.map(t => [t.x, t.y + 3.8 * t.s, t.z]).flat(), '#ffd85a', 3.2, .55);
  group.add(lanternGlow);

  // Flush merged bags (one draw call each).
  for (const [name, list] of Object.entries(bags)) {
    if (!list.length) continue;
    const m = new THREE.Mesh(merge(list), name === 'stone' ? stone : smooth);
    m.castShadow = m.receiveShadow = true; group.add(m);
  }
  for (const [color, list] of glowBags) {
    const m = new THREE.Mesh(merge(list), glowMat(color));
    m.castShadow = false; m.receiveShadow = true; group.add(m);
  }
  return {
    group, counts, padTops,
    landmarks: LANDMARKS.map(l => ({ name: l.id, region: l.region, x: l.x, y: heightAt(l.x, l.z), z: l.z })),
    update(t) {
      isletGroups.forEach((isl, i) => { isl.g.position.y = isl.y + Math.sin(t * .45 + i * 2.1) * 1.1; });
      motes.position.y = Math.sin(t * .35) * 1.2;
      lanternGlow.material.opacity = .45 + Math.sin(t * 2.2) * .15;
    },
  };
}
