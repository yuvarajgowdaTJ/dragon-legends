// V8.2 legendary dragons: five unique procedural models + animators.
//
// Contract (other modules import exactly these):
//   LEGENDARIES, ZEPHYRA_ABILITIES, legendaryById(id),
//   createLegendaryModel(def) -> { root, bones },
//   createLegendaryAnimator(model, def) -> { play, current, actions, mixer },
//   dragonXpForLevel(level), applyDragonXp(record, amount).
//
// Models face +Z with feet at y=0. `def.scale` is baked into the model
// (root.scale stays 1), so `def.saddle` is the rider offset from the root
// origin in model units and `def.eggPos`/`def.eggY` are world placement.
// No canvas/DOM: this module imports and builds under plain Node for tests.
import * as THREE from 'three';

const ability = (slot, name, icon, cooldown, damage, radius, effect, extra = {}) =>
  ({ slot, name, icon, cooldown, damage, radius, effect, ...extra });

export const LEGENDARIES = [
  {
    id: 'inferno', name: 'Inferno', element: 'Fire', species: 'Obsidian Magmawyrm',
    region: 'volcanic', eggId: 'inferno-egg', eggPos: [-196, -40],
    scale: 1.32, saddle: [0, 3.72, 0.40],
    colors: { body: '#1d1411', belly: '#5a3420', accent: '#ff6a1f', wing: '#a83c10', glow: '#ffb03d' },
    lore: 'The volcano’s first child. Ram-horned and basalt-plated, Inferno sleeps in the cave below Emberfall and dreams in magma; the cracks in his hide glow brighter when he is about to wake.',
    anim: { flapAmp: 0.62, flapSpeed: 0.82, gait: 0.85, tailAmp: 0.1,
      headTilt: 0.12, blinkRate: 0.65, jawAmp: 0.16, tailWave: 0.72, idleEnergy: 0.45, breathRate: 0.72 }, // slow, deep, smouldering
    abilities: [
      ability('breath', 'Magma Torrent', '🌋', 7, 52, 7, 'burn', { duration: 4, prep: 0.62 }),
      ability('wing', 'Cinder Cyclone', '🔥', 9, 30, 8, 'burn', { duration: 3, prep: 0.44 }),
      ability('roar', 'Eruption Roar', '💥', 15, 18, 12, 'burn', { duration: 3, prep: 0.70 }),
      ability('shield', 'Obsidian Aegis', '🛡️', 18, 10, 5, 'shield', { duration: 5, prep: 0.53, elementEffect: 'burn' }),
    ],
  },
  {
    id: 'frostbane', name: 'Frostbane', element: 'Ice', species: 'Aurora Frostwyrm',
    region: 'frozen', eggId: 'frostbane-egg', eggPos: [48, -200],
    scale: 1.26, saddle: [0, 3.52, 0.38],
    colors: { body: '#e6f3fb', belly: '#f7fdff', accent: '#5fbcec', wing: '#c4e9fa', glow: '#8fe8ff' },
    lore: 'An antlered glacier given wings. Frostbane circles the frozen lake at dawn, shedding ice-shard feathers that ring like bells when they land on the ice.',
    anim: { flapAmp: 0.78, flapSpeed: 0.94, gait: 1.05, tailAmp: 0.14,
      headTilt: 0.22, blinkRate: 0.85, jawAmp: 0.05, tailWave: 1.05, idleEnergy: 0.55, breathRate: 0.88 }, // serene, glacial
    abilities: [
      ability('breath', 'Glacial Breath', '❄️', 7.5, 48, 7, 'freeze', { duration: 3, prep: 0.59 }),
      ability('wing', 'Ice Spikes', '🧊', 10, 28, 9, 'freeze', { duration: 2.5, prep: 0.39 }),
      ability('roar', 'Frozen Tempest', '🏔️', 13, 14, 12, 'freeze', { duration: 2, prep: 0.66 }),
      ability('shield', 'Crystal Barrier', '🔷', 17, 8, 5, 'shield', { duration: 5, prep: 0.51, elementEffect: 'freeze' }),
    ],
  },
  {
    id: 'stormwing', name: 'Stormwing', element: 'Lightning', species: 'Tempest Crestwing',
    region: 'sky', eggId: 'stormwing-egg', eggPos: [80, 30], eggY: 37.5,
    scale: 1.18, saddle: [0, 2.93, 0.35],
    colors: { body: '#16264f', belly: '#9db4e2', accent: '#f5c542', wing: '#274a94', glow: '#ffe873' },
    lore: 'The fastest thing in the Sky Kingdom. Stormwing’s crest crackles before a storm breaks, and her forked tail leaves a brief ribbon of lightning wherever she turns.',
    anim: { flapAmp: 0.95, flapSpeed: 1.45, gait: 1.3, tailAmp: 0.2,
      headTilt: 0.38, blinkRate: 1.55, jawAmp: 0.11, tailWave: 1.45, idleEnergy: 1.35, breathRate: 1.35 }, // restless, crackling
    abilities: [
      ability('breath', 'Thunder Breath', '⚡', 6.5, 46, 8, 'chain', { duration: 1.5, prep: 0.34 }),
      ability('wing', 'Lightning Dash', '🌩️', 8.5, 32, 9, 'dash', { duration: 2, prep: 0.25 }),
      ability('roar', 'Storm Roar', '🔊', 12, 16, 13, 'stun', { duration: 2.5, prep: 0.49 }),
      ability('shield', 'Thunder Shield', '✨', 15.5, 12, 5, 'shield', { duration: 4, prep: 0.38, elementEffect: 'stun' }),
    ],
  },
  {
    id: 'verdant', name: 'Verdant', element: 'Nature', species: 'Eldergrove Verdwyrm',
    region: 'emerald', eggId: 'verdant-egg', eggPos: [58, 96],
    scale: 1.24, saddle: [0, 3.40, 0.38],
    colors: { body: '#1f6b2e', belly: '#6b4a2a', accent: '#7ac74f', wing: '#3f9e3a', glow: '#b8ff7a' },
    lore: 'A walking eldergrove. Flowers open along Verdant’s spine wherever she rests, and the old ruins in the emerald south stay green through every dry season because she naps there.',
    anim: { flapAmp: 0.72, flapSpeed: 0.9, gait: 0.95, tailAmp: 0.16,
      headTilt: 0.28, blinkRate: 0.75, jawAmp: 0.07, tailWave: 0.9, idleEnergy: 0.6, breathRate: 0.8 }, // gentle, unhurried
    abilities: [
      ability('breath', 'Nature Energy Breath', '🌿', 7.2, 42, 7, 'root', { duration: 3, prep: 0.57 }),
      ability('wing', 'Wing Gust', '🍃', 9.5, 26, 9, 'root', { duration: 2.5, prep: 0.36 }),
      ability('roar', 'Forest Wrath', '🌲', 14.5, 10, 12, 'root', { duration: 2, heal: 35, prep: 0.68 }),
      ability('shield', 'Aegis Shield', '🌳', 19, 0, 6, 'heal', { duration: 5, heal: 60, prep: 0.64 }),
    ],
  },
  {
    id: 'eclipse', name: 'Eclipse', element: 'Shadow', species: 'Umbral Crescentwyrm',
    region: 'desert', eggId: 'eclipse-egg', eggPos: [196, 86],
    scale: 1.15, saddle: [0, 2.99, 0.40],
    colors: { body: '#120a1e', belly: '#3d2b63', accent: '#a678ff', wing: '#4a1e7a', glow: '#c89aff' },
    lore: 'The shadow shrine’s silent guardian. Eclipse wears a crescent of pale silver and a coat of stars; travellers swear his egg was only visible during the darkest minute of dusk.',
    anim: { flapAmp: 0.85, flapSpeed: 1.08, gait: 1.15, tailAmp: 0.22,
      headTilt: 0.34, blinkRate: 0.55, jawAmp: 0.09, tailWave: 1.3, idleEnergy: 0.5, breathRate: 0.68 }, // silent, watchful
    abilities: [
      ability('breath', 'Shadow Breath', '🌑', 6.8, 50, 7, 'weaken', { duration: 5, prep: 0.43 }),
      ability('wing', 'Void Surge', '🌒', 11, 24, 10, 'shadowstep', { duration: 1, prep: 0.29 }),
      ability('roar', 'Dark Roar', '🦇', 13.5, 18, 12, 'weaken', { duration: 5, prep: 0.60 }),
      ability('shield', 'Shadow Shield', '🌌', 16.5, 8, 5, 'shield', { duration: 5, prep: 0.47, elementEffect: 'weaken' }),
    ],
  },
];

const BY_ID = new Map(LEGENDARIES.map((d) => [d.id, d]));
export const legendaryById = (id) => BY_ID.get(id) ?? null;

// Zephyra (the starter dragon) in the same 4-slot shape; numbers mirror
// combat/core.js ABILITIES so swapping dragons keeps balance familiar.
export const ZEPHYRA_ABILITIES = [
  ability('breath', 'Ember Breath', '🐲', 6, 28, 6, 'wind', { duration: 1.2, prep: 0.41 }),
  ability('wing', 'Wing Gust', '💨', 8, 14, 6, 'wind', { duration: 1.2, prep: 0.27 }),
  ability('roar', 'Fearsome Roar', '🦁', 14, 0, 10, 'fear', { duration: 2.5, prep: 0.56, elementEffect: 'wind' }),
  ability('shield', 'Aegis Shield', '🌀', 16, 0, 5, 'shield', { duration: 4, prep: 0.46, elementEffect: 'wind' }),
];

// --- Dragon XP ------------------------------------------------------------
// Same curve as combat/core.js xpForLevel: level 1 -> 100, +50 per level.
export function dragonXpForLevel(level) {
  const lv = Math.max(1, Math.floor(Number(level)) || 1);
  return 100 + (lv - 1) * 50;
}

/** Add XP to a {level, xp} record in place; returns levels gained. */
export function applyDragonXp(record, amount) {
  if (!record || typeof record !== 'object') throw new TypeError('applyDragonXp: record must be an object');
  record.level = Math.max(1, Math.floor(Number(record.level)) || 1);
  record.xp = Math.max(0, Number(record.xp) || 0);
  const gain = Math.max(0, Number(amount) || 0);
  record.xp += gain;
  let levelsGained = 0;
  while (record.xp >= dragonXpForLevel(record.level)) {
    record.xp -= dragonXpForLevel(record.level);
    record.level += 1;
    levelsGained += 1;
  }
  return levelsGained;
}

// --- Model profiles -------------------------------------------------------
// V8.2 procedural models, built to the reference sheet per dragon:
//   Verdant   emerald/mossy, big branching brown antlers, leaf-green veined
//             broad wings, bark-brown chest plates, vines/leaves/flowers,
//             glowing green eye, leafy tail tip.
//   Inferno   black volcanic armour, glowing orange magma cracks, orange-red
//             glowing membranes in a dark frame, curved gold/dark horns,
//             heavy muscular body, spiked tail club, red eye.
//   Frostbane white/ice-blue plated, tall crystal antler spikes, translucent
//             pale-blue bat wings, frozen dorsal spikes, long tapering
//             tail, blue eye, elegant.
//   Stormwing dark-blue sleek/aerodynamic, gold-edged swept-back wings
//             (gold trailing membrane), lightning arcs, swept crest horns,
//             streamlined long tail, gold eye with blue pupil.
//   Eclipse   obsidian black-purple, violet glowing membranes, multiple
//             curved horns, elongated serpentine body, purple markings and
//             star speckles, violet eye.
// Proportions + material character live here; the adornment builders below
// finish each silhouette. Detail that would explode the mesh budget (scale
// plate rows, teeth rows, toe knuckles, membrane veins, speckles, cracks)
// is merged into one shared-geometry mesh per bone/material, so the models
// stay bounded (~140-180 meshes) while carrying far more anatomy.
const PROFILES = {
  inferno:   { bulk: 1.38, bodyLen: 0.90, hipY: 1.58, chestY: 1.78, neckLen: 0.78, neckRise: 0.82,
               head: 1.22, snout: 0.78, legLen: 0.88, legThick: 1.45, span1: 1.42, span2: 1.30,
               wingLen: 1.78, chord: 1.38, tailLen: 3.55, tailThick: 1.42, tailLift: 0.18,
               rough: 0.92, metal: 0.08, wingOp: 0.96, glowI: 1.9, eye: '#ff2d16',
               plate: 1.4, plateCol: '#2b1c15', clear: 0.08, sweep: 0.12, wingRise: 0.42 },
  frostbane: { bulk: 0.84, bodyLen: 1.10, hipY: 2.02, chestY: 2.14, neckLen: 1.32, neckRise: 1.48,
               head: 0.90, snout: 1.30, legLen: 1.28, legThick: 0.76, span1: 1.95, span2: 1.85,
               wingLen: 2.55, chord: 1.02, tailLen: 4.8, tailThick: 0.72, tailLift: 0.60,
               rough: 0.34, metal: 0.10, wingOp: 0.62, glowI: 1.15, eye: '#1479ff',
               plate: 0.8, plateCol: '#9fd2ef', clear: 0.55, sweep: 0.05, wingRise: 0.62 },
  stormwing: { bulk: 0.76, bodyLen: 1.02, hipY: 1.84, chestY: 1.94, neckLen: 0.98, neckRise: 1.02,
               head: 0.86, snout: 1.18, legLen: 1.08, legThick: 0.68, span1: 2.35, span2: 2.20,
               wingLen: 3.10, chord: 0.74, tailLen: 4.7, tailThick: 0.58, tailLift: 0.72,
               rough: 0.30, metal: 0.45, wingOp: 0.88, glowI: 1.9, eye: '#ffc81f', pupil: '#1a4dff',
               plate: 0.7, plateCol: '#2c4f9e', clear: 0.6, sweep: 0.38, wingRise: 0.5 },
  verdant:   { bulk: 1.08, bodyLen: 1.04, hipY: 1.80, chestY: 1.94, neckLen: 1.08, neckRise: 1.18,
               head: 1.02, snout: 0.94, legLen: 1.0, legThick: 1.08, span1: 1.78, span2: 1.68,
               wingLen: 2.30, chord: 1.52, tailLen: 4.2, tailThick: 0.98, tailLift: 0.42,
               rough: 0.95, metal: 0.0, wingOp: 0.97, glowI: 0.95, eye: '#2dff62',
               plate: 1.05, plateCol: '#1d5426', clear: 0.05, sweep: -0.08, wingRise: 0.48 },
  eclipse:   { bulk: 0.86, bodyLen: 1.18, hipY: 1.88, chestY: 1.98, neckLen: 1.22, neckRise: 1.08,
               head: 0.94, snout: 1.08, legLen: 1.14, legThick: 0.82, span1: 1.90, span2: 1.75,
               wingLen: 2.42, chord: 1.08, tailLen: 5.6, tailThick: 0.66, tailLift: 0.90,
               rough: 0.40, metal: 0.35, wingOp: 0.82, glowI: 1.6, eye: '#b45cff',
               plate: 0.9, plateCol: '#2e1c52', clear: 0.45, sweep: 0.22, wingRise: 0.55 },
};

// Shared unit geometries (scaled per mesh). Cone runs along +Y with the base
// at the origin and tip at y=1, for easy point-to-point spikes.
const GEO = {
  sphere: new THREE.SphereGeometry(1, 16, 12),
  sphereMid: new THREE.SphereGeometry(1, 12, 9),
  sphereLo: new THREE.SphereGeometry(1, 10, 8),
  plate: new THREE.SphereGeometry(1, 7, 5),
  cone: new THREE.ConeGeometry(1, 1, 10).translate(0, 0.5, 0),
  coneLo: new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cylLo: new THREE.CylinderGeometry(1, 1, 1, 7),
  box: new THREE.BoxGeometry(1, 1, 1),
  octa: new THREE.OctahedronGeometry(1),
  torus: new THREE.TorusGeometry(1, 0.14, 6, 16),
  // Pointed leaf in the XZ plane, length 1 along +Z, width 1.
  leaf: (() => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.quadraticCurveTo(0.5, 0.35, 0, 1);
    sh.quadraticCurveTo(-0.5, 0.35, 0, 0);
    const g = new THREE.ShapeGeometry(sh, 4);
    g.rotateX(Math.PI / 2);
    g.scale(1, 1, -1);
    return g;
  })(),
};
const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
const clampU = (v) => Math.max(0, Math.min(1, v));

// Deterministic per-dragon RNG so speckles/leaves/cracks are stable.
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
function hash2(x, y) {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

// --- Procedural textures (DataTexture, no DOM/canvas) ---------------------
// Overlapping-scale tile: used as colour mottling + bump + roughness on the
// body materials. Generated once, shared; clones carry per-material repeat.
let scaleTexCache = null;
function scaleTexture() {
  if (scaleTexCache) return scaleTexCache;
  const N = 256, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const row = Math.floor(y / 32), off = row % 2 ? 16 : 0;
    const u = ((x + off) % 32) / 32, v = (y % 32) / 32;
    const du = (u - 0.5) * 2, dv = (v - 0.16) * 1.45;
    const d = Math.hypot(du, dv);
    const rim = clampU((d - 0.68) / 0.34);            // dark scale edge
    const dome = clampU(1 - d) ** 1.5;                // lit scale crown
    let val = 205 + 48 * dome - 78 * rim * rim - 26 * v;
    if (v > 0.93) val -= 55 * (v - 0.93) / 0.07;       // row groove
    val += (hash2(x, y) - 0.5) * 22;                   // grain
    const i = (y * N + x) * 4, c = Math.max(0, Math.min(255, val));
    data[i] = data[i + 1] = data[i + 2] = c; data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  scaleTexCache = tex;
  return tex;
}
function texClone(tex, rx, ry, srgb = true) {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
// Wing membrane tile in radial UV space (u = out from the wing root,
// v = leading -> trailing edge): main finger veins, diagonal secondary
// veins, growth bands and per-dragon emissive character (Inferno magma
// veins, Verdant leaf veins, Eclipse star speckles, Stormwing lightning).
const membraneCache = new Map();
function membraneTextures(id) {
  if (membraneCache.has(id)) return membraneCache.get(id);
  const N = 256, map = new Uint8Array(N * N * 4), emis = new Uint8Array(N * N * 4);
  const veinGlow = { inferno: 1.0, frostbane: 0.35, stormwing: 0.8, verdant: 0.3, eclipse: 0.95 }[id] ?? 0.5;
  const baseGlow = { inferno: 0.34, frostbane: 0.1, stormwing: 0.12, verdant: 0.05, eclipse: 0.22 }[id] ?? 0.1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let dv = 9;
    for (const fv of [0.06, 0.29, 0.52, 0.75, 0.96]) dv = Math.min(dv, Math.abs(v - fv));
    const mainVein = Math.exp(-((dv * (26 + u * 30)) ** 2));
    const diag = Math.abs(((v * 7 - u * 2.4) % 1 + 1) % 1 - 0.5);
    const diagVein = Math.exp(-((diag * 34) ** 2)) * (id === 'verdant' ? 0.85 : 0.45);
    const bands = 0.5 + 0.5 * Math.sin(u * 46 + Math.sin(v * 9) * 1.5);
    let speckle = 0;
    if (id === 'eclipse' || id === 'stormwing') {
      const cell = hash2(Math.floor(x / 7), Math.floor(y / 7));
      if (cell > 0.93) speckle = Math.max(0, 1 - Math.hypot(x % 7 - 3, y % 7 - 3) / 2.4);
    }
    const vein = Math.min(1, mainVein + diagVein * 0.7);
    let shade = 0.66 + 0.34 * u - 0.14 * v + vein * 0.38 + bands * 0.05;
    if (id === 'stormwing') shade += Math.max(0, v - 0.72) * 0.55; // toward gold trailing edge
    const i = (y * N + x) * 4;
    const c = Math.max(0, Math.min(255, shade * 255));
    map[i] = map[i + 1] = map[i + 2] = c; map[i + 3] = 255;
    const e = Math.max(0, Math.min(255,
      (baseGlow * (1 - u * 0.55) + vein * veinGlow + speckle * 0.9) * 255));
    emis[i] = emis[i + 1] = emis[i + 2] = e; emis[i + 3] = 255;
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, N, N);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const out = { map: mk(map, true), emissiveMap: mk(emis, false) };
  membraneCache.set(id, out);
  return out;
}

// --- Geometry merging -------------------------------------------------------
// A "part" is a shared unit geometry plus a design-unit transform; merging
// bakes many parts into one BufferGeometry (positions/normals/uvs), so rows
// of scale plates, teeth, veins etc. cost a single mesh per bone/material.
function part(geo, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  return { geo, matrix: new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)) };
}
function segPart(a, b, r, cone = false, r2 = null) {
  const va = new THREE.Vector3(a[0], a[1], a[2]), vb = new THREE.Vector3(b[0], b[1], b[2]);
  const len = va.distanceTo(vb);
  const mid = cone ? va : va.clone().add(vb).multiplyScalar(0.5);
  return { geo: cone ? GEO.cone : GEO.cyl, matrix: new THREE.Matrix4().compose(
    mid,
    new THREE.Quaternion().setFromUnitVectors(UP, vb.sub(va).normalize()),
    new THREE.Vector3(r, len, r2 ?? r)) };
}
function mergeParts(parts) {
  const pos = [], nor = [], uv = [];
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const { geo, matrix } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
    nm.getNormalMatrix(matrix);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      nor.push(v.x, v.y, v.z);
      if (t) uv.push(t.getX(i), t.getY(i)); else uv.push(0, 0);
    }
    if (g !== geo) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

export function createLegendaryModel(defOrId) {
  const def = typeof defOrId === 'string' ? legendaryById(defOrId) : defOrId;
  if (!def) throw new TypeError('createLegendaryModel: unknown legendary');
  const P = PROFILES[def.id] ?? PROFILES.verdant;
  const S = def.scale || 1;
  const rnd = seeded([...def.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const C = def.colors;
  const scaleTex = scaleTexture();
  const membrane = membraneTextures(def.id);
  const phys = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: P.rough, metalness: P.metal,
    clearcoat: P.clear, clearcoatRoughness: 0.38, ...o });
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({
    color, roughness: P.rough, metalness: P.metal, ...o });
  const scaled = (rx, ry) => ({
    map: texClone(scaleTex, rx, ry),
    bumpMap: texClone(scaleTex, rx, ry, false), bumpScale: 0.55 * P.plate,
    roughnessMap: texClone(scaleTex, rx, ry, false) });
  const sheen = (color, amt) => ({ sheen: amt, sheenColor: new THREE.Color(color), sheenRoughness: 0.55 });
  const M = {
    body: phys(C.body, { ...scaled(3, 2), ...sheen(C.accent, def.id === 'verdant' ? 0.25 : 0.45),
      iridescence: (def.id === 'eclipse' || def.id === 'frostbane') ? 0.28 : 0 }),
    belly: phys(C.belly, { ...scaled(4, 3), roughness: Math.min(1, P.rough + 0.12),
      metalness: P.metal * 0.35, clearcoat: P.clear * 0.4 }),
    accent: mat(C.accent, { roughness: P.rough * 0.65, bumpMap: texClone(scaleTex, 3, 2, false), bumpScale: 0.3 }),
    plate: phys(P.plateCol, { ...scaled(4, 3), roughness: Math.min(1, P.rough + 0.08) }),
    wing: phys(C.wing, { map: membrane.map, emissiveMap: membrane.emissiveMap,
      roughness: 0.52, metalness: P.metal * 0.4, side: THREE.DoubleSide,
      transparent: P.wingOp < 1, opacity: P.wingOp, clearcoat: 0.3,
      ...sheen(C.glow, 0.6),
      emissive: C.glow, emissiveIntensity: 0.5 * P.glowI }),
    // Trailing-edge membrane band, coloured per reference sheet.
    wingEdge: def.id === 'stormwing'
      ? mat('#e8b73a', { roughness: 0.32, metalness: 0.85, side: THREE.DoubleSide,
          emissive: '#8a5c08', emissiveIntensity: 0.35 })
      : def.id === 'inferno'
        ? mat('#ff7a26', { roughness: 0.5, side: THREE.DoubleSide, emissive: '#ff5a12', emissiveIntensity: 1.15 })
        : def.id === 'frostbane'
          ? phys('#dff4ff', { roughness: 0.18, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
              emissive: C.glow, emissiveIntensity: 0.3 })
          : def.id === 'verdant'
            ? mat('#2c7a2e', { roughness: 0.9, metalness: 0, side: THREE.DoubleSide })
            : mat('#7a3ae0', { roughness: 0.45, side: THREE.DoubleSide, emissive: '#6a24d8', emissiveIntensity: 0.85 }),
    glow: mat(C.glow, { emissive: C.glow, emissiveIntensity: P.glowI, roughness: 0.3, metalness: 0 }),
    bone: mat('#e8dcc0', { roughness: 0.55, metalness: 0.05 }),
    dark: mat('#17121f', { roughness: 0.5, metalness: 0.25 }),
    gold: mat('#d8a83a', { roughness: 0.28, metalness: 0.9 }),
    silver: mat('#d8dce8', { roughness: 0.22, metalness: 0.88 }),
    eye: phys(P.eye ?? C.glow, { emissive: P.eye ?? C.glow, emissiveIntensity: 1.2,
      roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 }),
    eyeCore: phys(P.eye ?? C.glow, { emissive: P.eye ?? C.glow, emissiveIntensity: 2.1,
      roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }),
    pupil: mat(P.pupil ?? '#0c0a12', { roughness: 0.2, metalness: 0.1 }),
    glint: mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 2.2, roughness: 0.1 }),
    tongue: mat('#a83a5c', { roughness: 0.42 }),
    crystal: phys(C.accent, { roughness: 0.14, metalness: 0.08, transparent: true, opacity: 0.66,
      emissive: C.glow, emissiveIntensity: 0.55 * P.glowI, flatShading: true, clearcoat: 0.8 }),
    wood: mat('#5a4028', { roughness: 1, metalness: 0, bumpMap: texClone(scaleTex, 2, 6, false), bumpScale: 0.7 }),
    leaf: mat(C.accent, { roughness: 0.88, metalness: 0, side: THREE.DoubleSide }),
    leafDark: mat('#256b28', { roughness: 0.92, metalness: 0, side: THREE.DoubleSide }),
    moss: mat('#2a5a2e', { roughness: 1, metalness: 0, bumpMap: texClone(scaleTex, 5, 5, false), bumpScale: 0.8 }),
  };

  const root = new THREE.Group();
  root.name = def.id;
  const bones = {}, pos = {};
  function bone(name, parent, x, y, z) {
    const g = new THREE.Group();
    g.name = name;
    pos[name] = [x, y, z];
    if (parent) {
      const p = pos[parent];
      g.position.set((x - p[0]) * S, (y - p[1]) * S, (z - p[2]) * S);
      bones[parent].add(g);
    } else {
      g.position.set(x * S, y * S, z * S);
      root.add(g);
    }
    bones[name] = g;
    return g;
  }
  // Mesh helpers; all coordinates/radii in unscaled design units.
  function add(parent, geo, material, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, shadow = true) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x * S, y * S, z * S);
    m.scale.set(sx * S, sy * S, sz * S);
    m.rotation.set(rx, ry, rz);
    m.castShadow = shadow;
    parent.add(m);
    return m;
  }
  const ell = (parent, material, x, y, z, rx, ry, rz, erx = 0, ery = 0, erz = 0) =>
    add(parent, GEO.sphere, material, x, y, z, rx, ry, rz, erx, ery, erz);
  function merged(parent, material, parts, shadow = true) {
    if (!parts.length) return null;
    const m = new THREE.Mesh(mergeParts(parts), material);
    m.scale.setScalar(S);
    m.castShadow = shadow;
    parent.add(m);
    return m;
  }
  // Part-list shorthands: E ellipsoid, SG segment, SP spike, BX box.
  const E = (arr, x, y, z, rx, ry, rz, erx = 0, ery = 0, erz = 0, geo = GEO.sphereMid) =>
    arr.push(part(geo, x, y, z, rx, ry, rz, erx, ery, erz));
  const SG = (arr, a, b, r, r2 = null) => arr.push(segPart(a, b, r, false, r2));
  const SP = (arr, a, b, r) => arr.push(segPart(a, b, r, true));
  const BX = (arr, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) =>
    arr.push(part(GEO.box, x, y, z, sx, sy, sz, rx, ry, rz));
  // Tapered segment (cylinder) or spike (cone) from a to b, parent-local.
  function seg(parent, material, a, b, r, cone = false, r2 = null) {
    tmpA.set(a[0], a[1], a[2]); tmpB.set(b[0], b[1], b[2]);
    const len = tmpA.distanceTo(tmpB);
    const m = new THREE.Mesh(cone ? GEO.cone : GEO.cyl, material);
    const mid = cone ? tmpA : tmpA.clone().add(tmpB).multiplyScalar(0.5);
    m.position.copy(mid).multiplyScalar(S);
    m.scale.set(r * S, len * S, (r2 ?? r) * S);
    m.quaternion.setFromUnitVectors(UP, tmpB.sub(tmpA).normalize());
    m.castShadow = true;
    parent.add(m);
    return m;
  }
  const spike = (parent, material, a, b, r) => seg(parent, material, a, b, r, true);
  // Flat membrane panel through outline points (fan triangulation) with
  // radial UVs so the membrane texture veins radiate from the bone origin.
  function panel(parent, material, pts) {
    const verts = [], uvs = [];
    const uvOf = (p) => [clampU(Math.hypot(p[0], p[2]) / 3.1),
      clampU(Math.atan2(-p[2], Math.abs(p[0]) + 0.001) / (Math.PI / 2))];
    for (let i = 1; i < pts.length - 1; i++)
      for (const p of [pts[0], pts[i], pts[i + 1]]) {
        verts.push(p[0] * S, p[1] * S, p[2] * S);
        uvs.push(...uvOf(p));
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.castShadow = true;
    parent.add(m);
    return m;
  }
  // Coloured trailing-edge band: strip between outer and inner point rows.
  function strip(parent, material, outer, inner) {
    const verts = [], uvs = [];
    const push = (p, u, v) => { verts.push(p[0] * S, p[1] * S, p[2] * S); uvs.push(u, v); };
    for (let i = 0; i < outer.length - 1; i++) {
      const u0 = i / (outer.length - 1), u1 = (i + 1) / (outer.length - 1);
      push(outer[i], u0, 1); push(outer[i + 1], u1, 1); push(inner[i], u0, 0.72);
      push(outer[i + 1], u1, 1); push(inner[i + 1], u1, 0.72); push(inner[i], u0, 0.72);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.castShadow = true;
    parent.add(m);
    return m;
  }
  const leaf = (parent, material, x, y, z, w, l, rx = 0, ry = 0, rz = 0) =>
    add(parent, GEO.leaf, material, x, y, z, w, 1, l, rx, ry, rz, false);

  // Adornment buckets: parts grouped by bone+material, flushed as one mesh
  // each, so cracks/speckles/veins/flowers stay cheap.
  const buckets = new Map();
  const BP = (boneName, matName, partObj, shadow = true) => {
    const key = boneName + '|' + matName;
    if (!buckets.has(key)) buckets.set(key, { boneName, matName, parts: [], shadow });
    buckets.get(key).parts.push(partObj);
  };
  const BE = (boneName, matName, x, y, z, rx, ry, rz, erx = 0, ery = 0, erz = 0, shadow = true, geo = GEO.sphereMid) =>
    BP(boneName, matName, part(geo, x, y, z, rx, ry, rz, erx, ery, erz), shadow);
  const BSG = (boneName, matName, a, b, r, shadow = true) => BP(boneName, matName, segPart(a, b, r), shadow);
  const BSP = (boneName, matName, a, b, r, shadow = true) => BP(boneName, matName, segPart(a, b, r, true), shadow);
  const arcParts = (boneName, matName, pts, r, shadow = false) => {
    for (let i = 0; i < pts.length - 1; i++) BSG(boneName, matName, pts[i], pts[i + 1], r, shadow);
  };
  const flushBuckets = () => {
    for (const { boneName, matName, parts, shadow } of buckets.values())
      merged(bones[boneName], M[matName], parts, shadow);
    buckets.clear();
  };

  // --- Skeleton -----------------------------------------------------------
  const bl = P.bodyLen, bulk = P.bulk;
  const hipsZ = -0.7 * bl, spineZ = 0.1 * bl, chestZ = 0.85 * bl;
  const spineY = (P.hipY + P.chestY) / 2 + 0.05;
  bone('hips', null, 0, P.hipY, hipsZ);
  bone('spine', 'hips', 0, spineY, spineZ);
  bone('chest', 'spine', 0, P.chestY, chestZ);
  const neck1 = [0, P.chestY + P.neckRise * 0.45, chestZ + P.neckLen * 0.55];
  const neck2 = [0, P.chestY + P.neckRise * 0.85, chestZ + P.neckLen * 0.92];
  const headP = [0, P.chestY + P.neckRise, chestZ + P.neckLen * 1.12];
  bone('neck1', 'chest', ...neck1);
  bone('neck2', 'neck1', ...neck2);
  bone('look', 'neck2', 0, headP[1] - 0.05, headP[2] - 0.08);
  bone('head', 'look', ...headP);
  bone('jaw', 'head', 0, headP[1] - 0.2 * P.head, headP[2] + 0.12 * P.head);
  // Tail: six segments arcing back, dipping then lifting by tailLift.
  let prev = 'hips';
  for (let i = 0; i < 6; i++) {
    const u = (i + 1) / 6;
    const y = P.hipY - 0.55 * Math.sin(u * Math.PI * 0.8) + P.tailLift * u * u;
    bone('tail' + i, prev, 0, Math.max(0.42, y), hipsZ - P.tailLen * u);
    prev = 'tail' + i;
  }
  const legTopY = (front) => (front ? P.chestY - 0.15 : P.hipY - 0.05);
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    const fx = 0.6 * bulk * s, fz = chestZ + 0.12;
    bone('fu' + n, 'chest', fx, legTopY(true), fz);
    bone('fl' + n, 'fu' + n, fx + 0.16 * s, legTopY(true) - 0.85 * P.legLen, fz - 0.18);
    bone('ff' + n, 'fl' + n, fx + 0.18 * s, 0.24, fz + 0.05);
    const hx = 0.62 * bulk * s, hz = hipsZ - 0.05;
    bone('hu' + n, 'hips', hx, legTopY(false), hz);
    bone('hl' + n, 'hu' + n, hx + 0.24 * s, legTopY(false) - 0.8 * P.legLen, hz + 0.42);
    bone('hf' + n, 'hl' + n, hx + 0.2 * s, 0.24, hz - 0.02);
    const wa = [0.52 * bulk * s, P.chestY + 0.52 * bulk, chestZ - 0.1];
    const wb = [wa[0] + P.span1 * s, wa[1] + P.wingRise, wa[2] - 0.35];
    const wc = [wb[0] + P.span2 * s, wb[1] - 0.08, wb[2] - 0.12];
    bone('wa' + n, 'chest', ...wa);
    bone('wb' + n, 'wa' + n, ...wb);
    bone('wc' + n, 'wb' + n, ...wc);
    for (let i = 0; i < 4; i++) bone('f' + i + n, 'wc' + n, ...wc);
    const eye = [0.40 * P.head * s, headP[1] + 0.20 * P.head, headP[2] + 0.38 * P.head];
    bone('lid' + n, 'head', ...eye);
    bone('eye' + n, 'head', ...eye);
  }
  const rel = (name, p) => [p[0] - pos[name][0], p[1] - pos[name][1], p[2] - pos[name][2]];

  // Rows of individual scale plates over an ellipsoid-ish torso section:
  // overlapping flattened plates following the back and flanks, staggered
  // per row, larger along the dorsal ridge and the flank line.
  function plateRows(parts, cy, cz, rx, ry, len, rows, ps, thetaScale = 1) {
    const thetas = [-1.32, -0.95, -0.58, -0.24, 0, 0.24, 0.58, 0.95, 1.32].map((t) => t * thetaScale);
    for (let i = 0; i < rows; i++) {
      const u = rows === 1 ? 0.5 : i / (rows - 1);
      const z = cz + len * (0.5 - u);
      const taper = 1 - 0.22 * Math.abs(u - 0.42) * 1.6;
      thetas.forEach((th0, j) => {
        const th = th0 + (i % 2 ? 0.09 : -0.09) * (j % 2 ? 1 : -1) * 0.6;
        const dorsal = Math.abs(th0) < 0.1, flank = Math.abs(th0) > 1.2;
        const w = (dorsal ? 0.17 : flank ? 0.16 : 0.13) * ps;
        E(parts, rx * Math.sin(th) * taper, cy + ry * Math.cos(th) * taper, z,
          w, 0.042 * ps, (dorsal ? 0.24 : 0.19) * ps,
          dorsal ? -0.55 : -0.36, 0, -th, GEO.plate);
      });
    }
  }
  // Ring of plates around a neck/tail section (axis ~Z, tilted by tiltX).
  function plateRing(parts, cx, cy, cz, r, count, ps, tiltX = 0) {
    for (let i = 0; i < count; i++) {
      const th = (i / count) * Math.PI * 2;
      if (Math.cos(th) < -0.55) continue; // leave the throat/belly bare
      E(parts, cx + r * Math.sin(th), cy + r * Math.cos(th), cz,
        0.11 * ps, 0.04 * ps, 0.16 * ps, tiltX - 0.3, 0, -th, GEO.plate);
    }
  }

  // --- Torso: muscular masses + belly plates + scale-plate rows -----------
  {
    // Chest: ribcage, withers, pectorals, trapezius sweeping into the neck,
    // shoulder blends, and the neck base blending out of the chest.
    const chestBody = [];
    E(chestBody, 0, 0, 0, 0.76 * bulk, 0.84 * bulk, 0.8 * bl, 0, 0, 0, GEO.sphere);
    E(chestBody, 0, 0.3 * bulk, -0.38 * bl, 0.58 * bulk, 0.52 * bulk, 0.55 * bl); // withers
    E(chestBody, 0, -0.18 * bulk, 0.42 * bl, 0.62 * bulk, 0.62 * bulk, 0.5 * bl); // deep chest
    for (const s of [1, -1]) {
      E(chestBody, 0.42 * bulk * s, -0.42 * bulk, 0.38 * bl, 0.34 * bulk, 0.42 * bulk, 0.42 * bl, 0.2, 0, -0.25 * s); // pec
      E(chestBody, 0.34 * bulk * s, 0.52 * bulk, 0.18 * bl, 0.3 * bulk, 0.3 * bulk, 0.62 * bl, -0.5, 0, -0.3 * s); // trapezius
      E(chestBody, 0.62 * bulk * s, 0.05, 0.12, 0.34 * bulk, 0.52 * bulk, 0.5 * bl); // shoulder blend
      E(chestBody, 0.5 * bulk * s, 0.48 * bulk, -0.12, 0.3 * bulk, 0.34 * bulk, 0.44 * bl); // wing root blend
    }
    SG(chestBody, [0, 0.18, 0.32 * bl], rel('chest', neck1), 0.47 * bulk);
    E(chestBody, 0, 0.42 * bulk, 0.42 * bl, 0.44 * bulk, 0.42 * bulk, 0.44 * bulk); // neck/chest blend
    merged(bones.chest, M.body, chestBody);
    // Spine: barrel, loin muscles, back ridge.
    const spineBody = [];
    E(spineBody, 0, -0.05, 0, 0.66 * bulk, 0.68 * bulk, 0.74 * bl, 0, 0, 0, GEO.sphere);
    for (const s of [1, -1])
      E(spineBody, 0.4 * bulk * s, 0.3 * bulk, -0.05, 0.3 * bulk, 0.36 * bulk, 0.66 * bl, 0, 0, -0.2 * s);
    E(spineBody, 0, 0.52 * bulk, 0, 0.34 * bulk, 0.3 * bulk, 0.7 * bl);
    merged(bones.spine, M.body, spineBody);
    // Hips: pelvis, glutes, thigh blends, tail base.
    const hipsBody = [];
    E(hipsBody, 0, 0, 0.05, 0.68 * bulk, 0.66 * bulk, 0.78 * bl, 0, 0, 0, GEO.sphere);
    for (const s of [1, -1]) {
      E(hipsBody, 0.42 * bulk * s, 0.12 * bulk, -0.42 * bl, 0.36 * bulk, 0.46 * bulk, 0.46 * bl, 0.25, 0, -0.2 * s); // glute
      E(hipsBody, 0.6 * bulk * s, -0.1, -0.02, 0.32 * bulk, 0.5 * bulk, 0.52 * bl); // thigh blend
    }
    SG(hipsBody, [0, 0.05, -0.4 * bl], rel('hips', pos.tail0), 0.42 * bulk * P.tailThick ** 0.5);
    merged(bones.hips, M.body, hipsBody);
    // Segmented belly/chest plates (bark-brown on Verdant, basalt-toned
    // chest on Inferno via belly colour), three columns with a keel ridge.
    for (const [b, count, r, keel] of [['chest', 4, 0.62, 1], ['spine', 4, 0.56, 0.5], ['hips', 3, 0.5, 0.3]]) {
      const plates = [];
      for (let i = 0; i < count; i++) {
        const z = (i - (count - 1) / 2) * 0.3 * bl;
        for (const s of [-1, 0, 1])
          E(plates, s * r * 0.52 * bulk, (-0.66 + Math.abs(s) * 0.16) * bulk, z,
            r * 0.42 * bulk, 0.2 * bulk, 0.17 * bl, 0.12, 0, -s * 0.42);
        if (keel) E(plates, 0, -0.78 * bulk, z, 0.13 * bulk, 0.2 * bulk * keel + 0.06, 0.16 * bl, 0.3);
        if (def.id === 'verdant') // bark ridges across the chest plates
          for (let k = -2; k <= 2; k++)
            BX(plates, k * 0.17 * bulk, -0.8 * bulk, z, 0.035, 0.16 * bulk, 0.15 * bl, 0.15, 0, k * 0.18);
      }
      merged(bones[b], M.belly, plates);
    }
    // Individual scale plates over back and flanks.
    const ps = P.plate * (0.75 + bulk * 0.35);
    const chestPlates = []; plateRows(chestPlates, 0.02, -0.05, 0.78 * bulk, 0.86 * bulk, 1.25 * bl, 6, ps);
    merged(bones.chest, M.plate, chestPlates);
    const spinePlates = []; plateRows(spinePlates, -0.03, 0, 0.68 * bulk, 0.7 * bulk, 1.3 * bl, 6, ps);
    merged(bones.spine, M.plate, spinePlates);
    const hipsPlates = []; plateRows(hipsPlates, 0.02, 0, 0.7 * bulk, 0.68 * bulk, 1.2 * bl, 5, ps);
    merged(bones.hips, M.plate, hipsPlates);
  }

  // --- Neck: tapered muscle, trapezius crest, throat plates, plate rings --
  for (const [b, next, r0, r1] of [['neck1', neck2, 0.44, 0.36], ['neck2', headP, 0.34, 0.27]]) {
    const bodyParts = [], bellyParts = [], plateParts = [];
    const to = rel(b, next);
    E(bodyParts, 0, 0, 0, r0 * bulk, (r0 + 0.05) * bulk, r0 * bulk, 0, 0, 0, GEO.sphere);
    SG(bodyParts, [0, 0, 0], to, r0 * 0.88 * bulk, r1 * bulk);
    E(bodyParts, to[0] * 0.55, to[1] * 0.55 + 0.1 * bulk, to[2] * 0.55,
      r0 * 0.72 * bulk, r0 * 0.8 * bulk, r0 * 0.95 * bulk, -0.6); // crest muscle
    for (const s of [1, -1])
      E(bodyParts, 0.3 * bulk * s, -0.05, -0.08, 0.22 * bulk, 0.34 * bulk, 0.4 * bulk, -0.4, 0, -0.35 * s); // side blend
    merged(bones[b], M.body, bodyParts);
    for (let i = 0; i < 3; i++) {
      const u = i / 2;
      E(bellyParts, 0, to[1] * u * 0.8 - (r0 - 0.06) * bulk, to[2] * u * 0.8 + 0.14,
        (r0 - 0.1) * bulk, 0.16 * bulk, 0.2, -0.5);
    }
    merged(bones[b], M.belly, bellyParts);
    for (let i = 0; i < 3; i++) {
      const u = 0.15 + i * 0.35;
      plateRing(plateParts, to[0] * u, to[1] * u, to[2] * u,
        (r0 + (r1 - r0) * u) * bulk * 1.02, 9, P.plate * 0.85, -0.55);
    }
    merged(bones[b], M.plate, plateParts);
  }

  // --- Head: skull, brow ridges, cheekbones, nostrils, teeth rows --------
  const h = P.head, sn = P.snout;
  {
    const skull = [], accentParts = [], darkParts = [], teeth = [], plateParts = [];
    E(skull, 0, 0.06 * h, 0.05 * h, 0.42 * h, 0.4 * h, 0.5 * h, 0, 0, 0, GEO.sphere); // cranium
    E(skull, 0, 0.2 * h, 0.3 * h, 0.34 * h, 0.26 * h, 0.4 * h, -0.25);               // forehead
    E(skull, 0, 0.02 * h, 0.55 * h * sn, 0.3 * h, 0.26 * h, 0.55 * h * sn);          // snout
    E(skull, 0, 0.14 * h, 0.62 * h * sn, 0.17 * h, 0.15 * h, 0.55 * h * sn, -0.12);  // nasal bridge
    E(skull, 0, -0.03 * h, 1.04 * h * sn, 0.2 * h, 0.17 * h, 0.22 * h);              // nose
    for (const s of [1, -1]) {
      E(skull, 0.32 * h * s, 0.35 * h, 0.36 * h, 0.14 * h, 0.07 * h, 0.34 * h, 0.38, 0.15 * s, -0.25 * s); // brow ridge
      E(skull, 0.34 * h * s, -0.14 * h, 0.26 * h, 0.14 * h, 0.15 * h, 0.3 * h, 0, 0, -0.2 * s);    // cheekbone
      E(skull, 0.3 * h * s, -0.2 * h, -0.08 * h, 0.17 * h, 0.22 * h, 0.26 * h);                    // jaw muscle
      E(skull, 0.24 * h * s, 0.34 * h, -0.12 * h, 0.16 * h, 0.18 * h, 0.3 * h, -0.3, 0, -0.25 * s); // temple
      // Accent eye ring + brow/cheek markings.
      E(accentParts, 0.3 * h * s, 0.4 * h, 0.32 * h, 0.04 * h, 0.025 * h, 0.27 * h, 0.12, 0.25 * s, -0.3 * s);
      E(accentParts, 0.4 * h * s, -0.14 * h, 0.42 * h * sn, 0.04 * h, 0.07 * h, 0.34 * h * sn, 0.1, 0, -0.15 * s);
      // Nostril + mouth line.
      E(darkParts, 0.11 * h * s, 0.07 * h, 1.17 * h * sn, 0.034 * h, 0.03 * h, 0.04 * h, 0, 0, 0, GEO.sphereLo);
      E(darkParts, 0.13 * h * s, 0.13 * h, 1.1 * h * sn, 0.07 * h, 0.04 * h, 0.1 * h, -0.4, 0, -0.3 * s, GEO.sphereLo);
      E(darkParts, 0.24 * h * s, -0.17 * h, 0.62 * h * sn, 0.025 * h, 0.03 * h, 0.5 * h * sn, 0.06);
      // Teeth row: big front fang, then a graded row back along the jaw.
      SP(teeth, [0.17 * h * s, -0.16 * h, 0.98 * h * sn], [0.19 * h * s, -0.46 * h, 1.0 * h * sn], 0.05 * h);
      for (let i = 0; i < 5; i++) {
        const z = (0.8 - i * 0.17) * h * sn, len = (0.2 - i * 0.022) * h;
        SP(teeth, [0.21 * h * s, -0.16 * h, z], [0.21 * h * s, -0.16 * h - len, z - 0.02 * h], 0.03 * h);
      }
      for (let i = 0; i < 3; i++) // small front teeth between the fangs
        SP(teeth, [(i - 1) * 0.07 * h, -0.15 * h, 1.08 * h * sn],
          [(i - 1) * 0.07 * h, -0.3 * h, 1.09 * h * sn], 0.024 * h);
    }
    // Skull scale plates.
    plateRows(plateParts, 0.1 * h, -0.05 * h, 0.4 * h, 0.38 * h, 0.7 * h, 4, P.plate * 0.62, 0.72);
    merged(bones.head, M.body, skull);
    merged(bones.head, M.accent, accentParts);
    merged(bones.head, M.dark, darkParts, false);
    merged(bones.head, M.bone, teeth);
    merged(bones.head, M.plate, plateParts);
    // Jawline shade, jaw with chin + muscles, tongue, lower teeth row.
    ell(bones.head, M.belly, 0, -0.17 * h, 0.5 * h * sn, 0.26 * h, 0.15 * h, 0.5 * h * sn);
    const jawParts = [], lowerTeeth = [];
    E(jawParts, 0, -0.05 * h, 0.42 * h * sn, 0.24 * h, 0.13 * h, 0.52 * h * sn, 0, 0, 0, GEO.sphere);
    E(jawParts, 0, -0.1 * h, 0.92 * h * sn, 0.15 * h, 0.1 * h, 0.18 * h); // chin
    for (const s of [1, -1]) {
      E(jawParts, 0.2 * h * s, -0.02 * h, 0.02 * h, 0.13 * h, 0.17 * h, 0.24 * h); // jaw muscle
      SP(lowerTeeth, [0.15 * h * s, 0.0, 0.9 * h * sn], [0.16 * h * s, 0.24 * h, 0.92 * h * sn], 0.04 * h);
      for (let i = 0; i < 4; i++) {
        const z = (0.68 - i * 0.18) * h * sn;
        SP(lowerTeeth, [0.17 * h * s, 0.0, z], [0.17 * h * s, (0.15 - i * 0.018) * h, z], 0.026 * h);
      }
    }
    merged(bones.jaw, M.body, jawParts);
    ell(bones.jaw, M.tongue, 0, 0.03 * h, 0.5 * h * sn, 0.13 * h, 0.045 * h, 0.42 * h * sn);
    merged(bones.jaw, M.bone, lowerTeeth);
    // Eyes (V8.2 fix): dark socket almond + large glowing almond iris
    // protruding clear of the skull (the old iris was mostly buried, only
    // the pupil bead showed), slit pupil, bright glint, lid for blinking.
    for (const s of [1, -1]) {
      const en = s > 0 ? 'L' : 'R', tilt = 0.35; // almond slants down toward the snout
      add(bones['eye' + en], GEO.sphere, M.dark, 0, 0, 0, 0.065 * h, 0.085 * h, 0.135 * h, tilt, 0, 0, false);
      add(bones['eye' + en], GEO.sphere, M.eye, 0.035 * h * s, 0, 0.01 * h, 0.07 * h, 0.056 * h, 0.105 * h, tilt, 0, 0, false);
      add(bones['eye' + en], GEO.sphereLo, M.eyeCore, 0.07 * h * s, 0, 0.015 * h, 0.038 * h, 0.031 * h, 0.058 * h, tilt, 0, 0, false);
      add(bones['eye' + en], GEO.sphereLo, M.pupil, 0.095 * h * s, 0, 0.015 * h, 0.028 * h, 0.043 * h, 0.014 * h, tilt, 0, 0, false);
      add(bones['eye' + en], GEO.sphereLo, M.glint, 0.11 * h * s, 0.028 * h, 0.04 * h, 0.012 * h, 0.012 * h, 0.012 * h, 0, 0, 0, false);
      ell(bones['lid' + en], M.body, 0.02 * h * s, 0.09 * h, 0, 0.09 * h, 0.036 * h, 0.12 * h, tilt);
    }
  }

  // --- Legs: thigh/shoulder + forearm/calf muscle, knuckled toes, claws ---
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    for (const [u, l, f, thick, hind] of [['fu', 'fl', 'ff', 0.3, 0], ['hu', 'hl', 'hf', 0.4, 1]]) {
      const r = thick * P.legThick;
      const upper = [], upperPlates = [], lower = [], foot = [], claws = [];
      const toLower = rel(u + n, pos[l + n]), toFoot = rel(l + n, pos[f + n]);
      // Upper leg: main segment wrapped in muscle masses.
      SG(upper, [0, 0.14, 0], toLower, r * 0.92, r * 0.62);
      E(upper, 0, 0.16, hind ? -0.05 : 0.02, r * 1.3, r * 1.65, r * (hind ? 1.75 : 1.4),
        hind ? 0.35 : 0.1, 0, -0.08 * s, GEO.sphere); // thigh / shoulder
      E(upper, s * r * 0.55, -0.18, hind ? 0.22 : 0.16, r * 0.85, r * 1.25, r * 1.05, 0.25, 0, -0.15 * s); // front muscle
      E(upper, -s * r * 0.2, -0.05, hind ? -0.34 : -0.24, r * 0.8, r * 1.3, r * 0.95, -0.2);               // rear muscle
      E(upper, s * r * 0.85, 0.32, 0, r * 0.62, r * 0.9, r * 1.1);                                          // outer bulge
      merged(bones[u + n], M.body, upper);
      // Scale plates down the outer upper leg.
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++)
        E(upperPlates, s * r * (1.18 - Math.abs(j - 1) * 0.22), 0.42 - i * 0.3 * P.legLen,
          (j - 1) * r * 0.95, 0.1 * P.plate, 0.13 * P.plate, 0.13 * P.plate,
          -0.3, 0, -s * (0.5 + Math.abs(j - 1) * 0.35), GEO.plate);
      merged(bones[u + n], M.plate, upperPlates);
      // Lower leg: forearm/calf muscle, joint, tendon.
      SG(lower, [0, 0.05, 0], toFoot, r * 0.6, r * 0.42);
      E(lower, 0, 0, 0, r * 0.74, r * 0.74, r * 0.74);                                    // knee/elbow
      E(lower, s * r * 0.18, -0.22 * P.legLen, hind ? -0.14 : 0.12, r * 0.62, r * 1.05, r * 0.72, hind ? -0.3 : 0.25); // calf/forearm
      SG(lower, [0, -0.1, -r * 0.55], [toFoot[0], toFoot[1] + 0.12, toFoot[2] - 0.16], r * 0.26); // tendon
      E(lower, toFoot[0], toFoot[1] + 0.06, toFoot[2], r * 0.52, r * 0.52, r * 0.52);      // ankle/wrist
      merged(bones[l + n], M.body, lower);
      // Foot: sole at y=0 (bone sits at y=0.24), heel, knuckled toes.
      E(foot, 0, -0.1, 0.14, 0.19 * P.legThick, 0.12, 0.3, 0, 0, 0, GEO.sphere);
      E(foot, 0, -0.06, -0.14, 0.15 * P.legThick, 0.13, 0.16); // heel
      const toes = (def.id === 'verdant' || def.id === 'frostbane') ? 4 : 3;
      for (let i = 0; i < toes; i++) {
        const dx = (i - (toes - 1) / 2) * 0.15 * P.legThick;
        E(foot, dx, -0.11, 0.36, 0.082 * P.legThick, 0.068, 0.14, 0, dx * 0.8);          // toe base
        E(foot, dx * 1.3, -0.075, 0.5, 0.068 * P.legThick, 0.075, 0.09);                  // knuckle
        E(foot, dx * 1.5, -0.12, 0.6, 0.052 * P.legThick, 0.05, 0.09, 0.25);              // toe tip
        const clawMat = def.id === 'eclipse' ? 'silver' : def.id === 'stormwing' ? 'gold' : 'dark';
        const mid = [dx * 1.62, -0.13, 0.74], tip = [dx * 1.78, -0.2, 0.86];
        BP(f + n, clawMat, segPart([dx * 1.5, -0.1, 0.62], mid, 0.048 * P.legThick, true));
        BP(f + n, clawMat, segPart(mid, tip, 0.03 * P.legThick, true));
      }
      merged(bones[f + n], M.body, foot);
    }
  }

  // --- Tail: articulated segments, scale rings, dorsal fin ----------------
  const tailSegLen = P.tailLen / 6;
  for (let i = 0; i < 6; i++) {
    const r = (0.44 - i * 0.055) * P.tailThick * (0.72 + 0.28 * bulk);
    const next = i < 5 ? pos['tail' + (i + 1)] : [0, pos.tail5[1] + 0.06, pos.tail5[2] - tailSegLen];
    const to = rel('tail' + i, next);
    const bodyParts = [], plateParts = [], bellyParts = [];
    SG(bodyParts, [0, 0, 0.08], to, r * 0.95, r * 0.8);
    E(bodyParts, 0, 0, 0, r, r * 0.92, r * 1.18, 0, 0, 0, GEO.sphere);
    E(bodyParts, 0, r * 0.55, -tailSegLen * 0.4, r * 0.62, r * 0.5, tailSegLen * 0.42); // dorsal muscle
    merged(bones['tail' + i], M.body, bodyParts);
    if (i < 5) {
      for (const u of [0.3, 0.72])
        E(bellyParts, 0, -r * 0.74, -tailSegLen * u, r * 0.66, r * 0.34, tailSegLen * 0.2, 0.1);
      merged(bones['tail' + i], M.belly, bellyParts);
    }
    // Scale rings + dorsal/side plates per segment.
    for (const u of [0.32, 0.74]) {
      const rr = r * (1.0 - u * 0.14);
      plateParts.push(part(GEO.torus, 0, to[1] * u, -tailSegLen * u, rr, rr * 0.94, rr, 0, 0, 0));
    }
    plateRing(plateParts, 0, to[1] * 0.5, -tailSegLen * 0.52, r * 0.98, 9, P.plate * (0.95 - i * 0.09));
    E(plateParts, 0, r * 0.98, -tailSegLen * 0.5, 0.1 * P.plate, 0.16 * P.plate, 0.2 * P.plate, -0.5, 0, 0, GEO.plate);
    merged(bones['tail' + i], M.plate, plateParts);
    // Dorsal fin membrane between the plates (leaf on Verdant).
    if (i >= 1 && i <= 4) {
      const finH = (def.id === 'stormwing' || def.id === 'eclipse' ? 0.42
        : def.id === 'inferno' ? 0.2 : 0.32) * (1 - i * 0.12);
      if (def.id === 'verdant')
        leaf(bones['tail' + i], M.leaf, 0, r * 0.75, -tailSegLen * 0.15, 0.42, tailSegLen * 0.95, -0.5, Math.PI, 0);
      else
        panel(bones['tail' + i], def.id === 'inferno' ? M.dark : M.wing,
          [[0, r * 0.72, 0.06], [0, r * 0.72 + finH, -tailSegLen * 0.5], [0, r * 0.5, -tailSegLen * 0.98]]);
    }
  }

  // --- Wings: thick leading-edge arm, finger ribs, veined membrane --------
  const fingerBase = [[1, -0.1], [0.86, -0.52], [0.5, -0.92], [0.02, -1.12]];
  const fingerDir = fingerBase.map(([dx, dz], i) =>
    [dx * (1 - P.sweep * 0.22), dz - P.sweep * (0.35 + i * 0.2)]);
  const fingerLen = [1.0, 0.94, 0.82, 0.68];
  const fingerTips = fingerDir.map(([dx, dz], i) => {
    const L = P.wingLen * fingerLen[i], m = Math.hypot(dx, dz);
    return [dx / m * L, -0.06 * i, dz / m * L]; // x unsigned; side applied later
  });
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    const wa = bones['wa' + n], wb = bones['wb' + n], wc = bones['wc' + n];
    const wbRel = rel('wa' + n, pos['wb' + n]), wcRel = rel('wb' + n, pos['wc' + n]);
    // Upper arm: shoulder mass, tapering arm, leading-edge ridge.
    const armA = [], armB = [];
    E(armA, 0, 0, 0, 0.32 * bulk, 0.34 * bulk, 0.36 * bulk, 0, 0, 0, GEO.sphere);
    SG(armA, [0, 0, 0], [wbRel[0] * 0.55, wbRel[1] * 0.55, wbRel[2] * 0.55], 0.2 * bulk, 0.16 * bulk);
    SG(armA, [wbRel[0] * 0.5, wbRel[1] * 0.5, wbRel[2] * 0.5], wbRel, 0.16 * bulk, 0.13 * bulk);
    E(armA, wbRel[0] * 0.3, wbRel[1] * 0.3 + 0.08, wbRel[2] * 0.3, 0.42 * bulk, 0.2 * bulk, 0.26 * bulk, 0, 0, s * 0.35); // arm muscle
    SG(armA, [0, 0.14 * bulk, 0.1], [wbRel[0], wbRel[1] + 0.1 * bulk, wbRel[2] + 0.06], 0.075 * bulk); // leading edge
    merged(wa, M.body, armA);
    // Forearm to the wrist, elbow claw folded into the arm mass.
    E(armB, 0, 0, 0, 0.18 * bulk, 0.18 * bulk, 0.2 * bulk, 0, 0, 0, GEO.sphere);
    SG(armB, [0, 0, 0], [wcRel[0] * 0.55, wcRel[1] * 0.55, wcRel[2] * 0.55], 0.14 * bulk, 0.11 * bulk);
    SG(armB, [wcRel[0] * 0.5, wcRel[1] * 0.5, wcRel[2] * 0.5], wcRel, 0.11 * bulk, 0.09 * bulk);
    E(armB, wcRel[0] * 0.32, wcRel[1] * 0.32 + 0.05, wcRel[2] * 0.32, 0.36 * bulk, 0.15 * bulk, 0.2 * bulk, 0, 0, s * 0.2);
    SG(armB, [0, 0.1 * bulk, 0.08], [wcRel[0], wcRel[1] + 0.08 * bulk, wcRel[2] + 0.05], 0.06 * bulk);
    SP(armB, [0, 0.05, -0.08], [-0.1 * s, 0.3, -0.42], 0.055 * bulk); // elbow spur
    merged(wb, M.body, armB);
    ell(wc, M.body, 0, 0, 0, 0.14 * bulk, 0.14 * bulk, 0.16 * bulk);
    // Inner membrane panels with scalloped trailing edges.
    const chord = P.chord;
    const scallop = def.id === 'inferno' ? 0.34 : def.id === 'eclipse' ? 0.28 : 0.15;
    panel(wa, M.wing, [[0, -0.1, 0.12], wbRel,
      [wbRel[0] * 0.94, wbRel[1] - 0.22, wbRel[2] - chord * 0.92],
      [wbRel[0] * 0.5, wbRel[1] - 0.5, wbRel[2] - chord * (1.02 - scallop * 0.4)],
      [0.3 * s, -0.62, -chord * 1.12], [-0.12 * s, -0.38, -0.52]]);
    panel(wb, M.wing, [[0, 0, 0.04], wcRel,
      [wcRel[0] * 0.96, wcRel[1] - 0.16, wcRel[2] - chord * 0.88],
      [wcRel[0] * 0.45, wcRel[1] - 0.34, wcRel[2] - chord * (0.98 - scallop * 0.4)],
      [0.08 * s, -0.24, -chord * 0.94]]);
    // Fingers: ribbed bone, membrane wedge, coloured trailing band.
    const tips = fingerTips.map(([x, y, z]) => [x * s, y, z]);
    for (let i = 0; i < 4; i++) {
      const f = bones['f' + i + n];
      const tip = tips[i];
      const nextTip = i < 3 ? tips[i + 1]
        : [tip[0] - 0.55 * s, tip[1] - 0.1, tip[2] - chord * 0.5];
      const trailTip = [tip[0] + (nextTip[0] - tip[0]) * 0.42, tip[1] - 0.07,
        tip[2] - chord * (def.id === 'eclipse' ? 0.32 : 0.46)];
      const trailBase = [0.05 * s, -0.14, -chord * 0.92];
      // Trailing edge with two scallop arcs (Eclipse: tattered notches).
      const trail = [trailTip];
      for (const u of [0.25, 0.5, 0.75]) {
        const inset = def.id === 'eclipse'
          ? (u === 0.5 ? 0.34 : 0.12)
          : scallop * Math.sin(u * Math.PI) * 0.55;
        trail.push([
          (trailTip[0] + (trailBase[0] - trailTip[0]) * u) * (1 - inset * 0.55),
          trailTip[1] + (trailBase[1] - trailTip[1]) * u - 0.04,
          (trailTip[2] + (trailBase[2] - trailTip[2]) * u) * (1 - inset * 0.4) - inset * 0.22]);
      }
      trail.push(trailBase);
      panel(f, M.wing, [[0, 0, 0], tip, ...trail]);
      // Trailing band (gold on Stormwing, glowing rim on Inferno/Eclipse,
      // ice rim on Frostbane, dark leaf edge on Verdant).
      const inner = trail.map(([x, y, z]) => [x * 0.8, y + 0.012, z * 0.8 - 0.02]);
      strip(f, M.wingEdge, trail, inner);
      // Finger bone with knuckles and secondary ribs into the membrane.
      const finger = [];
      SG(finger, [0, 0, 0], [tip[0] * 0.5, tip[1] * 0.5, tip[2] * 0.5], 0.062 * bulk, 0.05 * bulk);
      SG(finger, [tip[0] * 0.48, tip[1] * 0.48, tip[2] * 0.48], tip, 0.05 * bulk, 0.028 * bulk);
      for (const u of [0.34, 0.66])
        E(finger, tip[0] * u, tip[1] * u, tip[2] * u, 0.062 * bulk, 0.062 * bulk, 0.062 * bulk, 0, 0, 0, GEO.sphereLo);
      for (const u of [0.45, 0.75]) {
        const from = [tip[0] * u, tip[1] * u - 0.015, tip[2] * u];
        const to = trail[Math.min(3, Math.round(u * 4))];
        SG(finger, from, [to[0] * 0.92, to[1], to[2] * 0.92], 0.02 * bulk);
      }
      merged(f, M.body, finger);
      spike(f, M.dark, tip, [tip[0] + 0.16 * s, tip[1] - 0.06, tip[2] - 0.07], 0.032);
    }
    // Wrist claw + thumb.
    const wrist = [];
    SP(wrist, [0, 0.05, 0.08], [0.18 * s, 0.36, 0.44], 0.06 * bulk);
    SG(wrist, [0, 0, 0.05], [0.3 * s, 0.14, 0.34], 0.045 * bulk);
    merged(wc, M.dark, wrist);
  }

  // --- Per-dragon adornments (reference-sheet features) -------------------
  const dorsalAt = [['neck2', 0.3], ['neck1', 0.42], ['chest', 0.78], ['spine', 0.64], ['hips', 0.62],
    ['tail0', 0.44], ['tail1', 0.37], ['tail2', 0.3], ['tail3', 0.24], ['tail4', 0.18]];
  const flower = (boneName, x, y, z, r) => {
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      BE(boneName, 'accent', x + Math.cos(a) * r * 1.15, y, z + Math.sin(a) * r * 1.15,
        r * 0.95, r * 0.38, r * 0.95, 0, -a, 0, false, GEO.sphereLo);
    }
    BE(boneName, 'glow', x, y + r * 0.35, z, r * 0.8, r * 0.8, r * 0.8, 0, 0, 0, false, GEO.sphereLo);
  };
  // Curved horn as a chain of tapering cones along an arc of points.
  const hornArc = (boneName, matName, pts, r0) => {
    for (let i = 0; i < pts.length - 1; i++)
      BSP(boneName, matName, pts[i], pts[i + 1], r0 * (1 - i / (pts.length - 1) * 0.55));
  };

  if (def.id === 'inferno') {
    // Curved horns: dark base sweeping back/up, gold tip and gold bands.
    for (const s of [1, -1]) {
      hornArc('head', 'dark', [
        [0.34 * h * s, 0.36 * h, -0.02 * h], [0.58 * h * s, 0.62 * h, -0.34 * h],
        [0.66 * h * s, 0.78 * h, -0.72 * h]], 0.13 * h);
      hornArc('head', 'gold', [
        [0.66 * h * s, 0.78 * h, -0.72 * h], [0.6 * h * s, 0.92 * h, -1.05 * h]], 0.075 * h);
      BP('head', 'gold', part(GEO.torus, 0.5 * h * s, 0.52 * h, -0.2 * h,
        0.13 * h, 0.13 * h, 0.13 * h, 0.9, 0.5 * s, 0));
      BSP('head', 'dark', [0.3 * h * s, 0.36 * h, 0.42 * h], [0.54 * h * s, 0.56 * h, 0.02 * h], 0.085 * h); // brow spike
      BSP('head', 'dark', [0.42 * h * s, -0.04 * h, 0.08 * h], [0.76 * h * s, -0.24 * h, -0.38 * h], 0.075 * h); // cheek spike
      BSP('jaw', 'dark', [0.12 * h * s, -0.14 * h, 0.25 * h], [0.17 * h * s, -0.44 * h, 0.02 * h], 0.052 * h); // chin spike
      BSP('jaw', 'bone', [0.17 * h * s, -0.02 * h, 0.84 * h * sn], [0.2 * h * s, 0.36 * h, 0.88 * h * sn], 0.055 * h); // underbite tusk
      // Shoulder magma vent + basalt chest armour.
      BSP('chest', 'dark', [0.55 * bulk * s, 0.55 * bulk, -0.15], [0.82 * bulk * s, 1.08 * bulk, -0.44], 0.18 * bulk);
      BE('chest', 'glow', 0.78 * bulk * s, 1.0 * bulk, -0.4, 0.1, 0.1, 0.1, 0, 0, 0, false, GEO.sphereLo);
      for (let i = 0; i < 3; i++)
        BP('chest', 'dark', part(GEO.box, (0.48 + i * 0.06) * bulk * s, (0.28 - i * 0.34) * bulk, 0.42 * bl,
          0.3 * bulk, 0.34, 0.12, 0.15, s * 0.5, -s * 0.2));
      // Magma cracks zig-zagging over flank, neck, thigh, foreleg.
      arcParts('chest', 'glow', [[0.74 * bulk * s, 0.38, 0.4], [0.82 * bulk * s, 0.06, 0.12],
        [0.72 * bulk * s, -0.3, 0.36], [0.64 * bulk * s, -0.58, 0.08]], 0.03);
      arcParts('spine', 'glow', [[0.66 * bulk * s, 0.3, 0.3], [0.72 * bulk * s, -0.05, 0.02],
        [0.62 * bulk * s, -0.4, 0.26]], 0.028);
      arcParts('hips', 'glow', [[0.68 * bulk * s, 0.32, -0.1], [0.74 * bulk * s, -0.02, -0.38],
        [0.64 * bulk * s, -0.36, -0.12]], 0.028);
      arcParts('neck1', 'glow', [[0.4 * bulk * s, 0.3, 0.2], [0.46 * bulk * s, -0.05, -0.05],
        [0.38 * bulk * s, -0.38, 0.18]], 0.026);
      arcParts('hu' + (s > 0 ? 'L' : 'R'), 'glow',
        [[0.34 * s, 0.3, 0.24], [0.44 * s, -0.12, 0.04], [0.34 * s, -0.55, 0.26]], 0.026);
      arcParts('fu' + (s > 0 ? 'L' : 'R'), 'glow',
        [[0.3 * s, 0.25, 0.2], [0.38 * s, -0.2, 0.02], [0.3 * s, -0.6, 0.2]], 0.024);
      // Basalt leg armour plates.
      for (const leg of ['fu', 'hu']) for (let i = 0; i < 3; i++)
        BP(leg + (s > 0 ? 'L' : 'R'), 'dark', part(GEO.box, s * (0.34 - i * 0.04), 0.34 - i * 0.34, 0.3,
          0.1, 0.3, 0.34, -0.2, 0, -s * 0.25));
      // Glowing veins across inner wing + each finger membrane.
      arcParts('wa' + (s > 0 ? 'L' : 'R'), 'glow',
        [[0.1 * s, 0.02, -0.1], [0.7 * s, 0.3, -0.5], [1.3 * s, 0.42, -0.85]], 0.022);
      arcParts('wb' + (s > 0 ? 'L' : 'R'), 'glow',
        [[0.05 * s, 0.0, -0.08], [0.65 * s, -0.02, -0.45], [1.2 * s, -0.04, -0.75]], 0.02);
      for (let i = 0; i < 4; i++) {
        const tip = fingerTips[i];
        arcParts('f' + i + (s > 0 ? 'L' : 'R'), 'glow', [
          [0.08 * s, 0.02, -0.12],
          [tip[0] * 0.45 * s, -0.01, tip[2] * 0.45 - 0.3],
          [tip[0] * 0.8 * s, -0.03, tip[2] * 0.8 - 0.42]], 0.02);
      }
    }
    BSP('head', 'dark', [0, 0.16 * h, 0.98 * h * sn], [0, 0.56 * h, 1.14 * h * sn], 0.095 * h); // nose horn
    // Basalt dorsal plates with magma glowing between them.
    dorsalAt.forEach(([b, r], i) => {
      BP(b, 'dark', part(GEO.box, 0, r * bulk + 0.14, -0.05, 0.36 * bulk, 0.46, 0.32,
        -0.45, 0, (i % 2 ? 0.07 : -0.07)));
      for (const s of [1, -1])
        BP(b, 'dark', part(GEO.box, 0.3 * bulk * s, r * bulk * 0.82, -0.16, 0.2 * bulk, 0.3, 0.26,
          -0.4, 0, -s * 0.45));
      if (i < dorsalAt.length - 1)
        BE(b, 'glow', 0, r * bulk - 0.02, -0.34, 0.11, 0.08, 0.17, 0, 0, 0, false, GEO.sphereLo);
    });
    BP('chest', 'glow', part(GEO.octa, 0, -0.22, 0.74 * bl, 0.21, 0.32, 0.15)); // magma core
    // Spiked tail club with a glowing heart.
    const tip = [0, 0.06, -tailSegLen - 0.28];
    BE('tail5', 'dark', tip[0], tip[1], tip[2], 0.36, 0.34, 0.42);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2;
      BSP('tail5', 'bone', [tip[0] + Math.cos(a) * 0.25, tip[1] + Math.sin(a) * 0.23, tip[2] - 0.08],
        [tip[0] + Math.cos(a) * 0.56, tip[1] + Math.sin(a) * 0.52, tip[2] - 0.38], 0.072);
    }
    BE('tail5', 'glow', tip[0], tip[1], tip[2] - 0.46, 0.13, 0.13, 0.13, 0, 0, 0, false, GEO.sphereLo);
  }

  if (def.id === 'frostbane') {
    // Tall branching crystal antlers + cheek fins + forehead crystal.
    for (const s of [1, -1]) {
      const base = [0.26 * h * s, 0.38 * h, -0.05 * h];
      const mid = [0.54 * h * s, 1.0 * h, -0.44 * h];
      const top = [0.68 * h * s, 1.62 * h, -0.9 * h];
      BSG('head', 'crystal', base, mid, 0.072 * h);
      BSG('head', 'crystal', mid, top, 0.052 * h);
      BSP('head', 'crystal', top, [0.54 * h * s, 2.0 * h, -1.12 * h], 0.034 * h);
      BSP('head', 'crystal', mid, [1.0 * h * s, 1.32 * h, -0.32 * h], 0.042 * h);
      BSP('head', 'crystal', [0.42 * h * s, 0.72 * h, -0.26 * h], [0.78 * h * s, 1.05 * h, 0.02 * h], 0.036 * h);
      BSP('head', 'crystal', base, [0.64 * h * s, 0.74 * h, 0.3 * h], 0.042 * h);
      BSP('head', 'crystal', [0.6 * h * s, 1.3 * h, -0.66 * h], [0.92 * h * s, 1.68 * h, -0.62 * h], 0.03 * h);
      BE('head', 'glow', 0.54 * h * s, 2.02 * h, -1.13 * h, 0.045 * h, 0.045 * h, 0.045 * h, 0, 0, 0, false, GEO.sphereLo);
      BP('head', 'crystal', part(GEO.coneLo, 0.38 * h * s, -0.05 * h, -0.1 * h,
        0.05, 0.58 * h, 0.32 * h, 1.9, 0, -0.7 * s)); // cheek fin
      // Crystal spurs + ice plates on the legs.
      BSP('fl' + (s > 0 ? 'L' : 'R'), 'crystal', [0.1 * s, 0.1, -0.12], [0.32 * s, 0.46, -0.42], 0.052);
      BSP('hl' + (s > 0 ? 'L' : 'R'), 'crystal', [0.1 * s, 0.05, -0.14], [0.3 * s, 0.4, -0.44], 0.048);
      for (const leg of ['fu', 'hu']) for (let i = 0; i < 3; i++)
        BP(leg + (s > 0 ? 'L' : 'R'), 'crystal', part(GEO.octa, s * 0.3, 0.36 - i * 0.36, 0.16,
          0.07, 0.24 - i * 0.04, 0.13, -0.3, 0, -s * 0.4));
      // Shoulder crystal cluster.
      for (let i = 0; i < 3; i++)
        BP('chest', 'crystal', part(GEO.octa, (0.5 + i * 0.15) * bulk * s, (0.64 + i * 0.17) * bulk, -0.3 - i * 0.1,
          0.095, 0.32 - i * 0.06, 0.095, -0.35, 0, -0.3 * s));
      // Ice-shard feathers layered along each finger + the forearm.
      for (let i = 0; i < 4; i++) {
        const [tx, ty, tz] = fingerTips[i];
        for (let j = 0; j < 4; j++) {
          const u = 0.28 + j * 0.22;
          BP('f' + i + (s > 0 ? 'L' : 'R'), 'crystal', part(GEO.octa,
            tx * u * s, ty * u - 0.05 - j * 0.015, tz * u - 0.24,
            0.09, 0.034, 0.44 - j * 0.05, 0.15, Math.atan2(tx * s, tz) + Math.PI, 0));
        }
      }
      for (let j = 0; j < 3; j++)
        BP('wb' + (s > 0 ? 'L' : 'R'), 'crystal', part(GEO.octa, (0.42 + j * 0.58) * s, 0.0, -0.32 - j * 0.08,
          0.1, 0.04, 0.52 - j * 0.07, 0.12, 0.5 * s, 0));
    }
    BP('head', 'crystal', part(GEO.octa, 0, 0.5 * h, 0.32 * h, 0.09 * h, 0.24 * h, 0.09 * h, -0.3));
    // Frozen dorsal spikes, tallest over the shoulders, with side shards.
    dorsalAt.forEach(([b, r], i) => {
      const tall = 0.62 - Math.abs(i - 2) * 0.05;
      BP(b, 'crystal', part(GEO.octa, 0, r * bulk + tall * 0.42, -0.08, 0.11, tall, 0.17, -0.28));
      for (const s of [1, -1]) if (i % 2 === 0)
        BP(b, 'crystal', part(GEO.octa, 0.18 * bulk * s, r * bulk * 0.8, -0.22,
          0.07, tall * 0.55, 0.1, -0.3, 0, -s * 0.38));
    });
    // Frost patches over the back.
    for (const b of ['chest', 'spine', 'hips'])
      for (let i = 0; i < 3; i++)
        BE(b, 'belly', (rnd() - 0.5) * 0.7 * bulk, 0.68 * bulk, (rnd() - 0.5) * 0.9,
          0.3 * bulk, 0.09, 0.36, 0, rnd() * 3, 0);
    BP('chest', 'crystal', part(GEO.octa, 0, -0.28, 0.72 * bl, 0.17, 0.36, 0.13, 0.2));
    // Ice-blade tail tip with side shards (long tapering tail).
    const tip = [0, 0.08, -tailSegLen - 0.12];
    BP('tail5', 'crystal', part(GEO.octa, tip[0], tip[1], tip[2] - 0.5, 0.07, 0.36, 0.92, 0.1));
    for (const s of [1, -1])
      BP('tail5', 'crystal', part(GEO.octa, 0.26 * s, tip[1], tip[2] - 0.22, 0.05, 0.21, 0.48, 0, -0.5 * s, 0.3 * s));
  }

  if (def.id === 'stormwing') {
    // Swept crest horns + lightning crest fan + cheek fins + hooked beak.
    for (let i = 0; i < 5; i++) {
      const u = i / 4;
      BP('head', i % 2 ? 'accent' : 'body', part(GEO.coneLo, 0,
        (0.44 + Math.sin(u * Math.PI) * 0.24) * h, (0.34 - u * 0.8) * h,
        0.035 * h, (0.58 + Math.sin(u * Math.PI) * 0.42) * h, 0.21 * h, -0.9 - u * 0.55));
    }
    for (const s of [1, -1]) {
      hornArc('head', 'accent', [
        [0.3 * h * s, 0.38 * h, -0.04 * h], [0.52 * h * s, 0.58 * h, -0.52 * h],
        [0.58 * h * s, 0.66 * h, -1.02 * h]], 0.075 * h); // swept crest horn
      BP('head', 'accent', part(GEO.coneLo, 0.36 * h * s, 0.12 * h, -0.05 * h,
        0.04, 0.62 * h, 0.25 * h, 2.0, 0, -0.85 * s)); // cheek fin
      // Lightning arcs down neck, flank and legs; gold flank stripe.
      arcParts('neck1', 'glow', [[0.34 * bulk * s, 0.32, 0.26], [0.45 * bulk * s, 0.0, 0.02],
        [0.37 * bulk * s, -0.32, 0.3], [0.44 * bulk * s, -0.58, 0.0]], 0.023);
      arcParts('chest', 'glow', [[0.6 * bulk * s, 0.42, 0.34], [0.68 * bulk * s, 0.08, 0.05],
        [0.58 * bulk * s, -0.3, 0.3]], 0.022);
      arcParts('spine', 'accent', [[0.58 * bulk * s, 0.34, 0.42], [0.64 * bulk * s, 0.3, 0.0],
        [0.56 * bulk * s, 0.26, -0.44]], 0.035, true);
      arcParts('fu' + (s > 0 ? 'L' : 'R'), 'glow',
        [[0.24 * s, 0.3, 0.18], [0.32 * s, -0.15, 0.0], [0.24 * s, -0.58, 0.18]], 0.02);
      // Glowing shin band.
      BP('fl' + (s > 0 ? 'L' : 'R'), 'glow', part(GEO.torus, 0, -0.34 * P.legLen, 0.05,
        0.2 * P.legThick + 0.04, 0.2 * P.legThick + 0.04, 0.2 * P.legThick + 0.04,
        Math.PI / 2 - 0.25, 0, 0), false);
      // Lightning arcs along the wing leading edge + nodes at the joints.
      arcParts('wa' + (s > 0 ? 'L' : 'R'), 'glow', [[0, 0.18, 0.14], [0.75 * s, 0.44, -0.04],
        [1.45 * s, 0.52, 0.16], [P.span1 * s, 0.68, -0.28]], 0.025);
      arcParts('wb' + (s > 0 ? 'L' : 'R'), 'glow', [[0, 0.16, 0.12], [0.85 * s, 0.32, -0.02],
        [1.6 * s, 0.24, 0.14], [P.span2 * s, 0.08, -0.05]], 0.021);
      BE('wb' + (s > 0 ? 'L' : 'R'), 'glow', 0, 0.16, 0, 0.095, 0.095, 0.095, 0, 0, 0, false, GEO.sphereLo);
      BE('wc' + (s > 0 ? 'L' : 'R'), 'glow', 0, 0.14, 0, 0.085, 0.085, 0.085, 0, 0, 0, false, GEO.sphereLo);
      // Lightning veins across each finger membrane.
      for (let i = 0; i < 4; i++) {
        const tip = fingerTips[i];
        arcParts('f' + i + (s > 0 ? 'L' : 'R'), 'glow', [
          [0.06 * s, 0.02, -0.1],
          [tip[0] * 0.4 * s, 0.05, tip[2] * 0.4 - 0.22],
          [tip[0] * 0.62 * s, -0.02, tip[2] * 0.62 - 0.05],
          [tip[0] * 0.88 * s, -0.03, tip[2] * 0.88 - 0.3]], 0.018);
      }
    }
    BSP('head', 'accent', [0, 0.03 * h, 1.15 * h * sn], [0, -0.24 * h, 1.32 * h * sn], 0.072 * h); // hooked beak tip
    // Gold dorsal finlets with glowing nodes.
    dorsalAt.forEach(([b, r], i) => {
      BP(b, 'accent', part(GEO.coneLo, 0, r * bulk + 0.1, -0.06, 0.04, 0.46 - i * 0.02, 0.23, -0.72));
      if (i % 2 === 0)
        BE(b, 'glow', 0, r * bulk + 0.32 - i * 0.016, -0.26, 0.058, 0.058, 0.058, 0, 0, 0, false, GEO.sphereLo);
    });
    BE('chest', 'glow', 0, -0.26, 0.76 * bl, 0.17, 0.21, 0.11, 0, 0, 0, false, GEO.sphereLo);
    // Streamlined forked tail: two prongs, gold fins, lightning orb.
    const tip = [0, 0.08, -tailSegLen - 0.08];
    for (const s of [1, -1]) {
      BSP('tail5', 'body', tip, [0.58 * s, tip[1] + 0.14, tip[2] - 1.22], 0.11);
      BP('tail5', 'accent', part(GEO.coneLo, 0.32 * s, tip[1] + 0.06, tip[2] - 0.58,
        0.03, 0.54, 0.21, -1.35, 0, -0.45 * s));
    }
    BE('tail5', 'glow', tip[0], tip[1] + 0.06, tip[2] - 0.38, 0.14, 0.14, 0.14, 0, 0, 0, false, GEO.sphereLo);
  }

  if (def.id === 'verdant') {
    // Large branching brown antlers with leaves and blossom; moss beard.
    for (const s of [1, -1]) {
      const base = [0.24 * h * s, 0.4 * h, -0.02 * h];
      const mid = [0.58 * h * s, 0.94 * h, -0.38 * h];
      const top = [0.76 * h * s, 1.42 * h, -0.76 * h];
      BSG('head', 'wood', base, mid, 0.082 * h);
      BSG('head', 'wood', mid, top, 0.056 * h);
      BSP('head', 'wood', top, [0.7 * h * s, 1.78 * h, -0.98 * h], 0.04 * h);
      BSG('head', 'wood', mid, [1.02 * h * s, 1.2 * h, -0.16 * h], 0.045 * h);
      BSP('head', 'wood', [1.02 * h * s, 1.2 * h, -0.16 * h], [1.14 * h * s, 1.48 * h, -0.3 * h], 0.032 * h);
      BSG('head', 'wood', base, [0.64 * h * s, 0.68 * h, 0.38 * h], 0.045 * h);
      BSP('head', 'wood', [0.42 * h * s, 0.68 * h, -0.2 * h], [0.72 * h * s, 0.98 * h, 0.1 * h], 0.036 * h);
      for (const [x, y, z] of [mid, top, [1.02 * h * s, 1.2 * h, -0.16 * h], [0.64 * h * s, 0.68 * h, 0.38 * h]])
        BP('head', 'leaf', part(GEO.leaf, x, y, z, 0.36 * h, 1, 0.54 * h, -0.7, s * 0.8, 0.4 * s));
      flower('head', top[0], top[1] + 0.1 * h, top[2], 0.075 * h);
      BSP('jaw', 'moss', [0.1 * h * s, -0.12 * h, 0.3 * h], [0.15 * h * s, -0.54 * h, 0.16 * h], 0.075 * h);
      // Mossy shoulders + foreleg moss.
      BE('chest', 'moss', 0.52 * bulk * s, 0.6 * bulk, -0.1, 0.36 * bulk, 0.21 * bulk, 0.44 * bulk);
      BE('fu' + (s > 0 ? 'L' : 'R'), 'moss', 0.14 * s, 0.3, 0.12, 0.22, 0.28, 0.26);
      BE('hu' + (s > 0 ? 'L' : 'R'), 'moss', 0.16 * s, 0.34, -0.05, 0.26, 0.3, 0.3);
      // Big leaf panels overlapping the broad wing + wrist leaf cluster.
      for (let i = 0; i < 4; i++) {
        const tip = fingerTips[i];
        for (let j = 0; j < 3; j++) {
          const u = 0.3 + j * 0.26;
          BP('f' + i + (s > 0 ? 'L' : 'R'), j % 2 ? 'leafDark' : 'leaf',
            part(GEO.leaf, tip[0] * u * s, 0.045 + j * 0.012, tip[2] * u - 0.18,
              0.85 - j * 0.12, 1, 1.45 - j * 0.18, 0.1, s * (1.05 + i * 0.24) + (j - 1) * 0.16, 0));
        }
      }
      for (let i = 0; i < 3; i++)
        BP('wc' + (s > 0 ? 'L' : 'R'), 'leaf', part(GEO.leaf, 0.1 * s, 0.13, -0.05 * i,
          0.42, 1, 0.68, -0.5, s * (0.4 + i * 0.55), 0));
      flower('wc' + (s > 0 ? 'L' : 'R'), 0.06 * s, 0.22, 0.12, 0.085);
    }
    BSP('jaw', 'moss', [0, -0.14 * h, 0.56 * h * sn], [0, -0.58 * h, 0.42 * h * sn], 0.085 * h);
    // Vines winding round neck, chest and hips, with leaves along them.
    const vine = (boneName, cy, cz, rx, ry, turns, phase) => {
      const pts = [];
      for (let i = 0; i <= 20; i++) {
        const u = i / 20, a = phase + u * turns * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.sin(a) * rx * S, (cy + Math.cos(a) * ry) * S,
          (cz + (u - 0.5) * 0.7) * S));
        if (i % 4 === 2)
          BP(boneName, i % 8 === 2 ? 'leafDark' : 'leaf', part(GEO.leaf,
            Math.sin(a) * rx * 1.04, cy + Math.cos(a) * ry * 1.04, cz + (u - 0.5) * 0.7,
            0.3, 1, 0.46, -0.6, a, 0.4));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.035 * S, 6), M.wood);
      tube.castShadow = true;
      bones[boneName].add(tube);
    };
    vine('neck1', 0, 0.05, 0.47 * bulk, 0.5 * bulk, 1.15, 0.4);
    vine('chest', 0.02, -0.1, 0.79 * bulk, 0.85 * bulk, 0.85, 2.1);
    vine('hips', 0.02, 0, 0.71 * bulk, 0.69 * bulk, 0.8, 4.0);
    // Moss patches, glowing flowers and sprouts along the spine.
    dorsalAt.forEach(([b, r], i) => {
      BE(b, 'moss', (rnd() - 0.5) * 0.32 * bulk, r * bulk * 0.94, -0.08, 0.32 * bulk, 0.15, 0.36);
      BE(b, 'moss', (rnd() - 0.5) * 0.8 * bulk, r * bulk * 0.62, 0.16, 0.24 * bulk, 0.12, 0.28);
      if (i % 3 === 0) flower(b, 0.2 * bulk, r * bulk + 0.12, -0.2, 0.08);
      if (i === 2 || i === 5) { // sprout: stem + two leaves
        BSG(b, 'moss', [0, r * bulk, 0.06], [0, r * bulk + 0.36, 0.02], 0.032);
        BP(b, 'leaf', part(GEO.leaf, 0, r * bulk + 0.36, 0.02, 0.32, 1, 0.48, -0.8, 0.7, 0));
        BP(b, 'leaf', part(GEO.leaf, 0, r * bulk + 0.36, 0.02, 0.32, 1, 0.48, -0.8, -0.7, 0));
      }
    });
    flower('chest', 0, -0.28, 0.76 * bl, 0.16);
    // Leafy tail: thorn-flower tip, wood thorns and leaves down the tail.
    const tip = [0, 0.06, -tailSegLen - 0.2];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      BSP('tail5', 'accent', [tip[0] + Math.cos(a) * 0.1, tip[1] + Math.sin(a) * 0.1, tip[2]],
        [tip[0] + Math.cos(a) * 0.48, tip[1] + Math.sin(a) * 0.48, tip[2] - 0.46], 0.082);
      BP('tail5', 'leaf', part(GEO.leaf, tip[0] + Math.cos(a) * 0.16, tip[1] + Math.sin(a) * 0.16, tip[2] - 0.05,
        0.4, 1, 0.72, Math.sin(a) * 0.7, Math.PI + Math.cos(a) * 0.5, Math.cos(a) * 0.7));
    }
    BE('tail5', 'glow', tip[0], tip[1], tip[2] - 0.34, 0.17, 0.17, 0.17, 0, 0, 0, false, GEO.sphereLo);
    for (let i = 1; i < 5; i++) {
      BSP('tail' + i, 'wood', [0, 0.16, -0.18], [0, 0.54, -0.5], 0.052);
      flower('tail' + i, 0.16, 0.3, -0.3, 0.06);
    }
  }

  if (def.id === 'eclipse') {
    // Multiple curved horns: main crescent pair + smaller second pair +
    // brow spikes, whiskers, forehead gem, ear fins.
    for (const s of [1, -1]) {
      BP('head', 'silver', part(GEO.torus, 0.42 * h * s, 0.44 * h, -0.08 * h,
        0.46 * h, 0.46 * h, 0.46 * h, 0.15, Math.PI / 2 * s, 2.9 * s));
      hornArc('head', 'silver', [
        [0.3 * h * s, 0.42 * h, 0.14 * h], [0.5 * h * s, 0.66 * h, -0.18 * h],
        [0.54 * h * s, 0.8 * h, -0.56 * h]], 0.055 * h); // second horn pair
      BSP('head', 'silver', [0.34 * h * s, 0.34 * h, 0.4 * h], [0.52 * h * s, 0.5 * h, 0.08 * h], 0.045 * h);
      BE('head', 'glow', 0.54 * h * s, 0.82 * h, -0.32 * h, 0.052 * h, 0.052 * h, 0.052 * h, 0, 0, 0, false, GEO.sphereLo);
      BE('head', 'glow', 0.54 * h * s, 0.82 * h, -0.58 * h, 0.042 * h, 0.042 * h, 0.042 * h, 0, 0, 0, false, GEO.sphereLo);
      for (let w = 0; w < 2; w++) { // whiskers sweeping back from the snout
        const pts = [[0.18 * h * s, (0.02 - w * 0.12) * h, 0.95 * h * sn],
          [0.64 * h * s, (0.12 - w * 0.16) * h, 0.76 * h * sn],
          [0.98 * h * s, (0.02 - w * 0.2) * h, 0.1 * h],
          [1.08 * h * s, (-0.2 - w * 0.22) * h, -0.68 * h]]
          .map(([x, y, z]) => new THREE.Vector3(x * S, y * S, z * S));
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.016 * h * S, 5), M.silver);
        bones.head.add(tube);
      }
      BP('head', 'wing', part(GEO.coneLo, 0.38 * h * s, 0.22 * h, -0.12 * h,
        0.04, 0.64 * h, 0.31 * h, 1.75, 0, -0.95 * s), false); // ear fin
      // Silver shin band + violet leg markings.
      BP('fl' + (s > 0 ? 'L' : 'R'), 'silver', part(GEO.torus, 0, -0.32 * P.legLen, 0.05,
        0.2 * P.legThick + 0.04, 0.2 * P.legThick + 0.04, 0.2 * P.legThick + 0.04,
        Math.PI / 2 - 0.25, 0, 0));
      arcParts('fu' + (s > 0 ? 'L' : 'R'), 'accent',
        [[0.26 * s, 0.32, 0.2], [0.34 * s, -0.1, 0.02], [0.26 * s, -0.52, 0.22]], 0.028, true);
      arcParts('hu' + (s > 0 ? 'L' : 'R'), 'accent',
        [[0.3 * s, 0.36, 0.18], [0.4 * s, -0.05, -0.05], [0.3 * s, -0.5, 0.2]], 0.03, true);
      // Purple flank markings + star speckles.
      arcParts('chest', 'accent', [[0.66 * bulk * s, 0.45, 0.42], [0.74 * bulk * s, 0.1, 0.05],
        [0.64 * bulk * s, -0.28, 0.38], [0.56 * bulk * s, -0.55, 0.05]], 0.032, true);
      arcParts('spine', 'accent', [[0.6 * bulk * s, 0.4, 0.4], [0.66 * bulk * s, 0.05, 0.0],
        [0.56 * bulk * s, -0.32, 0.34]], 0.03, true);
      arcParts('neck1', 'accent', [[0.38 * bulk * s, 0.34, 0.22], [0.44 * bulk * s, 0.0, -0.02],
        [0.36 * bulk * s, -0.34, 0.2]], 0.026, true);
      for (const b of ['chest', 'spine', 'hips'])
        for (let i = 0; i < 6; i++)
          BE(b, 'glow', (0.62 + rnd() * 0.14) * bulk * s, (rnd() - 0.35) * 1.0,
            (rnd() - 0.5) * 1.15, 0.032, 0.032, 0.032, 0, 0, 0, false, GEO.sphereLo);
      // Star speckles + violet veins over the wing wedges.
      for (let i = 0; i < 4; i++) {
        const tip = fingerTips[i];
        arcParts('f' + i + (s > 0 ? 'L' : 'R'), 'accent', [
          [0.06 * s, 0.02, -0.1],
          [tip[0] * 0.45 * s, 0.0, tip[2] * 0.45 - 0.3],
          [tip[0] * 0.82 * s, -0.02, tip[2] * 0.82 - 0.4]], 0.018, false);
        for (let j = 0; j < 4; j++)
          BE('f' + i + (s > 0 ? 'L' : 'R'), 'glow', (0.3 + rnd() * 1.3) * s, 0.035,
            -0.22 - rnd() * (0.55 + i * 0.32), 0.034, 0.034, 0.034, 0, 0, 0, false, GEO.sphereLo);
      }
    }
    BP('head', 'glow', part(GEO.octa, 0, 0.46 * h, 0.42 * h, 0.08 * h, 0.15 * h, 0.08 * h, -0.35), false);
    // Translucent shadow fins down the spine, speckled with stars.
    dorsalAt.forEach(([b, r], i) => {
      BP(b, 'wing', part(GEO.coneLo, 0, r * bulk + 0.12, -0.08, 0.035, 0.58 - i * 0.03, 0.31, -0.75), false);
      BE(b, 'glow', 0.15 * bulk, r * bulk * 0.75, -0.26, 0.037, 0.037, 0.037, 0, 0, 0, false, GEO.sphereLo);
      BE(b, 'glow', -0.13 * bulk, r * bulk * 0.55, 0.1, 0.03, 0.03, 0.03, 0, 0, 0, false, GEO.sphereLo);
    });
    // Crescent chest emblem with orb.
    BP('chest', 'silver', part(GEO.torus, 0, -0.28, 0.76 * bl, 0.21, 0.21, 0.21, 0, 0, 2.2));
    BE('chest', 'glow', 0.05, -0.28, 0.78 * bl, 0.095, 0.095, 0.095, 0, 0, 0, false, GEO.sphereLo);
    // Crescent tail tip cradling a star orb (serpentine tail).
    const tip = [0, 0.1, -tailSegLen - 0.32];
    BP('tail5', 'silver', part(GEO.torus, tip[0], tip[1] + 0.16, tip[2] - 0.28,
      0.44, 0.44, 0.44, 0, Math.PI / 2, 2.6));
    BE('tail5', 'glow', tip[0], tip[1] + 0.16, tip[2] - 0.28, 0.15, 0.15, 0.15, 0, 0, 0, false, GEO.sphereLo);
    for (let i = 1; i < 5; i++) // violet rings down the long tail
      BP('tail' + i, 'accent', part(GEO.torus, 0, 0, -tailSegLen * 0.55,
        0.3 - i * 0.04, 0.28 - i * 0.04, 0.3 - i * 0.04), false);
  }

  flushBuckets();
  root.updateMatrixWorld(true);
  return { root, bones, def };
}


// --- Animator -------------------------------------------------------------
// Procedural pose-per-mode animator (same bone conventions as anims.js:
// wa.z = s*flap raises the wing, jaw.x > 0 opens the jaw, tail.x > 0 lifts).
// Looping modes cycle; one-shots (takeoff/land/roar/breath/wingblast/shield/
// stretch) play through their duration, then blend back to idle. V8.2 adds
// turn/rest/dive/stretch modes, per-dragon personality from def.anim
// {flapAmp, flapSpeed, gait, tailAmp, headTilt, blinkRate, jawAmp, tailWave,
// idleEnergy, breathRate}, and prep -> attack -> recovery ability phasing
// with a distinct wind-up pose per dragon (animator.chargePhase reports it).
// Pose-only changes: no model geometry/profile/colour is touched here.
const TAU = Math.PI * 2;
const { sin, cos, max, min } = Math;
const clamp01 = (v) => max(0, min(1, v));
const smooth = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };
function key(u, keys) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) {
      const [a, va] = keys[i - 1], [b, vb] = keys[i];
      return va + (vb - va) * smooth((u - a) / (b - a || 1));
    }
  }
  return keys[keys.length - 1][1];
}
const BONE_NAMES = ['hips', 'spine', 'chest', 'neck1', 'neck2', 'look', 'head', 'jaw',
  ...[0, 1, 2, 3, 4, 5].map((i) => 'tail' + i),
  ...['L', 'R'].flatMap((n) => ['fu', 'fl', 'ff', 'hu', 'hl', 'hf', 'wa', 'wb', 'wc',
    'f0', 'f1', 'f2', 'f3', 'lid', 'eye'].map((b) => b + n))];
const ONE_SHOTS = new Set(['takeoff', 'land', 'roar', 'breath', 'wingblast', 'shield', 'stretch']);
// Ability phase boundaries (clip-u fractions), mirroring anims.js.
const ABILITY_PHASES = {
  breath: { prep: 0.32, attack: 0.78 }, wingblast: { prep: 0.3, attack: 0.62 },
  roar: { prep: 0.32, attack: 0.75 }, shield: { prep: 0.38, attack: 0.82 },
};
const prepEnv = (u) => key(u, [[0, 0], [0.2, 1], [0.42, 0], [1, 0]]);
const recEnv = (u) => key(u, [[0, 0], [0.68, 0], [0.85, 1], [1, 0]]);
// Distinct ability wind-up ("charge") pose offsets per dragon, scaled by
// prepEnv(u): Inferno raises his head as the magma glow builds, Frostbane
// gathers/coils, Stormwing crouches to charge, Verdant gathers wings up,
// Eclipse crouches dark then unfolds into the attack.
const PREP_POSES = {
  inferno:   { neck: -0.3, head: -0.24, chest: -0.13, jaw: 0.1, open: 0.14, flap: 0.3, sweep: -0.06, bob: 0.09 },
  frostbane: { neck: 0.26, head: -0.12, chest: 0.09, jaw: 0.03, open: -0.2, flap: 0.2, sweep: 0.2, bob: -0.05 },
  stormwing: { neck: 0.36, head: -0.18, chest: 0.17, jaw: 0.13, open: -0.1, flap: -0.14, sweep: 0.36, bob: -0.24 },
  verdant:   { neck: -0.2, head: -0.13, chest: -0.09, jaw: 0.05, open: 0.27, flap: 0.46, sweep: -0.14, bob: 0.06 },
  eclipse:   { neck: 0.32, head: 0.14, chest: 0.15, jaw: 0.06, open: -0.3, flap: -0.22, sweep: -0.32, bob: -0.2 },
};

export function createLegendaryAnimator(model, def = model?.def) {
  const bones = model.bones;
  const A = { flapAmp: 0.8, flapSpeed: 1, gait: 1, tailAmp: 0.15,
    headTilt: 0.25, blinkRate: 1, jawAmp: 0.08, tailWave: 1, idleEnergy: 0.7,
    breathRate: 1, ...(def?.anim ?? {}) };
  const PREP = PREP_POSES[def?.id] ?? PREP_POSES.verdant;
  const S = def?.scale ?? 1;
  const DUR = {
    idle: 4, walk: 1.15 / (0.65 + A.gait * 0.35), run: 0.72 / (0.65 + A.gait * 0.35),
    fly: 1.15 / A.flapSpeed, glide: 2.6, hover: 1.05 / A.flapSpeed,
    takeoff: 1.0, land: 1.1, roar: 2.2, breath: 1.6, wingblast: 1.2, shield: 1.8, sleep: 5,
    turn: 0.95 / (0.7 + A.gait * 0.3), rest: 5, dive: 1.6, stretch: 2.8,
  };
  const hipsRestY = bones.hips.position.y;

  function wings(p, open, flap = 0, lag = 0, sweep = 0) {
    const f = 1 - open;
    for (const [n, s] of [['L', 1], ['R', -1]]) {
      p['wa' + n] = [0, s * (1.2 * f - sweep * open), s * (flap + 0.08 * open - 0.12 * f)];
      p['wb' + n] = [0, s * (-2.05 * f + sweep * 0.45 * open), s * (lag - 0.05 * f)];
      p['wc' + n] = [0, s * (1.4 * f - sweep * 0.3 * open), s * lag * 0.92];
      for (let i = 0; i < 4; i++)
        p['f' + i + n] = [0, s * ((0.6 - i * 0.32) * f + sweep * 0.18 * open),
          s * lag * (0.35 + i * 0.18)];
    }
  }
  function tail(p, q, amp, lift = 0, curl = 0) {
    // Travelling wave + personality harmonic: tailWave > 1 flicks the tip
    // (Stormwing/Eclipse), < 1 drags like a heavy club (Inferno).
    const harm = (A.tailWave - 1) * 0.85;
    for (let i = 0; i < 6; i++)
      p['tail' + i] = [lift * (1 - i * 0.07),
        (sin(q - i * 0.65 * A.tailWave) + harm * sin(q * 2 - i * 1.1))
          * amp * A.tailAmp / 0.15 + curl, 0];
  }
  function flightLegs(p, reach = 0, sway = 0) {
    for (const n of ['L', 'R']) {
      p['fu' + n] = [0.72 - 1.05 * reach + sway, 0, 0];
      p['fl' + n] = [0.55 + 0.1 * reach, 0, 0];
      p['ff' + n] = [0.3 - 0.75 * reach, 0, 0];
      p['hu' + n] = [0.8 - 1.15 * reach + sway * 0.8, 0, 0];
      p['hl' + n] = [0.35 + 0.55 * reach, 0, 0];
      p['hf' + n] = [0.5 - 0.9 * reach, 0, 0];
    }
  }
  function gaitLegs(p, q, stride, lift, run = false) {
    for (const [n, off] of [['L', 0], ['R', Math.PI]]) {
      for (const [kind, o] of [['f', off], ['h', off + Math.PI]]) {
        const ph = q + o, swing = sin(ph) * stride * A.gait;
        const bend = max(0, -cos(ph)) * lift + (run ? 0.12 : 0.05);
        p[kind + 'u' + n] = [swing, 0, 0];
        p[kind + 'l' + n] = [bend, 0, 0];
        p[kind + 'f' + n] = [-swing * 0.55 - bend * 0.5, 0, 0];
      }
    }
  }

  // Each pose fills p (bone -> [rx, ry, rz]) and returns hips bob (design units).
  const POSES = {
    idle(p, q) {
      // Personality idle: breathing rate/depth, neck sway, head turning +
      // curious tilt, jaw micro-movement and periodic wing fold/stretch,
      // all scaled by def.anim personality fields.
      const stretch = max(0, sin(q * (0.65 + A.idleEnergy * 0.45))) ** 8;
      const br = sin(q * 2 * A.breathRate);
      const depth = 0.012 + 0.01 / max(0.5, A.breathRate); // slow = deep
      wings(p, 0.05 + stretch * (0.16 + A.idleEnergy * 0.2), stretch * 0.22, stretch * 0.11);
      tail(p, q, 0.13, 0.03);
      p.neck1 = [sin(q) * 0.04, sin(q) * 0.11 * A.idleEnergy, sin(q * 0.5) * 0.03];
      p.neck2 = [br * 0.02, sin(q + 0.6) * 0.06 * A.idleEnergy, 0];
      p.look = [0, sin(q * 0.7 + 1) * 0.17 * A.idleEnergy, 0];
      p.head = [sin(q * 2) * 0.04, sin(q) * 0.15 * A.idleEnergy,
        max(0, sin(q * 0.5 + 1.2)) ** 3 * A.headTilt * (sin(q * 0.25) > 0 ? 1 : -1)];
      p.chest = [br * depth, 0, 0]; // breathing
      p.jaw = [0.03 + max(0, sin(q * 0.5)) ** 6 * A.jawAmp * 1.6 + max(0, br) * 0.012, 0, 0];
      return br * depth * 0.8;
    },
    turn(p, q) {
      // Ground pivot turn: stepping shuffle, spine twist, head leading,
      // wings half-open for balance, tail counter-curling.
      wings(p, 0.34 + sin(q * 2) * 0.05, 0.1 + sin(q * 2 - 1) * 0.06 * A.flapAmp,
        sin(q * 2 - 1.4) * 0.07, 0.08);
      gaitLegs(p, q, 0.3, 0.55);
      tail(p, q, 0.09, 0.06, 0.3 + sin(q) * 0.06);
      p.hips = [0, sin(q) * 0.1, sin(q) * 0.05];
      p.spine = [0.04, 0.2 + sin(q) * 0.07, -0.06];
      p.chest = [0.03, 0.18, sin(q * 2) * 0.03];
      p.neck1 = [-0.04, 0.3, sin(q) * 0.05];
      p.neck2 = [0, 0.16, 0];
      p.look = [0, 0.18, -A.headTilt * 0.4];
      p.head = [-0.06, 0.3 + sin(q * 2) * 0.05, -A.headTilt * 0.45];
      p.jaw = [0.05 + A.jawAmp * 0.4, 0, 0];
      return -0.08 + sin(q * 2) * 0.035;
    },
    rest(p, q) {
      // Settled rest (awake, unlike sleep): hips down, hind legs folded,
      // wings draped, tail curled round, slow deep breathing, drowsy
      // head tilts and the occasional yawn.
      const br = sin(q * A.breathRate);
      wings(p, 0.13 + max(0, sin(q * 0.5)) ** 6 * 0.1, -0.04 + br * 0.015, br * 0.01);
      tail(p, q * 0.7, 0.05, 0.02, 0.42);
      for (const n of ['L', 'R']) {
        p['fu' + n] = [-0.32, 0, 0]; p['fl' + n] = [0.42, 0, 0]; p['ff' + n] = [-0.1, 0, 0];
        p['hu' + n] = [-0.95, 0, 0]; p['hl' + n] = [1.85, 0, 0]; p['hf' + n] = [-0.9, 0, 0];
      }
      p.spine = [0.12 + br * 0.012, 0, 0];
      p.chest = [0.08 + br * (0.014 + 0.01 / max(0.5, A.breathRate)), 0, 0];
      p.neck1 = [0.34 + br * 0.025, sin(q * 0.5) * 0.13 * A.idleEnergy, 0];
      p.neck2 = [0.14, sin(q * 0.5 + 0.7) * 0.08, 0];
      p.look = [0.08, sin(q * 0.5 + 0.9) * 0.12, 0];
      p.head = [-0.3 + br * 0.02, sin(q * 0.5 + 1.1) * 0.11,
        max(0, sin(q * 0.5 + 2.4)) ** 4 * A.headTilt * 0.7];
      p.jaw = [0.03 + max(0, sin(q * 0.5 + 4)) ** 8 * A.jawAmp * 2.2, 0, 0];
      return -0.55 + br * 0.02;
    },
    stretch(p, q, u) {
      // Wing stretch (one-shot): crouch, unfold to full span, arch, yawn,
      // trembling hold, then fold away. Amplitude follows flapAmp.
      const open = key(u, [[0, 0.05], [0.18, 0.35], [0.42, 1], [0.68, 1], [0.88, 0.3], [1, 0.05]]);
      const flap = key(u, [[0, 0], [0.18, -0.15], [0.42, 0.72], [0.68, 0.6], [0.88, 0.08], [1, 0]]);
      const tremble = key(u, [[0, 0], [0.42, 0], [0.5, 1], [0.68, 1], [0.76, 0], [1, 0]])
        * sin(u * 95) * 0.012;
      wings(p, open, (flap + tremble) * A.flapAmp, flap * 0.45 * A.flapAmp,
        key(u, [[0, 0], [0.42, -0.18], [0.68, -0.12], [1, 0]]));
      tail(p, q, 0.07, key(u, [[0, 0], [0.42, 0.16], [0.68, 0.12], [1, 0]]),
        key(u, [[0, 0.1], [0.42, -0.06], [1, 0.1]]));
      const crouch = key(u, [[0, 0], [0.16, 1], [0.42, 0.25], [0.68, 0.25], [1, 0]]);
      for (const n of ['L', 'R']) {
        p['fu' + n] = [-crouch * 0.5, 0, 0]; p['fl' + n] = [crouch * 0.85, 0, 0];
        p['ff' + n] = [crouch * 0.35, 0, 0];
        p['hu' + n] = [-crouch * 0.6, 0, 0]; p['hl' + n] = [crouch * 1.0, 0, 0];
        p['hf' + n] = [-crouch * 0.4, 0, 0];
      }
      p.spine = [key(u, [[0, 0], [0.16, 0.14], [0.42, -0.14], [0.68, -0.12], [1, 0]]), 0, 0];
      p.chest = [key(u, [[0, 0], [0.42, -0.16], [0.68, -0.14], [1, 0]]), 0, 0];
      p.neck1 = [key(u, [[0, 0], [0.16, 0.12], [0.42, -0.34], [0.68, -0.3], [1, 0]]), 0, 0];
      p.neck2 = [key(u, [[0, 0], [0.42, -0.18], [1, 0]]), 0, 0];
      p.head = [key(u, [[0, 0], [0.42, -0.26], [0.68, -0.2], [1, 0]]), 0,
        key(u, [[0, 0], [0.5, A.headTilt * 0.6], [0.68, A.headTilt * 0.6], [1, 0]])];
      p.jaw = [key(u, [[0, 0], [0.35, 0.1], [0.5, 0.5 + A.jawAmp], [0.68, 0.42], [0.85, 0.05], [1, 0]]), 0, 0];
      return key(u, [[0, 0], [0.16, -0.34], [0.42, 0.14], [0.68, 0.1], [1, 0]]);
    },
    dive(p, q) {
      // Dive: wings swept back/partly tucked, streamlined neck and head,
      // tail straight as a rudder, legs tucked, flutter corrections only.
      const flutter = sin(q * 3) * 0.02 + sin(q * 7 + 1) * 0.008;
      wings(p, 0.52 + sin(q * 2) * 0.03, (-0.28 + flutter) * A.flapAmp,
        (-0.16 + flutter * 1.4) * A.flapAmp, 0.58);
      tail(p, q, 0.035, 0.1 + sin(q * 2) * 0.02);
      p.spine = [0.1 + sin(q * 2) * 0.015, 0, 0];
      p.chest = [0.12, 0, 0];
      p.neck1 = [0.46, sin(q) * 0.03, 0];
      p.neck2 = [0.12, 0, 0];
      p.look = [0.05, sin(q + 0.8) * 0.05, 0];
      p.head = [-0.46, sin(q + 1) * 0.04, 0];
      p.jaw = [0.05 + A.jawAmp * 0.3, 0, 0];
      flightLegs(p, 0, sin(q * 3) * 0.012);
      return sin(q * 2) * 0.03;
    },
    walk(p, q) {
      wings(p, 0.03, sin(q * 2) * 0.02, sin(q * 2 - 1) * 0.03);
      gaitLegs(p, q, 0.42, 0.5);
      tail(p, q, 0.2, sin(q * 2) * 0.03);
      p.neck1 = [0.08 + sin(q * 2) * 0.05, sin(q) * 0.05, 0];
      p.head = [-0.06 - sin(q * 2) * 0.05, -sin(q) * 0.04, 0];
      p.spine = [0, sin(q) * 0.04, 0];
      return -0.05 + sin(q * 2) * 0.03;
    },
    run(p, q) {
      wings(p, 0.22, sin(q * 2) * 0.08, sin(q * 2 - 1.1) * 0.1, 0.14);
      gaitLegs(p, q, 0.62, 0.85, true);
      tail(p, q, 0.1, 0.12 + sin(q * 2) * 0.05);
      p.spine = [0.1 + sin(q * 2) * 0.05, 0, 0];
      p.neck1 = [0.34 + sin(q * 2) * 0.06, 0, 0];
      p.head = [-0.28, 0, 0];
      p.jaw = [0.14, 0, 0];
      return -0.1 + sin(q * 2) * 0.08;
    },
    fly(p, q) {
      // Asymmetric beat: deeper/faster downstroke, lagging outer wing.
      const w = sin(q) + 0.22 * sin(q * 2 - 0.6);
      const wMid = sin(q - 0.65), wTip = sin(q - 1.2);
      const flap = (w > 0 ? w * 0.62 : w * 0.82) * A.flapAmp + 0.06;
      wings(p, 1, flap, (0.34 * (wMid - w) + 0.1 * wMid) * A.flapAmp, 0.12);
      tail(p, q, 0.09, -0.02 + wMid * 0.06);
      p.spine = [w * 0.045, 0, 0];
      p.chest = [0.06 + w * 0.05, 0, 0];
      p.neck1 = [0.4 - w * 0.05, 0, 0];
      p.neck2 = [0.1, 0, 0];
      p.head = [-0.4 + w * 0.04, 0, 0];
      flightLegs(p, 0, wMid * 0.05);
      return -0.16 * w * A.flapAmp;
    },
    glide(p, q) {
      const adjust = sin(q) * 0.035 + sin(q * 3 + 1.3) * 0.016;
      wings(p, 1, 0.16 * A.flapAmp + adjust, sin(q * 2 - 0.8) * 0.05, 0.16);
      tail(p, q, 0.11, 0.02 + sin(q - 1) * 0.04);
      p.spine = [0.04, 0, sin(q) * 0.03];
      p.neck1 = [0.38 + sin(q * 2 + 0.5) * 0.02, sin(q) * 0.05, 0];
      p.neck2 = [0.08, 0, 0];
      p.head = [-0.38, sin(q + 1.2) * 0.07, 0];
      flightLegs(p, 0, sin(q * 2) * 0.015);
      return sin(q) * 0.05;
    },
    hover(p, q) {
      const w = sin(q) + 0.18 * sin(q * 2 - 0.6);
      const wMid = sin(q - 0.7);
      wings(p, 1, 0.18 + (w > 0 ? w * 0.42 : w * 0.55) * A.flapAmp,
        0.3 * (wMid - w) * A.flapAmp, 0.2);
      tail(p, q, 0.07, -0.32 + wMid * 0.05);
      p.spine = [-0.16 + w * 0.04, 0, 0];
      p.chest = [-0.18 + w * 0.05, 0, 0];
      p.neck1 = [0.14 - w * 0.04, 0, 0];
      p.head = [-0.14 + w * 0.03, 0, 0];
      flightLegs(p, 0.72, wMid * 0.04);
      return -0.1 * w * A.flapAmp;
    },
    takeoff(p, q, u) {
      const open = key(u, [[0, 0.05], [0.16, 0.6], [0.3, 1], [1, 1]]);
      const flap = key(u, [[0, 0.05], [0.18, 0.95], [0.5, -0.88], [0.72, 0.72], [0.93, -0.55], [1, -0.1]]);
      wings(p, open, flap * A.flapAmp, flap * 0.42 * A.flapAmp,
        key(u, [[0, 0], [0.5, 0.3], [1, 0.14]]));
      tail(p, q, 0.06, key(u, [[0, 0.05], [0.18, 0.22], [0.5, -0.18], [1, -0.26]]));
      const crouch = key(u, [[0, 0], [0.16, 1], [0.42, 0], [1, 0]]);
      const launch = key(u, [[0, 0], [0.18, 0], [0.5, 1], [1, 1]]);
      for (const n of ['L', 'R']) {
        p['fu' + n] = [-crouch * 0.85 + launch * 1.0, 0, 0];
        p['fl' + n] = [crouch * 1.5 - launch * 0.3, 0, 0];
        p['ff' + n] = [crouch * 0.7 + launch * 0.5, 0, 0];
        p['hu' + n] = [-crouch * 1.05 + launch * 1.25, 0, 0];
        p['hl' + n] = [crouch * 1.75 - launch * 0.85, 0, 0];
        p['hf' + n] = [-crouch * 0.55 + launch * 0.9, 0, 0];
      }
      p.spine = [key(u, [[0, 0], [0.16, 0.16], [0.5, -0.1], [1, 0.05]]), 0, 0];
      p.neck1 = [key(u, [[0, 0], [0.16, -0.18], [0.5, 0.3], [1, 0.38]]), 0, 0];
      p.head = [key(u, [[0, 0], [0.16, 0.16], [0.5, -0.22], [1, -0.36]]), 0, 0];
      p.jaw = [key(u, [[0, 0], [0.3, 0.3], [1, 0.05]]), 0, 0];
      return key(u, [[0, 0], [0.16, -0.5], [0.42, 0.05], [0.65, 0.28], [1, 0.48]]);
    },
    land(p, q, u) {
      const open = key(u, [[0, 1], [0.55, 1], [0.78, 0.72], [1, 0.06]]);
      const flap = key(u, [[0, 0.45], [0.3, -0.3], [0.52, 0.52], [0.72, -0.12], [0.88, 0.16], [1, 0]]);
      wings(p, open, flap * A.flapAmp, -flap * 0.35 * A.flapAmp,
        key(u, [[0, -0.14], [0.3, 0.22], [0.52, -0.08], [1, 0]]));
      tail(p, q, 0.07, key(u, [[0, -0.3], [0.55, -0.36], [0.8, -0.1], [1, 0.02]]));
      const reach = key(u, [[0, 0.55], [0.35, 1], [0.68, 1], [0.85, 0.35], [1, 0]]);
      const absorb = key(u, [[0, 0], [0.72, 0], [0.88, 1], [1, 0.5]]);
      flightLegs(p, reach, 0);
      for (const n of ['L', 'R']) {
        p['fu' + n][0] -= absorb * 0.55; p['fl' + n][0] += absorb * 1.05; p['ff' + n][0] -= absorb * 0.5;
        p['hu' + n][0] -= absorb * 0.65; p['hl' + n][0] += absorb * 1.25; p['hf' + n][0] -= absorb * 0.6;
      }
      p.spine = [key(u, [[0, -0.12], [0.55, -0.16], [0.88, 0.14], [1, 0.02]]), 0, 0];
      p.neck1 = [key(u, [[0, 0.18], [0.55, 0.24], [0.88, -0.05], [1, 0.05]]), 0, 0];
      p.head = [key(u, [[0, -0.2], [0.55, -0.26], [1, -0.02]]), 0, 0];
      return key(u, [[0, 0.14], [0.4, 0.02], [0.72, -0.08], [0.88, -0.44], [1, -0.18]]);
    },
    // Abilities are phased prep -> attack -> recovery (ABILITY_PHASES).
    // The prep wind-up pose is per-dragon (PREP_POSES): Inferno head-raise
    // glow-build, Frostbane gather, Stormwing crouch-charge, Verdant wings
    // gathered up, Eclipse dark crouch then unfold. Recovery adds a
    // shake-off/settle. Pose only — no glow/model changes.
    roar(p, q, u) {
      const prep = prepEnv(u), rec = recEnv(u);
      const e = key(u, [[0, 0], [0.25, 0.22], [0.38, 1], [0.72, 1], [1, 0]]);
      const sh = sin(u * 90) * 0.03 * e;
      wings(p, max(0.03, 0.05 + prep * (0.28 + PREP.open) + e * 0.85),
        (prep * (0.14 + PREP.flap) + e * 0.38) * A.flapAmp, e * 0.16,
        e * 0.1 + prep * PREP.sweep);
      tail(p, q * 2, 0.2, e * 0.12 + prep * PREP.bob * 0.4);
      p.chest = [-e * 0.12 + prep * PREP.chest, 0, 0];
      p.spine = [-e * 0.05 + prep * 0.07, sh, 0];
      p.neck1 = [-e * 0.38 + prep * PREP.neck, 0, 0];
      p.neck2 = [-e * 0.22 + prep * PREP.neck * 0.5, 0, 0];
      p.head = [-e * 0.22 + prep * PREP.head + sh, sh + rec * sin(u * 60) * 0.09, rec * 0.06];
      p.jaw = [prep * (0.12 + PREP.jaw) + e * (0.74 + sin(u * 75) * 0.07), 0, 0];
      return prep * PREP.bob + e * 0.08 + rec * sin(u * 55) * 0.02;
    },
    breath(p, q, u) {
      const prep = prepEnv(u), rec = recEnv(u);
      const e = key(u, [[0, 0], [0.3, 0.35], [0.42, 1], [0.78, 1], [1, 0]]);
      const sh = sin(u * 70) * 0.02 * e;
      wings(p, max(0.05, 0.3 + prep * (0.22 + PREP.open) + e * 0.55),
        (prep * (0.2 + PREP.flap) + e * 0.32) * A.flapAmp, e * 0.12,
        e * 0.16 + prep * PREP.sweep);
      tail(p, q * 2, 0.16, e * 0.08 + prep * PREP.bob * 0.4);
      p.chest = [-e * 0.16 + prep * PREP.chest, 0, 0];
      p.spine = [-e * 0.07 + prep * 0.05, 0, 0];
      p.neck1 = [key(u, [[0, 0], [0.28, -0.46], [0.44, 0.36], [0.78, 0.32], [1, 0]])
        + prep * PREP.neck * 0.7, 0, 0];
      p.neck2 = [key(u, [[0, 0], [0.28, -0.27], [0.44, 0.2], [1, 0]])
        + prep * PREP.neck * 0.35, 0, 0];
      p.head = [key(u, [[0, 0], [0.28, -0.34], [0.44, 0.24], [1, 0]])
        + prep * PREP.head * 0.7 + sh, sh + rec * sin(u * 58) * 0.07, 0];
      p.jaw = [prep * (0.16 + PREP.jaw) + e * 0.82, 0, 0];
      return prep * PREP.bob + e * 0.1 - rec * 0.03;
    },
    wingblast(p, q, u) {
      const prep = prepEnv(u), rec = recEnv(u);
      const open = key(u, [[0, 0.15], [0.3, 1], [0.55, 1], [1, 0.15]]);
      const flap = key(u, [[0, 0], [0.3, 1.1], [0.55, -1.05], [0.78, 0.45], [1, 0]]);
      wings(p, max(0.05, open + prep * PREP.open * 0.6),
        (flap + prep * PREP.flap * 0.5) * A.flapAmp, flap * 0.42 * A.flapAmp,
        key(u, [[0, 0], [0.3, -0.32], [0.55, 0.48], [1, 0]]) + prep * PREP.sweep * 0.6);
      tail(p, q * 2, 0.12, key(u, [[0, 0], [0.3, 0.14], [0.55, -0.2], [1, 0]]));
      p.chest = [key(u, [[0, 0], [0.3, -0.18], [0.55, 0.3], [1, 0]]) + prep * PREP.chest * 0.6, 0, 0];
      p.neck1 = [key(u, [[0, 0], [0.3, -0.3], [0.55, 0.44], [1, 0]]) + prep * PREP.neck * 0.6, 0, 0];
      p.head = [key(u, [[0, 0], [0.3, 0.25], [0.55, -0.35], [1, 0]]) + prep * PREP.head * 0.5,
        rec * sin(u * 52) * 0.06, 0];
      p.jaw = [prep * (0.14 + PREP.jaw) + key(u, [[0, 0], [0.55, 0.5], [1, 0]]), 0, 0];
      return key(u, [[0, 0], [0.18, -0.16], [0.3, 0.3], [0.55, -0.15], [0.78, 0.06], [1, 0]])
        + prep * PREP.bob * 0.7;
    },
    shield(p, q, u) {
      const prep = prepEnv(u), rec = recEnv(u);
      const e = key(u, [[0, 0], [0.3, 0.3], [0.44, 1], [0.8, 1], [1, 0]]);
      wings(p, max(0.05, 0.12 + prep * (0.36 + PREP.open) + e * 0.62),
        (prep * (0.34 + PREP.flap) + e * 0.14) * A.flapAmp, e * 0.2 + prep * 0.08,
        prep * (0.2 + PREP.sweep) - e * 0.88); // gather, then wrap forward
      tail(p, q, 0.1, e * 0.12 + prep * PREP.bob * 0.3, e * 0.1);
      p.chest = [e * 0.1 + prep * PREP.chest * 0.7, 0, 0];
      p.neck1 = [e * 0.3 + prep * PREP.neck * 0.6, 0, 0];
      p.neck2 = [e * 0.12 + prep * PREP.neck * 0.3, 0, 0];
      p.head = [-e * 0.32 + prep * PREP.head * 0.6,
        sin(q) * 0.08 * e + rec * sin(u * 50) * 0.08, 0];
      p.jaw = [prep * (0.08 + PREP.jaw) + e * 0.13, 0, 0];
      return e * 0.08 + prep * PREP.bob * 0.6;
    },
    sleep(p, q) {
      const br = sin(q * A.breathRate);
      wings(p, 0.02, -0.04 + br * 0.008, 0);
      tail(p, 0, 0, 0.02, 0.34);
      for (const n of ['L', 'R']) {
        p['fu' + n] = [-1.2, 0, 0]; p['fl' + n] = [-0.15, 0, 0]; p['ff' + n] = [1.35, 0, 0];
        p['hu' + n] = [-0.95, 0, 0]; p['hl' + n] = [2.0, 0, 0]; p['hf' + n] = [-1.05, 0, 0];
      }
      p.neck1 = [1.0, 0.42, 0];
      p.neck2 = [0.42, 0.42, 0];
      p.head = [-0.7, 0.28, 0];
      p.chest = [br * (0.016 + 0.012 / max(0.5, A.breathRate)), 0, 0];
      p.jaw = [0.03 + max(0, br) * A.jawAmp * 0.3, 0, 0];
      return -0.82 + br * 0.025;
    },
  };

  const actions = {};
  for (const name of Object.keys(POSES)) {
    actions[name] = {
      timeScale: 1,
      duration: DUR[name],
      getClip: () => ({ name, duration: DUR[name] }),
    };
  }

  let current = 'idle', t = 0, clock = 0;
  let blendFrom = null, blendT = 1, blendDur = 0.35;
  let lastPose = null, lastBob = 0;

  function computePose(name, time) {
    const dur = DUR[name];
    const u = ONE_SHOTS.has(name) ? clamp01(time / dur) : ((time / dur) % 1 + 1) % 1;
    const p = {};
    const bob = POSES[name](p, u * TAU, u) || 0;
    // Blink at the personality blinkRate (lids shut while sleeping, and
    // mostly shut while resting).
    const blinkPeriod = 3.7 / max(0.2, A.blinkRate);
    const blinkPhase = (clock % blinkPeriod) / blinkPeriod;
    const blink = name === 'sleep' ? 1
      : name === 'rest' ? 0.55 + 0.45 * (blinkPhase < 0.05 ? sin(blinkPhase / 0.05 * Math.PI) : 0)
      : (blinkPhase < 0.035 ? sin(blinkPhase / 0.035 * Math.PI) : 0);
    p.lidL = [blink * 0.85, 0, 0];
    p.lidR = [blink * 0.85, 0, 0];
    return { p, bob };
  }
  function applyPose(p, bob) {
    for (const name of BONE_NAMES) {
      const r = p[name] || [0, 0, 0];
      bones[name].rotation.set(r[0], r[1], r[2]);
    }
    bones.hips.position.y = hipsRestY + bob * S;
    lastPose = p;
    lastBob = bob;
  }
  function snapshot() {
    return { p: Object.fromEntries(BONE_NAMES.map((n) => [n, [...(lastPose?.[n] || [0, 0, 0])]])), bob: lastBob };
  }

  function play(name, fade = 0.35) {
    if (!POSES[name]) return false;
    // Keep phase: re-playing the current mode never restarts it. Brain /
    // riding call play(clip) every frame, so restarting a one-shot here
    // would freeze roar/land/stretch at frame 0. A finished one-shot has
    // already settled back to idle, so replaying it still restarts.
    if (name === current) return true;
    blendFrom = snapshot();
    blendT = 0;
    blendDur = max(0.01, fade);
    current = name;
    t = 0;
    return true;
  }

  function update(dt) {
    const step = max(0, Number(dt) || 0);
    clock += step;
    t += step * (actions[current].timeScale || 1);
    if (ONE_SHOTS.has(current) && t >= DUR[current]) {
      play('idle', 0.35); // one-shot finished: settle back to idle
    }
    const { p, bob } = computePose(current, t);
    if (blendFrom && blendT < 1) {
      blendT = min(1, blendT + step / blendDur);
      const k = smooth(blendT);
      const mixed = {};
      for (const name of BONE_NAMES) {
        const a = blendFrom.p[name], b = p[name] || [0, 0, 0];
        mixed[name] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
      }
      applyPose(mixed, blendFrom.bob + (bob - blendFrom.bob) * k);
      if (blendT >= 1) blendFrom = null;
    } else {
      applyPose(p, bob);
    }
  }

  applyPose(computePose('idle', 0).p, 0); // start folded/at rest, not T-posed

  return {
    play,
    get current() { return current; },
    actions,
    mixer: { update },
    // V8.2 additive API (play/current/actions/mixer unchanged):
    modes: Object.keys(POSES),
    personality: A,
    // Live ability phasing: {mode, phase:'prep'|'attack'|'recovery'|'none',
    // amount: charge 0..1 (rises in prep, 1 in attack, falls in recovery), u}
    get chargePhase() {
      const b = ABILITY_PHASES[current];
      if (!b) return { mode: current, phase: 'none', amount: 0, u: 0 };
      const u = clamp01(t / DUR[current]);
      if (u < b.prep) return { mode: current, phase: 'prep', amount: smooth(u / b.prep), u };
      if (u < b.attack) return { mode: current, phase: 'attack', amount: 1, u };
      return { mode: current, phase: 'recovery',
        amount: 1 - smooth((u - b.attack) / (1 - b.attack || 1)), u };
    },
  };
}
