import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from '../world/terrain.js';
import { glowPoints } from '../world/noise.js';
import { createEncounter } from './encounter.js';
import {
  DUNGEON_DEFS, DUNGEON_MONSTERS, buildLayout, eliteStats, bossStats,
  worldToCell,
  dungeonAt, hasLineOfSight, nearestWalkable, rollDrops,
  dungeonObjectives, createTrapState, stepTrap, trapDangerous, CELL,
  MAX_DUNGEON_ENEMIES,
} from './core.js';
import { createDungeonAI } from './ai.js';
import { bossDesignFor, createBossBrain } from './boss-core.js';

// V9 Stage 4+5 — accessible dungeons.
//
// Every existing dungeon (Mossy Hollow / Frostfall Crypt / Ember Forge /
// Sunken Tomb / Sky Temple) now has a themed physical entrance in the
// world — carved stone facade, purple glowing door with eyes, teeth and
// keyhole (from the reference art), braziers, stairs, name sign — and a
// real explorable interior in offset instance space: entry hall, side
// chambers, central court, elite vault and boss arena joined by
// dragon-wide corridors and doors. Press G at the door to cross (fade
// transition); your dragon comes with you, mounted or following, and can
// be ridden inside under the ceiling limit. Inside: monster waves
// that must fall before the boss door opens, themed traps, side + main treasure chests, dungeon
// monsters with Stage 5 AI (see ai.js) registered into the shared combat
// engine, an elite guardian, Stage 8 unique boss encounters (intro
// cinematic, phases, telegraphed patterns — see boss-core.js), Stage 9
// first-clear/replay rewards, physical drops, an
// objective tracker and floating enemy health bars.

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function signMesh(text, w = 6, fg = '#ffe9f2', bg = '#2b1d55') {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = '#e8b94f'; g.lineWidth = 6; g.strokeRect(4, 4, 504, 88);
  g.fillStyle = fg; g.font = 'bold 40px Trebuchet MS, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  return m;
}
function labelSprite(text, color = '#fff6dd', scale = 3.4) {
  const cv = document.createElement('canvas'); cv.width = 384; cv.height = 72;
  const g = cv.getContext('2d');
  g.font = 'bold 34px Trebuchet MS'; g.textAlign = 'center';
  g.shadowColor = '#000'; g.shadowBlur = 7; g.fillStyle = color;
  g.fillText(text, 192, 46);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false }));
  s.scale.set(scale, scale * 72 / 384, 1);
  return s;
}

// Merged-geometry bag (one mesh per colour/glow), palace-style.
function makeBag(group, { shadow = true } = {}) {
  const bag = new Map();
  const add = (color, geo, x = 0, y = 0, z = 0, o = {}) => {
    const k = color + '|' + (o.glow || 0);
    if (!bag.has(k)) bag.set(k, []);
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (o.rx) g.rotateX(o.rx);
    if (o.rz) g.rotateZ(o.rz);
    if (o.ry) g.rotateY(o.ry);
    bag.get(k).push(g.translate(x, y, z));
  };
  const api = {
    add,
    B: (c, w, h, d, x, y, z, o) => add(c, new THREE.BoxGeometry(w, h, d), x, y, z, o),
    Cyl: (c, r1, r2, h, x, y, z, o = {}) =>
      add(c, new THREE.CylinderGeometry(r1, r2, h, o.n || 12), x, y, z, o),
    Cone: (c, r, h, x, y, z, o = {}) =>
      add(c, new THREE.ConeGeometry(r, h, o.n || 10), x, y, z, o),
    Sph: (c, r, x, y, z, o = {}) =>
      add(c, new THREE.SphereGeometry(r, 12, 9), x, y, z, o),
    Oct: (c, r, x, y, z, o = {}) =>
      add(c, new THREE.OctahedronGeometry(r), x, y, z, o),
    Tor: (c, r, tube, x, y, z, o = {}) =>
      add(c, new THREE.TorusGeometry(r, tube, 8, 24, o.arc || Math.PI * 2), x, y, z, o),
    flush() {
      for (const [k, list] of bag) {
        const [color, glow] = k.split('|');
        const mesh = new THREE.Mesh(mergeGeometries(list),
          new THREE.MeshLambertMaterial({
            color, emissive: color, emissiveIntensity: +glow, flatShading: true,
          }));
        mesh.castShadow = shadow; mesh.receiveShadow = true;
        group.add(mesh);
      }
      bag.clear();
    },
  };
  return api;
}

export function createDungeons(scene, {
  hero, hud, eggs, combat, dragon, move, riding, view, world, adventure,
  atmosphere = null,
}) {
  const state = eggs.state;
  if (!state.world) state.world = { dungeons: {} };
  if (!state.world.dungeons) state.world.dungeons = {};
  const W = state.world;
  const colliders = world.colliders;
  const flames = []; // {mesh, phase, dungeonId|null}
  const saveEntry = (def) => {
    if (!W.dungeons[def.id] || typeof W.dungeons[def.id] !== 'object')
      W.dungeons[def.id] = { completed: false, solved: false, chestOpened: false };
    return W.dungeons[def.id];
  };

  // ------------------------------------------------------------ DOM / UI
  const prompt = document.createElement('div');
  prompt.className = 'box'; prompt.id = 'dungeonprompt'; prompt.hidden = true;
  document.body.append(prompt);
  const tracker = document.createElement('div');
  tracker.className = 'box'; tracker.id = 'dungeontracker'; tracker.hidden = true;
  document.body.append(tracker);
  const fade = document.createElement('div');
  fade.id = 'dungeonfade'; document.body.append(fade);

  // ------------------------------------------------------- entrance build
  // Local space: door opening centred at origin facing +z (outward),
  // facade extends to -z, stairs/platform toward +z.
  function buildEntrance(def) {
    const P = def.palette;
    const group = new THREE.Group();
    group.name = 'dungeon-entrance-' + def.id;
    const bag = makeBag(group);
    const W2 = 17, H = 26; // gigantic cave mouth: 20 wide x 18 tall opening
    bag.B(P.stone, W2 - 10, H, 3.4, -(10 + (W2 - 10) / 2), H / 2, -1);
    bag.B(P.stone, W2 - 10, H, 3.4, (10 + (W2 - 10) / 2), H / 2, -1);
    bag.B(P.stone, 20, H - 18, 3.4, 0, 18 + (H - 18) / 2, -1);
    // Rocky cave brow + stalactites over the mouth
    for (let i = -3; i <= 3; i++) {
      bag.Cone(P.stoneDark, 1.6, 5 + (i % 2) * 1.6, i * 4.4, H - 1, .6, { n: 7, rx: Math.PI });
      bag.Oct(P.accent, .7, i * 4.4 + 2, 19.5, .8, { glow: 1.1 });
    }
    for (const y of [5, 10, 15, 20, 24]) bag.B(P.stoneDark, W2 * 2 + .6, .7, 3.7, 0, y, -1);
    bag.B(P.trim, W2 * 2 + 2, 1.1, 4.4, 0, H + .5, -1, { glow: .18 });
    for (const s of [-1, 1]) { // corner towers + giant pillars
      bag.Cyl(P.stone, 2.6, 3.1, H + 3, s * (W2 + .8), (H + 3) / 2, -1, { n: 10 });
      bag.Cone(P.stoneDark, 3.6, 5.5, s * (W2 + .8), H + 5.6, -1, { n: 10 });
      bag.Oct(P.accent, .9, s * (W2 + .8), H + 9, -1, { glow: 1.1 });
      bag.B(P.stone, 2.6, 17, 14, s * (W2 - .6), 8.5, -9);
      bag.Cyl(P.stoneDark, 1.5, 1.9, 18, s * 12.5, 9, 4.5, { n: 10 });
      bag.B(P.trim, 3.8, 1, 3.8, s * 12.5, 18.4, 4.5, { glow: .3 });
      // Dragon statue guarding the courtyard (body, neck, head, wings, tail)
      const sx = s * 15.5, sz = 11;
      bag.B(P.stoneDark, 4.6, 1.4, 4.6, sx, .7, sz);
      bag.Sph(P.stone, 2.1, sx, 3.4, sz);
      bag.Cyl(P.stone, .8, 1.2, 4.6, sx - s * .8, 6.4, sz + .8, { n: 8, rz: s * .35 });
      bag.B(P.stone, 1.7, 1.5, 3.2, sx - s * 1.7, 8.9, sz + 1.6);
      bag.Cone(P.trim, .42, 2.4, sx - s * 2.2, 10.2, sz + .4, { rz: s * .7, glow: .4 });
      bag.Sph(P.glow, .3, sx - s * 2.3, 9.2, sz + 2.9, { glow: 1.8 });
      bag.B(P.stoneDark, 5.6, .35, 2.6, sx + s * 2.6, 6.8, sz - 1.2, { rz: -s * .5 });
      bag.Cyl(P.stone, .35, .8, 5.4, sx + s * 1.4, 2.4, sz - 3.2, { n: 7, rx: 1.05 });
      bag.Oct(P.accent, 1.05, s * 9.5, 1.6, 13.5, { glow: 1.2 });
      bag.Oct(P.glow, .7, s * 18.5, 1.1, 5.5, { glow: 1.3 });
    }
    bag.Tor(P.stoneDark, 10.6, 1.05, 0, 17.4, .45, { arc: Math.PI });
    for (const s of [-1, 1]) {
      bag.Cone(P.trim, .85, 4.6, s * 11.6, 21.5, .3, { rz: -s * .85, glow: .25 });
      bag.Sph(P.glow, .55, s * 3.4, 16.4, .9, { glow: 1.7 });
    }
    bag.B(P.stoneDark, 5.6, 1.8, 1, 0, 18.6, .5);
    // Spacious entrance courtyard (landing / takeoff apron)
    bag.B(P.stoneDark, 34, .8, 18, 0, .05, 9);
    bag.B(P.carpet, 12, .18, 17, 0, .52, 9, { glow: .14 });
    for (let i = 0; i < 4; i++)
      bag.B(P.stone, 26 - i * 2, .6, 2.6, 0, -.2 - i * .5, 19.5 + i * 2.4);
    themeProps(bag, def, [
      [-13, 5], [13, 5], [-14, -6], [14, -6], [-11, 15], [11, 15],
    ], 2.1);
    bag.flush();

    // The purple glowing door itself: barred face, teeth, keyhole.
    const doorGroup = new THREE.Group(); group.add(doorGroup);
    const doorMat = new THREE.MeshLambertMaterial({
      color: '#3a1450', emissive: '#7a1fa8', emissiveIntensity: .55, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(P.glow).multiplyScalar(1.55) });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(19.6, 17.8, .7), doorMat);
    slab.position.set(0, 8.9, -.35); slab.castShadow = true; doorGroup.add(slab);
    for (let i = -4; i <= 4; i++) { // glowing vertical bars / teeth
      const bar = new THREE.Mesh(new THREE.BoxGeometry(.7, 13, .3), glowMat);
      bar.position.set(i * 2.1, 8.6, -.02); doorGroup.add(bar);
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(.55, 2.2, 6), glowMat);
      tooth.rotation.x = Math.PI; tooth.position.set(i * 2.1, 15.6, -.02);
      doorGroup.add(tooth);
    }
    const keyhole = new THREE.Mesh(new THREE.CylinderGeometry(.9, .9, .4, 12),
      new THREE.MeshBasicMaterial({ color: '#ffd85a' }));
    keyhole.rotation.x = Math.PI / 2; keyhole.position.set(0, 4.6, .05);
    doorGroup.add(keyhole);
    const keyStem = new THREE.Mesh(new THREE.BoxGeometry(.7, 2.4, .3),
      keyhole.material);
    keyStem.position.set(0, 3.1, .05); doorGroup.add(keyStem);

    // Braziers with animated purple/pink flames
    for (const s of [-1, 1]) {
      const brazier = new THREE.Group(); brazier.position.set(s * 12.5, 0, 8);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(.34, .55, 2.2, 8),
        new THREE.MeshLambertMaterial({ color: P.stoneDark, flatShading: true }));
      post.position.y = 1.1; post.castShadow = true; brazier.add(post);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(.95, .45, .6, 10),
        new THREE.MeshLambertMaterial({ color: '#6a4a2a', flatShading: true }));
      bowl.position.y = 2.45; brazier.add(bowl);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(.58, 1.9, 9),
        new THREE.MeshBasicMaterial({ color: '#ff55e8', transparent: true, opacity: .92 }));
      flame.position.y = 3.6; brazier.add(flame);
      flames.push({ mesh: flame, phase: s * 2.1 + def.index, dungeonId: null });
      group.add(brazier);
    }
    const sign = signMesh('🚪 ' + def.name.toUpperCase(), 17);
    sign.position.set(0, 24.2, .6); group.add(sign);
    const light = new THREE.PointLight(P.glow, 320, 60, 1.8);
    light.position.set(0, 10, 8); group.add(light);
    group.add(glowPoints([0, 9, 1.2, -12.5, 4, 8, 12.5, 4, 8, -15.5, 9, 13, 15.5, 9, 13], P.glow, 8, .7));
    return { group, doorGroup, light };
  }

  // Themed prop clusters (entrances + interiors share the vocabulary).
  function themeProps(bag, def, spots, s = 1) {
    const P = def.palette;
    for (const [x, z] of spots) {
      if (def.id === 'mossy-hollow') {
        bag.Cyl('#e8dcc0', .22 * s, .3 * s, .9 * s, x, .45 * s, z, { n: 7 });
        bag.Cone('#c94a6a', .85 * s, .8 * s, x, 1.15 * s, z, { n: 9 });
        bag.Sph('#57a047', .7 * s, x + .7 * s, .4 * s, z + .3 * s);
        bag.Cone('#3f7d34', .4 * s, 1.8 * s, x - .7 * s, .9 * s, z - .2 * s, { n: 6 });
      } else if (def.id === 'frostfall-crypt') {
        bag.Oct('#a8e6ff', .8 * s, x, 1.1 * s, z, { glow: .55 });
        bag.Cone('#dff2ff', .45 * s, 2.2 * s, x + .7 * s, 1.1 * s, z, { n: 6, glow: .3 });
        bag.Sph('#eef6ff', .75 * s, x - .6 * s, .35 * s, z + .4 * s);
      } else if (def.id === 'ember-forge') {
        bag.Oct('#2a1614', .9 * s, x, .7 * s, z);
        bag.Oct('#ff7a1a', .42 * s, x + .5 * s, .9 * s, z + .2 * s, { glow: 1.2 });
        bag.Cyl('#4a3436', .5 * s, .65 * s, 1.6 * s, x - .8 * s, .8 * s, z, { n: 8 });
      } else if (def.id === 'sunken-tomb') {
        bag.B('#b89a5e', 1.1 * s, 2.6 * s, 1.1 * s, x, 1.3 * s, z);
        bag.Cone('#ffd85a', .8 * s, 1 * s, x, 3.1 * s, z, { n: 4, ry: .78, glow: .3 });
        bag.Sph('#e2c07c', .8 * s, x + .9 * s, .3 * s, z + .4 * s);
      } else { // sky temple
        bag.Oct('#b45cff', .62 * s, x, 1.5 * s, z, { glow: .9 });
        bag.Sph('#ffffff', .85 * s, x + .6 * s, .5 * s, z, { glow: .35 });
        bag.Cyl('#e8e2f4', .3 * s, .4 * s, 2.2 * s, x - .8 * s, 1.1 * s, z, { n: 8 });
        bag.Sph('#ffd27a', .34 * s, x - .8 * s, 2.5 * s, z, { glow: .8 });
      }
    }
  }

  // ------------------------------------------------------- interior build
  // Local space = layout space; group placed at layout origin.
  function buildInterior(def, layout) {
    const P = def.palette;
    const group = new THREE.Group();
    group.name = 'dungeon-interior-' + def.id;
    group.position.set(def.origin.x, layout.floorY, def.origin.z);
    group.visible = false;
    const bag = makeBag(group, { shadow: false });
    const lx = (wx) => wx - def.origin.x;
    const lz = (wz) => wz - def.origin.z;
    const H = layout.ceilingY - layout.floorY;

    // Checker floor tiles + carpet runners down the spine / boss arena
    for (let r = 0; r < 34; r++) for (let c = 0; c < 25; c++) {
      if (!layout.grid[r][c]) continue;
      const x = (c - 12) * CELL, z = (r - 1) * CELL;
      bag.B((c + r) % 2 ? P.floorA : P.floorB, CELL - .07, .24, CELL - .07, x, -.12, z);
    }
    const rectCenter = (name) => {
      const [c0, r0, w, h] = layout.rects[name];
      const r = { c0, r0, c1: c0 + w - 1, r1: r0 + h - 1, w, h };
      return { x: (c0 + (w - 1) / 2 - 12) * CELL, z: (r0 + (h - 1) / 2 - 1) * CELL, r };
    };
    for (const name of ['entryCorr', 'central', 'bossCorr', 'boss']) {
      const { x, z, r } = rectCenter(name);
      bag.B(P.carpet, r.w * CELL * .52, .1, r.h * CELL * .96,
        x, .05, z, { glow: .12 });
    }
    // Boss arena ritual ring
    const bossC = rectCenter('boss');
    bag.Tor(P.accent, 16, .3, bossC.x, .12, bossC.z, { rx: Math.PI / 2, glow: .8 });
    bag.Tor(P.glow, 11.5, .2, bossC.x, .12, bossC.z, { rx: Math.PI / 2, glow: 1 });
    const arenaC = rectCenter('central');
    bag.Tor(P.accent, 13, .26, arenaC.x, .12, arenaC.z, { rx: Math.PI / 2, glow: .7 });

    // Walls with stone courses, base + crown trim
    for (const w of layout.walls) {
      const x1 = lx(w.x1), z1 = lz(w.z1), x2 = lx(w.x2), z2 = lz(w.z2);
      const len = Math.hypot(x2 - x1, z2 - z1) + .9;
      const horiz = Math.abs(z2 - z1) < .01;
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      bag.B(P.stone, horiz ? len : .9, H, horiz ? .9 : len, cx, H / 2, cz);
      bag.B(P.stoneDark, horiz ? len : 1.12, 1.1, horiz ? 1.12 : len, cx, .55, cz);
      bag.B(P.trim, horiz ? len : 1.15, .55, horiz ? 1.15 : len, cx, H - .9, cz, { glow: .15 });
      for (const y of [6, 12, 18, 24])
        bag.B(P.stoneDark, horiz ? len : 1.02, .3, horiz ? 1.02 : len, cx, y, cz);
    }
    // Ceiling slab + beams + hanging themed dressing
    bag.B(P.stoneDark, 168, 1.6, 248, 0, H + .8, 96);
    for (let z = -18; z <= 210; z += 18)
      bag.B(P.stoneDark, 156, 1.2, 1.8, 0, H - .6, z);
    let seed = def.index * 77 + 13;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 90; i++) {
      const c = 1 + Math.floor(rnd() * 23), r = 1 + Math.floor(rnd() * 32);
      if (!layout.grid[r][c]) continue;
      const x = (c - 12) * CELL + (rnd() - .5) * 1.6;
      const z = (r - 1) * CELL + (rnd() - .5) * 1.6;
      if (def.id === 'mossy-hollow') {
        bag.Cyl('#3f7d34', .09, .13, 2.6, x, H - 1.3, z, { n: 5 });
        bag.Sph('#57a047', .42, x, H - 2.7, z);
      } else if (def.id === 'frostfall-crypt') {
        bag.Cone('#dff2ff', .3, 2.4, x, H - 1.2, z, { n: 6, rx: Math.PI, glow: .35 });
      } else if (def.id === 'ember-forge') {
        bag.Cyl('#3a2a2a', .07, .07, 2.2, x, H - 1.1, z, { n: 5 });
        bag.Oct('#ff7a1a', .34, x, H - 2.4, z, { glow: 1.1 });
      } else if (def.id === 'sunken-tomb') {
        bag.B(P.carpet, 1.3, 3.1, .14, x, H - 1.9, z, { glow: .1 });
        bag.Oct('#ffd85a', .3, x, H - 2.2, z + .12, { glow: .7 });
      } else {
        bag.Oct('#b45cff', .4, x, H - 2 - rnd(), z, { glow: 1 });
        bag.Sph('#ffffff', .5, x + .7, H - 1.4, z, { glow: .4 });
      }
    }
    // Pillars (blocked cells) with capitals
    for (const [pc, pr] of layout.pillars) {
      const x = (pc - 12) * CELL, z = (pr - 1) * CELL;
      bag.Cyl(P.stone, 2.1, 2.5, H, x, H / 2, z, { n: 10 });
      bag.B(P.trim, 5.4, 1.2, 5.4, x, H - 2, z, { glow: .15 });
      bag.B(P.stoneDark, 5.4, 1.4, 5.4, x, .7, z);
      bag.Oct(P.accent, .8, x, 7, z + 2.4, { glow: 1 });
      colliders.push({ kind: 'circle', x: def.origin.x + x,
        z: def.origin.z + z, r: 2.7, top: layout.ceilingY });
    }
    // Room props: themed clusters at room corners + storage dressing
    const roomNames = ['entry', 'west', 'east', 'central', 'elite', 'boss'];
    for (const name of roomNames) {
      const { r } = rectCenter(name);
      const corners = [
        [(r.c0 - 12) * CELL + 1.2, (r.r0 - 1) * CELL],
        [(r.c1 - 12) * CELL - 1.2, (r.r0 - 1) * CELL],
        [(r.c0 - 12) * CELL + 1.2, (r.r1 - 1) * CELL],
        [(r.c1 - 12) * CELL - 1.2, (r.r1 - 1) * CELL],
      ];
      themeProps(bag, def, corners, 2.2);
      // crates / barrels / sarcophagi along one wall
      const bx = (r.c0 - 12) * CELL + 1.1, bz = ((r.r0 + r.r1) / 2 - 1) * CELL;
      if (def.id === 'frostfall-crypt' || def.id === 'sunken-tomb') {
        bag.B(P.stoneDark, 1.7, 1, 3.2, bx, .5, bz);
        bag.B(P.trim, 1.9, .35, 3.4, bx, 1.15, bz, { glow: .12 });
      } else if (def.id === 'ember-forge') {
        bag.B('#3a2a2a', 2.2, 1, 1.1, bx, .5, bz); // anvil block
        bag.B('#8a8f9a', 1.8, .45, .7, bx, 1.2, bz);
        bag.Cyl('#ff7a1a', .55, .55, .25, bx, 1.55, bz, { n: 10, glow: 1.2 });
      } else {
        bag.B('#7a5a36', 1.5, 1.5, 1.5, bx, .75, bz, { ry: .3 });
        bag.Cyl('#6a4a2a', .62, .62, 1.5, bx + .4, .75, bz + 1.8, { n: 9 });
      }
      colliders.push({ kind: 'circle', x: def.origin.x + bx,
        z: def.origin.z + bz, r: 1.35, top: 1.9 });
    }
    // Boss altar/throne behind the boss spawn
    const bossSpawn = layout.spawns.find((s) => s.boss);
    bag.B(P.stoneDark, 13, 1.6, 6, lx(bossSpawn.x), .8, lz(bossSpawn.z) + 14);
    bag.B(P.stone, 9, 13, 2, lx(bossSpawn.x), 7.5, lz(bossSpawn.z) + 17);
    bag.Oct(P.glow, 2, lx(bossSpawn.x), 16, lz(bossSpawn.z) + 16.4, { glow: 1.5 });
    // V10.2 massive-dungeon dressing: ancient dragon skeleton ribs over
    // the central arena, glowing stream down the spine, waterfalls in
    // side chambers, crystal clusters and carved dragon symbols.
    for (let i = 0; i < 5; i++)
      bag.Tor('#e8dcc0', 9 - Math.abs(i - 2) * 1.1, .42, arenaC.x, 1.2,
        arenaC.z - 16 + i * 8, { arc: Math.PI });
    bag.Cyl('#e8dcc0', .7, .9, 34, arenaC.x, 10.5, arenaC.z, { n: 8, rx: Math.PI / 2 });
    bag.B('#e8dcc0', 3.4, 2.6, 6.5, arenaC.x, 2.2, arenaC.z - 24);
    for (const sd of [-1, 1]) {
      bag.Cone('#e8dcc0', .5, 4.4, arenaC.x + sd * 1.8, 4.6, arenaC.z - 25.5, { rz: -sd * .6 });
      bag.Oct(P.glow, .55, arenaC.x + sd * 1.1, 2.8, arenaC.z - 27.2, { glow: 1.4 });
    }
    const stream = def.id === 'ember-forge' ? '#ff7a1a' : def.id === 'mossy-hollow' ? '#57ffb0' : P.accent;
    bag.B(stream, 2.2, .16, 150, 7.5, .1, 78, { glow: 1.05 });
    bag.B(stream, 2.2, .16, 150, -7.5, .1, 78, { glow: 1.05 });
    for (const name of ['west', 'east']) {
      const { x, z } = rectCenter(name);
      if (['mossy-hollow', 'frostfall-crypt', 'sky-temple'].includes(def.id)) {
        bag.B('#7fd8ff', 5.5, 24, .5, x, 13, z - 19, { glow: .55 });
        bag.Cyl('#bfeaff', 4.2, 5, .7, x, .35, z - 17.4, { n: 14, glow: .5 });
      }
      bag.Oct(P.accent, 1.7, x - 14, 2.4, z + 14, { glow: 1.15 });
      bag.Oct(P.glow, 1.15, x + 14, 1.7, z + 14, { glow: 1.25 });
      bag.Tor(P.trim, 2.6, .3, x, 12, z - 20.4, { glow: .8 }); // carved symbol ring
    }
    bag.flush();

    // Room name signs + per-room point lights + braziers
    const lights = [];
    for (const name of roomNames) {
      const { x, z } = rectCenter(name);
      const sign = signMesh(def.rooms[name], 14);
      sign.position.set(x, H - 4, z - 9);
      group.add(sign);
      const light = new THREE.PointLight(P.light, 900, 85, 1.8);
      light.position.set(x, H - 5, z);
      group.add(light); lights.push(light);
      for (const s of [-1, 1]) {
        const bx = x + s * 11, bz = z + 7;
        if (!layout.grid[Math.round(bz / CELL) + 1]?.[Math.round(bx / CELL) + 12]) continue;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(.3, .5, 2, 8),
          new THREE.MeshLambertMaterial({ color: P.stoneDark, flatShading: true }));
        post.position.set(bx, 1, bz); group.add(post);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(.52, 1.7, 9),
          new THREE.MeshBasicMaterial({ color: P.flame, transparent: true, opacity: .94 }));
        flame.position.set(bx, 2.9, bz); group.add(flame);
        flames.push({ mesh: flame, phase: bx * .7 + bz, dungeonId: def.id });
        colliders.push({ kind: 'circle', x: def.origin.x + bx,
          z: def.origin.z + bz, r: .8, top: 2.2 });
      }
    }
    // Drifting themed motes (spores / frost / embers / sand / stars)
    const motePos = [];
    for (let i = 0; i < 260; i++) {
      const c = 1 + Math.floor(rnd() * 23), r = 1 + Math.floor(rnd() * 32);
      if (!layout.grid[r][c]) continue;
      motePos.push((c - 12) * CELL + (rnd() - .5) * 2.4, 1 + rnd() * 24,
        (r - 1) * CELL + (rnd() - .5) * 2.4);
    }
    group.add(glowPoints(motePos, P.glow, 3.2, .5));

    // Wall + door colliders (world space, shared registry)
    for (const w of layout.walls)
      colliders.push({ seg: true, x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2,
        x: (w.x1 + w.x2) / 2, z: (w.z1 + w.z2) / 2,
        r: .55, top: layout.ceilingY });
    return { group, lights, rectCenter };
  }

  // Interior door leaves (swing) + exit door.
  function buildDoorVisual(def, layout, door) {
    const P = def.palette;
    const group = new THREE.Group();
    group.position.set(door.x - def.origin.x, 0, door.z - def.origin.z);
    group.rotation.y = door.axis === 'x' ? 0 : Math.PI / 2;
    const bag = makeBag(group, { shadow: false });
    // frame
    for (const s of [-1, 1]) bag.B(P.stoneDark, 1.8, 19.5, 2.2, s * 9.8, 9.75, 0);
    bag.B(P.stoneDark, 21.4, 2.2, 2.2, 0, 19.2, 0);
    bag.Oct(door.locked ? '#ff5566' : P.accent, 1.1, 0, 19.2, 1.3, { glow: 1.2 });
    bag.flush();
    const leaves = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 9, 0, 0);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(9, 18, .6),
        new THREE.MeshLambertMaterial({
          color: door.locked ? '#4a1030' : '#3a1450',
          emissive: door.locked ? '#a81f4a' : '#7a1fa8',
          emissiveIntensity: .5, flatShading: true }));
      leaf.position.set(-s * 4.5, 9, 0); leaf.castShadow = true;
      pivot.add(leaf);
      for (let i = 0; i < 3; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(.6, 12, .3),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(P.glow).multiplyScalar(1.4) }));
        bar.position.set(-s * (2 + i * 2.5), 9, .45);
        pivot.add(bar);
      }
      group.add(pivot); leaves.push({ pivot, side: s });
    }
    const sign = signMesh(door.locked ? '☠ BOSS DOOR' : door.name, 12);
    sign.position.set(0, 21.6, 1); group.add(sign);
    const collider = { seg: true, x1: door.seg.x1, z1: door.seg.z1,
      x2: door.seg.x2, z2: door.seg.z2, x: door.x, z: door.z,
      r: .6, top: 18, enabled: true };
    colliders.push(collider);
    return { group, leaves, collider, amount: 0, target: 0 };
  }

  function buildChest(def, layout, chest) {
    const group = new THREE.Group();
    group.position.set(chest.x - def.origin.x, 0, chest.z - def.origin.z);
    group.rotation.y = chest.id === 'main' ? Math.PI : .4;
    const main = chest.id === 'main';
    const body = new THREE.Mesh(new THREE.BoxGeometry(main ? 2.6 : 1.9, 1.1, 1.5),
      new THREE.MeshLambertMaterial({ color: main ? '#5a3a7a' : '#7a5a36', flatShading: true }));
    body.position.y = .55; body.castShadow = true; group.add(body);
    const lidPivot = new THREE.Group(); lidPivot.position.set(0, 1.1, -.75);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(main ? 2.6 : 1.9, .55, 1.5),
      new THREE.MeshLambertMaterial({ color: main ? '#6a4490' : '#8a6a42', flatShading: true }));
    lid.position.set(0, .27, .75); lid.castShadow = true; lidPivot.add(lid);
    group.add(lidPivot);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(main ? .5 : .36),
      new THREE.MeshBasicMaterial({ color: main ? '#ffd85a' : def.palette.glow }));
    gem.position.set(0, 1.85, 0); group.add(gem);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(main ? 2.7 : 2, .22, 1.6),
      new THREE.MeshBasicMaterial({ color: '#e8b94f' }));
    trim.position.y = 1.12; group.add(trim);
    const label = labelSprite(main ? '👑 Main Reward Chest'
      : chest.id === 'elite' ? '⭐ Elite Chest' : '🧰 Treasure Chest',
      main ? '#ffd85a' : '#fff6dd', main ? 4.6 : 3.6);
    label.position.y = 3.1; group.add(label);
    colliders.push({ kind: 'circle', x: chest.x, z: chest.z, r: 1.25, top: 1.7 });
    return { group, lidPivot, gem, label, opened: false, openT: 0 };
  }

  function buildTrapVisual(def, layout, trap) {
    const P = def.palette;
    const group = new THREE.Group();
    group.position.set(trap.x - def.origin.x, 0, trap.z - def.origin.z);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(trap.radius * .8,
      trap.radius * .9, .22, 14),
      new THREE.MeshLambertMaterial({ color: P.stoneDark,
        emissive: P.accent, emissiveIntensity: .12, flatShading: true }));
    plate.position.y = .11; group.add(plate);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(trap.radius * .82, .09, 6, 28),
      new THREE.MeshBasicMaterial({ color: P.accent, transparent: true, opacity: .35 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = .26; group.add(ring);
    const spikes = new THREE.Group();
    if (trap.kind === 'spike') {
      for (let i = 0; i < 7; i++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(.3, 2.3, 6),
          new THREE.MeshLambertMaterial({ color: '#d8c9a0', flatShading: true }));
        const a = i / 7 * Math.PI * 2;
        spike.position.set(i ? Math.cos(a) * 1.3 : 0, .4, i ? Math.sin(a) * 1.3 : 0);
        spikes.add(spike);
      }
    } else {
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(.85, 1.25, 1, 9),
        new THREE.MeshLambertMaterial({ color: P.stoneDark, flatShading: true }));
      vent.position.y = .5; group.add(vent);
      const plume = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.6, 10),
        new THREE.MeshBasicMaterial({ color: P.flame, transparent: true, opacity: 0 }));
      plume.position.y = 3; spikes.add(plume);
    }
    spikes.position.y = trap.kind === 'spike' ? -2 : 0;
    group.add(spikes);
    const trapIcons = { poison: '☠', frost: '❄️', lava: '🔥', spike: '⚔️', lightning: '⚡' };
    const icon = labelSprite(trapIcons[trap.kind] || '⚠️', '#ffffff', 2.2);
    icon.position.y = 2.4; group.add(icon);
    return { group, plate, ring, spikes, icon };
  }

  // ------------------------------------------------------------ assemble
  const dungeons = DUNGEON_DEFS.map((def) => {
    const layout = buildLayout(def);
    const entry = saveEntry(def);
    // Exterior entrance placement
    const ent = buildEntrance(def);
    const yaw = Math.atan2(def.outward[0], def.outward[1]);
    let groundY, parent = scene;
    if (def.id === 'sky-temple') {
      // On the floating island, north edge, facing south over the pad.
      const island = world.islands?.find((i) =>
        Math.abs(i.x - def.x) < 2 && Math.abs(i.z - def.z) < 2)?.g
        || scene.getObjectByName('sky-island');
      parent = island || scene;
      ent.group.scale.setScalar(.72);
      ent.group.position.set(island ? 0 : def.x, island ? 1.62 : def.y + 1.62,
        island ? -5.6 : def.z - 5.6);
      ent.group.rotation.y = 0;
      groundY = def.y + 1.62;
      // Static colliders approximating the bobbing island facade.
      colliders.push({ seg: true, x1: def.x - 5.4, z1: def.z - 5.6,
        x2: def.x + 5.4, z2: def.z - 5.6, x: def.x, z: def.z - 5.6,
        r: .7, top: def.y + 9 });
    } else {
      groundY = heightAt(def.x, def.z);
      ent.group.position.set(def.x, groundY - .25, def.z);
      ent.group.rotation.y = yaw;
      const rot = (lx, lz) => ({
        x: def.x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
        z: def.z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
      });
      const seg = (ax, az, bx, bz, r = .7) => {
        const a = rot(ax, az), b = rot(bx, bz);
        colliders.push({ seg: true, x1: a.x, z1: a.z, x2: b.x, z2: b.z,
          x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, r, top: groundY + 26 });
      };
      seg(-17, -.2, -10, -.2); seg(10, -.2, 17, -.2); // facade sides
      seg(-10, -.2, 10, -.2, .55); // the door itself
      seg(-16.4, -.2, -16.4, -16); seg(16.4, -.2, 16.4, -16); // returns
      seg(-17, -16, 17, -16); // back
      for (const s of [-1, 1]) {
        const b = rot(s * 12.5, 8);
        colliders.push({ kind: 'circle', x: b.x, z: b.z, r: .95, top: groundY + 2.6 });
      }
    }
    parent.add(ent.group);
    const approach = def.id === 'sky-temple'
      ? { x: def.x, y: def.y + 1.75, z: def.z + 2.5 }
      : { x: def.x + def.outward[0] * 24, z: def.z + def.outward[1] * 24,
          y: heightAt(def.x + def.outward[0] * 24, def.z + def.outward[1] * 24) };
    const promptPos = def.id === 'sky-temple'
      ? { x: def.x, y: def.y + 3.4, z: def.z - 2.2 }
      : { x: def.x + def.outward[0] * 13, z: def.z + def.outward[1] * 13,
          y: groundY + 2.2 };

    // Interior + interactables
    const interior = buildInterior(def, layout);
    scene.add(interior.group);
    const doors = {};
    for (const door of layout.doors) {
      const vis = buildDoorVisual(def, layout, door);
      interior.group.add(vis.group);
      doors[door.id] = { def: door, ...vis };
    }
    const chests = {};
    for (const chest of layout.chests) {
      const vis = buildChest(def, layout, chest);
      interior.group.add(vis.group);
      chests[chest.id] = { def: chest, ...vis };
    }

    const trapVisuals = layout.traps.map((trap) => {
      const vis = buildTrapVisual(def, layout, trap);
      interior.group.add(vis.group);
      return { def: trap, ...vis };
    });
    // Exit gates: main gate + central sky shaft + boss sky gate.
    // All glow the same purple so escape routes are recognisable.
    for (const exit of layout.exits) {
      const exitGroup = new THREE.Group();
      exitGroup.position.set(exit.x - def.origin.x, 0, exit.z - def.origin.z - 2.4);
      const exitBag = makeBag(exitGroup, { shadow: false });
      exitBag.B(def.palette.stoneDark, 21, 20.5, 1.6, 0, 10.25, -.6);
      exitBag.B('#3a1450', 17.6, 18, .8, 0, 9, .5, { glow: .4 });
      for (let i = -4; i <= 4; i++)
        exitBag.B(def.palette.glow, .65, 13, .35, i * 2.05, 8.8, 1.05, { glow: 1.4 });
      for (const sd of [-1, 1]) {
        exitBag.Sph(def.palette.glow, .6, sd * 3.2, 15.8, 1.1, { glow: 1.7 });
        exitBag.Cone('#ff55e8', .95, 3.6, sd * 9.4, 6.4, .9, { glow: 1.1 });
        exitBag.Cyl(def.palette.stoneDark, .6, 1, 4.6, sd * 9.4, 2.3, .9, { n: 8 });
        exitBag.Oct(def.palette.accent, .9, sd * 7.6, 19.6, .9, { glow: 1.2 });
      }
      exitBag.flush();
      const exitSign = signMesh('🚪 EXIT — ' + exit.name.toUpperCase(), 15);
      exitSign.position.set(0, 22.4, .8); exitGroup.add(exitSign);
      interior.group.add(exitGroup);
    }

    return { def, layout, entry, ent, groundY, approach, promptPos,
      interior, doors, chests, trapVisuals };
  });
  const byId = Object.fromEntries(dungeons.map((d) => [d.def.id, d]));

  // ------------------------------------------------------------ run state
  let active = null; // current run
  let transition = null;
  let near = null; // {kind, dungeon, ...}
  let statusFx = null; // player poison/burn {t,dps,next,label}
  let dragonStatus = null;
  const drops = []; // {mesh,kind,amount,x,z,t}
  // Stage 12: drop meshes share geometry/materials (no per-drop
  // allocation, nothing to dispose on collect/cleanup).
  const dropAssets = {
    coinGeo: new THREE.CylinderGeometry(.42, .42, .12, 14),
    coinMat: new THREE.MeshBasicMaterial({ color: '#ffd85a' }),
    crystalGeo: new THREE.OctahedronGeometry(.5),
    crystalMat: new THREE.MeshBasicMaterial({ color: '#7ff6ff' }),
    heartGeo: new THREE.SphereGeometry(.42, 12, 9),
    heartMat: new THREE.MeshBasicMaterial({ color: '#ff5a7a' }),
    crossGeo: new THREE.BoxGeometry(.55, .18, .18),
    crossMat: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  };

  const mounted = () => !!riding.mounted;
  const dragonPresent = () => !!dragon.pos;
  const dragonInside = (run) => dragonPresent() &&
    dungeonAt(dragon.pos.x, dragon.pos.z)?.id === run.def.id;

  function makeRun(dg) {
    return {
      dg, def: dg.def, layout: dg.layout,
      doorStates: { 'west-door': false, 'east-door': false, 'elite-door': false, 'boss-door': false },
      encounter: createEncounter(dg.layout.spawns.filter((s) => !s.boss).map((s) => s.id)),
      monsters: [], defeated: 0, totalMonsters: dg.layout.spawns.length,
      eliteDefeated: false, bossDefeated: false,
      bossEngaged: false, room: 'entry', roomToastT: 0,
      traps: dg.layout.traps.map((t, i) => createTrapState(i * 1.3)),
      dragonHp: 0, dragonMaxHp: 0, dragonResting: false,
      companionStuckT: 0, objectiveT: 0, elapsed: 0,
      runId: Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      mainChestOpened: false, bossRewardClaimed: false,
      returnPos: null,
    };
  }

  function resetVisuals(dg, run) {
    for (const [id, door] of Object.entries(dg.doors)) {
      door.amount = 0; door.target = 0; door.collider.enabled = true;
      for (const leaf of door.leaves) leaf.pivot.rotation.y = 0;
      run.doorStates[id] = false;
    }
    for (const [id, chest] of Object.entries(dg.chests)) {
      // Stage 9: chests reset every run — first clear pays in full,
      // replays pay the reduced rate (claim keys prevent dupes).
      const opened = false;
      chest.opened = opened; chest.openT = opened ? 1 : 0;
      chest.lidPivot.rotation.x = opened ? -1.85 : 0;
      chest.gem.visible = !opened;
      chest.label.visible = !opened;
    }
  }

  // Themed procedural overlays on the shared combat models.
  function monsterOverlay(e, def, spawn) {
    const P = def.palette;
    const root = e.model.root;
    const modelParts = [...root.children]; // tint these, not the overlay
    const s = spawn.scale || 1;
    const h = e.displayHeight || 2;
    const bag = makeBag(root, { shadow: false });
    const v = spawn.variant;
    if (v === 'skeleton') {
      for (let i = 0; i < 3; i++)
        bag.Tor('#f2ead2', .62 * s, .09 * s, 0, h * (.48 + i * .13), .12, { rx: .5 });
      bag.Sph('#f7f0da', .42 * s, 0, h * .96, .18);
      bag.Sph('#1a1420', .11 * s, -.16 * s, h * .98, .52 * s);
      bag.Sph('#1a1420', .11 * s, .16 * s, h * .98, .52 * s);
      bag.Sph(P.glow, .07 * s, -.16 * s, h * .98, .6 * s, { glow: 1.6 });
      bag.Sph(P.glow, .07 * s, .16 * s, h * .98, .6 * s, { glow: 1.6 });
    } else if (v === 'poison') {
      for (const [x, y, z] of [[-.5, .75, -.3], [.5, .82, -.25], [0, .95, -.45]])
        bag.Sph('#8dff4a', .34 * s, x * s, h * y, z * s, { glow: .9 });
      bag.Cone('#c94a6a', .8 * s, .55 * s, 0, h * 1.02, 0, { n: 9 });
    } else if (v === 'ice') {
      for (let i = 0; i < 5; i++)
        bag.Cone('#a8e6ff', .22 * s, (1 + (i % 2) * .5) * s,
          (i - 2) * .34 * s, h * (.82 - Math.abs(i - 2) * .06), -.3 * s,
          { n: 5, glow: .6 });
      bag.Oct('#dff2ff', .3 * s, 0, h * 1.08, .1, { glow: .8 });
    } else if (v === 'magma') {
      for (let i = 0; i < 4; i++)
        bag.Oct('#ff7a1a', .26 * s, (i - 1.5) * .42 * s, h * (.6 + (i % 2) * .22),
          .42 * s, { glow: 1.3 });
      bag.Cone('#2a1614', .5 * s, 1.1 * s, -.55 * s, h * .98, 0, { n: 6, rz: .5 });
      bag.Cone('#2a1614', .5 * s, 1.1 * s, .55 * s, h * .98, 0, { n: 6, rz: -.5 });
    } else if (v === 'moss') {
      bag.Sph('#57a047', .62 * s, -.4 * s, h * .88, -.2 * s);
      bag.Sph('#3f7d34', .5 * s, .45 * s, h * .8, -.3 * s);
      bag.Cone('#c94a6a', .45 * s, .45 * s, .2 * s, h * 1.05, .1, { n: 8 });
      bag.Cyl('#8dff4a', .08 * s, .08 * s, 1.1 * s, -.7 * s, h * .6, .2, { n: 5, glow: .5 });
    } else if (v === 'scarab') {
      bag.Sph('#d8a838', .78 * s, 0, h * .72, -.25 * s, { glow: .35 });
      bag.B('#8a6a1a', .14 * s, .5 * s, 1.3 * s, 0, h * .95, -.25 * s);
      for (const sd of [-1, 1])
        bag.B('#ffe9a8', 1.15 * s, .08 * s, .7 * s, sd * .85 * s, h * .88, -.4 * s,
          { rz: sd * .45, glow: .4 });
      bag.Oct('#ffd85a', .3 * s, 0, h * 1.1, .25 * s, { glow: 1 });
    } else if (v === 'abyss') {
      for (let i = 0; i < 6; i++) { // writhing tentacle skirt
        const a = i * Math.PI / 3 + .5, cx = Math.cos(a), cz = Math.sin(a);
        for (let j = 0; j < 4; j++)
          bag.Sph(j === 3 ? '#4dffe0' : '#14566b', (.3 - j * .055) * s,
            cx * (.6 + j * .32) * s, h * (.34 - j * .09), cz * (.6 + j * .32) * s,
            j === 3 ? { glow: 1.2 } : {});
      }
      for (let i = 0; i < 5; i++) // dorsal sail
        bag.Cone('#1fb8a6', .2 * s, (1.3 - Math.abs(i - 2) * .3) * s,
          0, h * (1.02 - i * .11), (-.25 - i * .12) * s, { n: 4, glow: .5 });
      for (const x of [-1, 1]) { // side fins and glowing eyes
        bag.Cone('#1fb8a6', .34 * s, 1.1 * s, x * .7 * s, h * .92, 0, { n: 3, glow: .4 });
        bag.Sph('#eaff5c', .1 * s, x * .2 * s, h * .98, .55 * s, { glow: 1.8 });
      }
    } else if (v === 'sand') {
      for (let i = 0; i < 3; i++)
        bag.Tor('#e2c07c', .66 * s, .13 * s, 0, h * (.5 + i * .16), .08, { rx: .45 });
      bag.Cone('#ffd85a', .55 * s, 1 * s, 0, h * 1.08, 0, { n: 4, ry: .78, glow: .5 });
    } else if (v === 'storm') {
      for (let i = 0; i < 4; i++)
        bag.Oct('#b45cff', .3 * s, (i - 1.5) * .45 * s, h * (1 + (i % 2) * .14),
          -.15 * s, { glow: 1.2 });
      bag.Tor('#ffd27a', .55 * s, .09 * s, 0, h * .78, .3, { glow: .8 });
    }
    if (spawn.elite) { // crown of spikes + gold ring
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        bag.Cone('#ffd85a', .16 * s, .8 * s, Math.cos(a) * .5 * s, h * 1.12,
          Math.sin(a) * .5 * s, { n: 5, glow: .8 });
      }
      bag.Tor('#ffd85a', 1.15 * s, .1 * s, 0, .16, 0, { rx: Math.PI / 2, glow: .9 });
    }
    if (spawn.boss) {
      bag.Tor(P.glow, 2.1 * s, .14 * s, 0, .18, 0, { rx: Math.PI / 2, glow: 1.1 });
      for (const sd of [-1, 1])
        bag.Cone(P.trim, .4 * s, 2.2 * s, sd * .95 * s, h * 1.02, -.2,
          { n: 6, rz: -sd * .7, glow: .5 });
      // Stage 8 unique silhouettes per boss.
      if (def.id === 'mossy-hollow') { // branching antlers + leaf canopy
        for (const sd of [-1, 1]) {
          bag.Cyl('#5a4028', .12 * s, .2 * s, 2.6 * s, sd * .8 * s, h * 1.22, -.2, { n: 6, rz: -sd * .55 });
          bag.Cyl('#5a4028', .08 * s, .13 * s, 1.5 * s, sd * 1.35 * s, h * 1.38, -.2, { n: 6, rz: -sd * 1.05 });
          bag.Sph('#57a047', .55 * s, sd * 1.15 * s, h * 1.3, -.25);
        }
        bag.Sph('#8dff9a', .34 * s, 0, h * .72, .55 * s, { glow: 1.4 }); // heart core
      } else if (def.id === 'frostfall-crypt') { // ice crown + crystal mantle
        for (let i = -2; i <= 2; i++)
          bag.Cone('#dff2ff', .24 * s, (1.6 - Math.abs(i) * .28) * s,
            i * .42 * s, h * 1.18, 0, { n: 5, glow: .8 });
        for (const sd of [-1, 1])
          bag.Oct('#8fe8ff', .5 * s, sd * 1.05 * s, h * .82, -.35 * s, { glow: 1 });
      } else if (def.id === 'ember-forge') { // magma plates + hammer arm
        for (let i = 0; i < 4; i++)
          bag.Oct('#ff7a1a', .4 * s, (i - 1.5) * .55 * s, h * (.62 + (i % 2) * .18), .5 * s, { glow: 1.5 });
        bag.Cyl('#2a1614', .16 * s, .16 * s, 2.4 * s, 1.45 * s, h * .72, .3, { n: 7, rz: .5 });
        bag.B('#4a3436', 1.15 * s, .8 * s, .8 * s, 1.95 * s, h * .98, .3);
        bag.Oct('#ffb02a', .34 * s, 1.95 * s, h * .98, .75 * s, { glow: 1.4 });
      } else if (def.id === 'sunken-tomb') { // pharaoh headdress + scarab
        for (const sd of [-1, 1])
          bag.B('#2b4a9a', .55 * s, 1.7 * s, .9 * s, sd * .72 * s, h * .98, -.1, { rz: sd * .18 });
        bag.B('#ffd85a', 1.5 * s, .34 * s, .95 * s, 0, h * 1.14, 0);
        bag.Sph('#d8a838', .5 * s, 0, h * .74, .55 * s, { glow: .7 });
        bag.Oct('#7ff6ff', .26 * s, 0, h * .8, .95 * s, { glow: 1.2 });
      } else if (def.id === 'sky-temple') { // storm wings + lightning crest
        for (const sd of [-1, 1]) {
          bag.B('#7a6aa8', 2.3 * s, .16 * s, 1.05 * s, sd * 1.55 * s, h * .9, -.45 * s,
            { rz: sd * .42, glow: .35 });
          bag.Oct('#ffe14d', .3 * s, sd * .5 * s, h * 1.16, .1, { glow: 1.5 });
        }
        bag.Tor('#ffe14d', .8 * s, .1 * s, 0, h * 1.05, .2, { glow: 1.2 });
      }
    }
    bag.flush();
    // Tint the base model toward the dungeon theme.
    const tint = new THREE.Color(spawn.tint || P.accent);
    for (const part of modelParts) part.traverse((o) => {
      if (o.isMesh && o.material?.color && !o.material.emissiveIntensity) {
        o.material = o.material.clone();
        o.material.color.lerp(tint, spawn.boss ? .3 : .42);
      }
    });
    // Floating health bar (+ name for elite/boss)
    const bar = new THREE.Group();
    bar.position.y = h + .75;
    const w = spawn.boss ? 3.4 : spawn.elite ? 2.4 : 1.7;
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(w, .22),
      new THREE.MeshBasicMaterial({ color: '#180f26', transparent: true, opacity: .82,
        depthTest: false }));
    bg.renderOrder = 20; bar.add(bg);
    const fg = new THREE.Mesh(new THREE.PlaneGeometry(w - .08, .15),
      new THREE.MeshBasicMaterial({ color: spawn.boss ? '#ff4466'
        : spawn.elite ? '#ffd85a' : '#7dff9a', depthTest: false }));
    fg.position.z = .012; fg.renderOrder = 21; bar.add(fg);
    if (spawn.elite || spawn.boss) {
      const name = labelSprite((spawn.boss ? '☠ ' : '⭐ ') + spawn.displayName,
        spawn.boss ? '#ff9ab0' : '#ffd85a', spawn.boss ? 5.4 : 4.2);
      name.position.y = .55; bar.add(name);
    }
    root.add(bar);
    // Defend shield ring
    const shield = new THREE.Mesh(new THREE.TorusGeometry(1.25 * s, .1 * s, 8, 26),
      new THREE.MeshBasicMaterial({ color: '#7ff6ff', transparent: true, opacity: .85 }));
    shield.rotation.x = Math.PI / 2; shield.position.y = h * .5;
    shield.visible = false; root.add(shield);
    return { bar, fg, fgW: w - .08, shield,
      extras: root.children.filter((c) => !modelParts.includes(c)) };
  }

  function patrolPoints(run, spawn) {
    const pts = [{ x: spawn.x, z: spawn.z }];
    for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9], [6, 6], [-6, -6]]) {
      const p = { x: spawn.x + dx, z: spawn.z + dz };
      if (nearestWalkable(run.layout, p, run.doorStates) &&
          Math.hypot(nearestWalkable(run.layout, p, run.doorStates).x - p.x,
            nearestWalkable(run.layout, p, run.doorStates).z - p.z) < 1 &&
          hasLineOfSight(run.layout, spawn, p, run.doorStates)) pts.push(p);
    }
    return pts;
  }

  function spawnMonsters(run, bossWave = false) {
    const { def, layout } = run;
    for (const spawn of layout.spawns.slice(0, MAX_DUNGEON_ENEMIES)) {
      if (!!spawn.boss !== bossWave) continue;
      const base = spawn.boss ? null : DUNGEON_MONSTERS[spawn.kind];
      const stats = spawn.boss ? bossStats(def)
        : spawn.elite ? eliteStats(base) : { ...base };
      spawn.model = stats.model || base?.model || def.boss.model;
      spawn.displayName = spawn.boss ? def.boss.name
        : spawn.elite ? `Elite ${base.name}` : base.name;
      spawn.scale = stats.scale ?? 1;
      spawn.variant = stats.overlay || base?.overlay;
      const ai = createDungeonAI(stats, { x: spawn.x, z: spawn.z }, {
        patrolPoints: patrolPoints(run, spawn),
        leash: spawn.boss ? 62 : 54,
        boss: spawn.boss,
      });
      const bossDesign = spawn.boss ? bossDesignFor(def) : null;
      const ctx = {
        defId: def.id, layout, doorStates: run.doorStates, active: true,
        elite: !!spawn.elite, boss: !!spawn.boss,
        bossDesign,
        bossBrain: bossDesign ? createBossBrain(bossDesign,
          { staggerThreshold: stats.staggerThreshold }) : null,
        projectileColor: bossDesign?.color || def.palette.glow,
        onBossStatus: (status, targetKind) => applyBossStatus(run, status, targetKind),
        onBossSummon: (bossEnemy) => summonMinions(run, bossEnemy),
        getDragonTarget: () => {
          if (!dragonInside(run) || mounted() || run.dragonResting) return null;
          return { kind: 'dragon', x: dragon.pos.x, z: dragon.pos.z,
            y: dragon.pos.y, alive: run.dragonHp > 0, present: true };
        },
        hurtDragon: (amount, from) => hurtDragon(run, amount, from),
        onDefeat: (e) => onMonsterDefeat(run, e, spawn),
        onDamaged: (e) => { if (spawn.boss) run.bossEngaged = true; },
        onAttackHit: (e, targetKind) => applyMonsterRider(run, e, spawn, targetKind),
        onEvent: (e, ev) => {
          if (spawn.boss && (ev === 'detected' || ev.startsWith('boss-')))
            run.bossEngaged = true;
          if (ev === 'boss-intro') run.bossEngaged = true;
          if (ev === 'boss-phase') updateTracker(run);
        },
        onFrame: (e) => {
          const ui = e.dungeonUi; if (!ui) return;
          const frac = Math.max(0, e.ai.hp / e.ai.maxHp);
          ui.fg.scale.x = Math.max(.001, frac);
          ui.fg.position.x = -(1 - frac) * ui.fgW / 2;
          ui.bar.visible = e.ai.state !== 'defeated' &&
            (frac < 1 || e.ai.state === 'chase' || e.ai.state === 'windup' ||
             spawn.elite || spawn.boss);
          ui.shield.visible = !!e.ai.defending;
          if (ui.shield.visible) ui.shield.rotation.z += .06;
          // Billboard the bar toward the camera.
          ui.bar.rotation.y = Math.atan2(view.cam.position.x - e.pos.x,
            view.cam.position.z - e.pos.z) - e.yaw;
        },
      };
      const e = combat.registerEnemy(spawn.model, spawn.x, spawn.z, {
        type: stats, ai, y: layout.floorY, scale: spawn.scale,
        displayName: spawn.displayName, dungeon: ctx, isBoss: !!spawn.boss,
        color: spawn.boss ? (bossDesign?.color || def.palette.glow)
          : spawn.elite ? def.palette.glow : null,
      });
      e.yaw = Math.PI; // face the entry side
      e.dungeonUi = monsterOverlay(e, def, spawn);
      e.dungeonSpawn = spawn;
      run.monsters.push(e);
    }
  }

  function clearMonsters(run) {
    for (const e of run.monsters) {
      e.dungeon.active = false;
      // Overlay + health bar are not owned by the model: free them here.
      for (const part of e.dungeonUi?.extras || []) part.traverse((o) => {
        if (!o.isSprite) o.geometry?.dispose();
        o.material?.map?.dispose(); o.material?.dispose?.();
      });
      combat.removeEnemy(e);
    }
    run.monsters = [];
    for (const d of drops) scene.remove(d.mesh);
    drops.length = 0;
  }

  function spawnDrops(run, e, spawn) {
    const stats = e.type;
    const rolled = rollDrops(stats, Math.random,
      { elite: spawn.elite, boss: spawn.boss });
    for (const drop of rolled) {
      const a = Math.random() * Math.PI * 2, r = .8 + Math.random() * 2.2;
      const x = e.pos.x + Math.cos(a) * r, z = e.pos.z + Math.sin(a) * r;
      const cell = nearestWalkable(run.layout, { x, z }, run.doorStates);
      const px = cell ? cell.x : e.pos.x, pz = cell ? cell.z : e.pos.z;
      let mesh;
      if (drop.kind === 'coins') {
        mesh = new THREE.Mesh(dropAssets.coinGeo, dropAssets.coinMat);
        mesh.rotation.x = Math.PI / 2.4;
      } else if (drop.kind === 'crystal') {
        mesh = new THREE.Mesh(dropAssets.crystalGeo, dropAssets.crystalMat);
      } else {
        mesh = new THREE.Group();
        const heart = new THREE.Mesh(dropAssets.heartGeo, dropAssets.heartMat);
        heart.scale.y = 1.15; mesh.add(heart);
        const cross = new THREE.Mesh(dropAssets.crossGeo, dropAssets.crossMat);
        cross.position.z = .34; mesh.add(cross);
      }
      mesh.position.set(px, run.layout.floorY + 1, pz);
      scene.add(mesh);
      drops.push({ mesh, kind: drop.kind, amount: drop.amount, x: px, z: pz,
        t: Math.random() * 6 });
    }
  }

  function hurtDragon(run, amount, from) {
    if (mounted() || run.dragonResting || !dragonInside(run)) return;
    run.dragonHp = Math.max(0, run.dragonHp - amount);
    hud.toast(`🐉 Your dragon is hurt! (${Math.ceil(run.dragonHp)}/${run.dragonMaxHp})`,
      1800, 'warning');
    if (run.dragonHp <= 0) {
      // Dungeon-local HP: the dragon retreats to the entry hall to rest
      // rather than dying; it rejoins once you return near the entrance.
      run.dragonResting = true;
      run.dragonHp = Math.round(run.dragonMaxHp * .35);
      dragon.pos.set(run.layout.dragonEntry.x, run.layout.floorY,
        run.layout.dragonEntry.z);
      hud.toast('🐉 Your dragon retreats to the entrance to rest. ' +
        'Return there to regroup.', 4200, 'warning');
    }
    updateTracker(run);
  }

  function applyMonsterRider(run, e, spawn, targetKind) {
    const st = e.type;
    if (targetKind === 'player') {
      if (st.poison) { statusFx = { t: 4, dps: 2.2, next: .8, label: '☠ Poisoned' };
        hud.toast('☠ Poisoned!', 2000, 'warning'); }
      else if (st.burn) { statusFx = { t: 3.5, dps: 3, next: .8, label: '🔥 Burning' };
        hud.toast('🔥 Burning!', 2000, 'warning'); }
      else if (st.slow) hud.toast('❄️ Frost slows you!', 1600, 'warning');
      else if (st.stun) hud.toast('💫 Stunned by the blow!', 1600, 'warning');
    } else if (st.poison || st.burn) {
      dragonStatus = { t: 4, dps: st.poison ? 2.2 : 3, next: .8 };
    }
  }

  function applyBossStatus(run, status, targetKind) {
    if (targetKind === 'player') {
      if (status === 'poison') { statusFx = { t: 4, dps: 2.4, next: .8, label: '☠ Poisoned' };
        hud.toast('☠ Poisoned by the boss!', 2200, 'warning'); }
      else if (status === 'burn') { statusFx = { t: 3.5, dps: 3.2, next: .8, label: '🔥 Burning' };
        hud.toast('🔥 Burning!', 2000, 'warning'); }
      else if (status === 'freeze') hud.toast('❄️ Frozen slow! Roll to break free.', 2000, 'warning');
      else if (status === 'stun') hud.toast('💫 Stunned by lightning!', 1800, 'warning');
      else if (status === 'weaken') hud.toast('🌑 Weakened — your blows land softer.', 2400, 'warning');
      else if (status === 'root') hud.toast('🌿 Rooted! Roll to tear free.', 2000, 'warning');
    } else if (status === 'poison' || status === 'burn') {
      dragonStatus = { t: 4, dps: status === 'poison' ? 2.4 : 3.2, next: .8 };
    }
  }
  function summonMinions(run, bossEnemy) {
    let summoned = 0;
    for (const m of run.monsters) {
      if (summoned >= 2) break;
      if (m.dungeonSpawn?.boss || m.ai.state !== 'defeated') continue;
      m.ai.reset(); m.defeatT = 0; m.status = {}; m.model.setDissolve(0);
      m.model.root.visible = true; m.engaged = false;
      const a = Math.random() * Math.PI * 2;
      const spot = { x: bossEnemy.pos.x + Math.cos(a) * 7, z: bossEnemy.pos.z + Math.sin(a) * 7 };
      const cell = nearestWalkable(run.layout, spot, run.doorStates);
      m.pos.set(cell ? cell.x : spot.x, run.layout.floorY, cell ? cell.z : spot.z);
      m.ai.forceState('chase');
      m.dungeonSpawn.revived = true; // no double objective/reward farming
      summoned++;
    }
    return summoned;
  }

  function onMonsterDefeat(run, e, spawn) {
    if (!spawn.revived) {
      run.defeated++;
      combat.grant({ xp: e.type.xp }, `${spawn.displayName} defeated`);
      spawnDrops(run, e, spawn);
    }
    spawn.revived = false;
    if (!spawn.boss && run.encounter.kill(spawn.id))
      hud.toast('⚔ All monsters defeated! The ground shakes…', 3000, 'warning');
    if (spawn.elite) {
      run.eliteDefeated = true;
      hud.toast(`⭐ Elite guardian defeated! The vault chest is yours.`, 3600);
    }
    if (spawn.boss) {
      run.bossDefeated = true;
      run.encounter.bossDefeated();
      run.bossEngaged = false;
      const dg = run.dg;
      const firstQuestClear = !dg.entry.completed;
      // Stage 9: boss reward — first clear full + unique dragon item,
      // replays reduced; claim key makes double-payment impossible.
      const firstReward = !dg.entry.bossRewardClaimed;
      if (!run.bossRewardClaimed) {
        run.bossRewardClaimed = true;
        combat.claimDungeonReward(run.def, 'boss', firstReward,
          firstReward ? `${run.def.id}:boss:first`
            : `${run.def.id}:boss:replay:${run.runId}`);
        dg.entry.bossRewardClaimed = true;
      }
      dg.entry.bossDefeated = true;
      dg.entry.completed = true;
      dg.entry.clears = (dg.entry.clears || 0) + 1;
      eggs.persist();
      if (firstQuestClear) adventure.fireEvent('dungeon:' + run.def.id);
      hud.toast(`☠ ${spawn.displayName} defeated! ` +
        `${run.def.boss.name.split(',')[0]} falls. Claim the 👑 Main Reward Chest, then exit.`, 5600);
    }
    updateTracker(run);
  }

  // ---------------------------------------------------------- objective UI
  function objectiveState(run) {
    const dg = run.dg;
    return {
      monstersDefeated: run.defeated, monstersTotal: run.totalMonsters,
      elitesDefeated: run.eliteDefeated ? 1 : 0, elitesTotal: 1,
      bossDefeated: run.bossDefeated,
      mainChestOpened: !!run.mainChestOpened,
    };
  }
  function updateTracker(run) {
    if (!run) { tracker.hidden = true; return; }
    const obj = dungeonObjectives(run.def, objectiveState(run));
    const boss = run.monsters.find((e) => e.dungeonSpawn?.boss);
    const bossFrac = boss ? Math.max(0, boss.ai.hp / boss.ai.maxHp) : 0;
    const showBoss = boss && run.bossEngaged && !run.bossDefeated;
    const dragonLine = run.dragonMaxHp > 0
      ? `<div class="dg-dragon">🐉 Dragon HP
           <span class="dg-bar"><span style="width:${Math.max(0, run.dragonHp / run.dragonMaxHp * 100)}%"></span></span>
           ${Math.ceil(run.dragonHp)}/${run.dragonMaxHp}${run.dragonResting ? ' · resting at entrance' : ''}</div>`
      : '';
    tracker.innerHTML =
      `<div class="dg-title">🚪 ${run.def.name} <span>${run.def.rooms[run.room] || ''}</span></div>` +
      obj.lines.map((l) =>
        `<div class="dg-line${l.done ? ' done' : ''}">${l.done ? '✓' : '○'} ${l.label}` +
        (l.count > 1 ? ` (${l.current}/${l.count})` : '') + '</div>').join('') +
      dragonLine +
      (showBoss
        ? `<div class="dg-boss">☠ ${run.def.boss.name} · Phase ${boss.phase || 1}${boss.dungeonEnraged ? ' · ENRAGED' : ''}
             <span class="dg-bar boss"><span style="width:${bossFrac * 100}%"></span></span>
             ${Math.ceil(boss.ai.hp)}/${boss.ai.maxHp}</div>`
        : '') +
      `<div class="dg-next">➤ ${obj.next.label}</div>`;
    tracker.hidden = false;
  }

  // ------------------------------------------------------------ enter/exit
  function placeDragonInside(run) {
    const p = run.layout.dragonEntry;
    dragon.pos.set(p.x, run.layout.floorY, p.z);
    dragon.yaw = 0;
  }
  function beginTransition(midpoint, done) {
    transition = { t: 0, midpoint, done, swapped: false,
      heroFrom: hero.root.position.clone(),
      dragonFrom: dragonPresent() ? dragon.pos.clone() : null };
    fade.classList.add('on');
  }
  function enter(dg) {
    if (active || transition) return false;
    if (mounted() && riding.flight?.mode !== 'mounted') {
      hud.toast('🛬 Land first, then ride through the door.', 2600, 'warning');
      return false;
    }
    const run = makeRun(dg);
    run.returnPos = {
      hero: hero.root.position.clone(), heroYaw: hero.root.rotation.y,
      approach: { ...dg.approach }, outward: [...dg.def.outward],
    };
    const bringDragon = mounted() || dragon.friend;
    beginTransition(() => {
      active = run;
      resetVisuals(dg, run);
      dg.interior.group.visible = true;
      atmosphere?.setIndoor(true);
      const e = run.layout.entry;
      hero.root.position.set(e.x, run.layout.floorY, e.z);
      hero.root.rotation.y = 0; // facing deeper (+z)
      if (bringDragon && dragonPresent()) placeDragonInside(run);
      run.dragonMaxHp = bringDragon
        ? Math.round((220 + (dragon.info?.level || 1) * 22) *
            (combat.equipmentStats?.dragonHpMul || 1)) : 0;
      run.dragonHp = run.dragonMaxHp;
      spawnMonsters(run);
      dg.entry.entered = true;
      eggs.persist();
      view.setView(Math.PI, .3, mounted() ? 15 : 10.5);
      updateTracker(run);
      hud.toast(`🚪 ${dg.def.name} — ${dg.def.blurb}`, 4600);
      hud.toast(`⚔ Defeat all ${run.encounter.total} monsters to draw out the boss.`, 5200);
    });
    return true;
  }
  function cleanupRun(run, { bringDragonTo = null } = {}) {
    combat.clearBossEngagement?.();
    clearMonsters(run);
    run.dg.interior.group.visible = false;
    atmosphere?.setIndoor(false);
    tracker.hidden = true;
    statusFx = null; dragonStatus = null;
    if (bringDragonTo && dragonInside(run)) {
      dragon.pos.set(bringDragonTo.x + 4, bringDragonTo.y, bringDragonTo.z + 3);
      dragon.yaw = Math.atan2(dgOutwardX(run), dgOutwardZ(run));
    }
    if (active === run) active = null;
  }
  const dgOutwardX = (run) => run.def.outward[0];
  const dgOutwardZ = (run) => run.def.outward[1];
  function exitDungeon() {
    if (!active || transition) return false;
    const run = active, dg = run.dg;
    const a = dg.approach;
    beginTransition(() => {
      hero.root.position.set(a.x, a.y, a.z);
      hero.root.rotation.y = Math.atan2(dg.def.outward[0], dg.def.outward[1]);
      cleanupRun(run, { bringDragonTo: a });
      if (dragonPresent() && !mounted())
        dragon.pos.set(a.x + dg.def.outward[1] * 5, a.y, a.z - dg.def.outward[0] * 5);
      view.setView(Math.atan2(-dg.def.outward[0], -dg.def.outward[1]), .3,
        mounted() ? 15 : 10.5);
      hud.toast(`🌤️ You leave ${dg.def.name}.`, 3000);
    });
    return true;
  }
  // Player fainted inside: wake at the entrance, run resets.
  combat.setDeathHandler(() => {
    if (!active) return false;
    const run = active, a = run.dg.approach;
    hero.root.position.set(a.x, a.y, a.z);
    cleanupRun(run, { bringDragonTo: a });
    hud.toast(`💀 You wake outside ${run.def.name}. The dungeon resets…`, 4600, 'warning');
    return true;
  });

  // ------------------------------------------------------------- interact
  function toggleDoor(run, id) {
    const dg = run.dg, door = dg.doors[id];
    if (door.def.locked && run.encounter.state === 'waves') {
      hud.toast(`🔒 Sealed. ${run.encounter.remaining} monsters remain.`, 3000, 'warning');
      return;
    }
    if (door.target === 1) { // closing: don't crush anyone in the doorway
      const inWay = [hero.root.position, dragon.pos].some((p) => p &&
        Math.hypot(p.x - door.def.x, p.z - door.def.z) < 9.5);
      if (inWay) { hud.toast('🚪 Someone is standing in the doorway!', 2200, 'warning'); return; }
    }
    door.target = door.target === 1 ? 0 : 1;
    hud.toast(`${door.target ? '🚪' : '🔒'} ${door.def.name} ${door.target ? 'opens' : 'closes'}.`, 1800);
  }
  function openChest(run, id) {
    const dg = run.dg, chest = dg.chests[id];
    if (chest.opened) return;
    if (id === 'main' && !run.bossDefeated) {
      hud.toast(`🔒 Sealed by ${run.def.boss.name}. Defeat the boss in this run first!`, 3400, 'warning');
      return;
    }
    chest.opened = true;
    // Stage 9 rewards: first clear full + uniques, replay reduced.
    // Claim keys are saved with the loot, so nothing can pay twice.
    if (id === 'main') {
      run.mainChestOpened = true;
      const first = !dg.entry.firstClearClaimed;
      combat.claimDungeonReward(run.def, 'mainChest', first,
        first ? `${run.def.id}:main:first`
          : `${run.def.id}:main:replay:${run.runId}`);
      dg.entry.firstClearClaimed = true;
      dg.entry.chestOpened = true;
      dg.entry.completed = true;
      hud.toast(`👑 ${run.def.name} ${first ? 'cleared' : 'replay cleared'}! ` +
        `Check Inventory (I) for new equipment.`, 5200);
    } else {
      const first = !(dg.entry.sideChests || []).includes(id);
      combat.claimDungeonReward(run.def,
        id === 'elite' ? 'eliteChest' : 'sideChest', first,
        first ? `${run.def.id}:chest-${id}:first`
          : `${run.def.id}:chest-${id}:replay:${run.runId}`);
      dg.entry.sideChests = [...new Set([...(dg.entry.sideChests || []), id])];
    }
    eggs.persist();
    adventure.fireEvent('treasure:any');
    updateTracker(run);
  }
  function interact() {
    if (transition || !near) return;
    if (near.kind === 'entrance') enter(near.dungeon);
    else if (!active) return;
    else if (near.kind === 'exit') exitDungeon();
    else if (near.kind === 'door') toggleDoor(active, near.id); else if (near.kind === 'chest') {
      if (mounted()) hud.toast('🐉 Dismount to open the chest.', 2400, 'warning');
      else openChest(active, near.id);
    }
  }
  const onKey = (ev) => {
    if (ev.code === 'KeyG' && !ev.repeat) interact();
  };
  addEventListener('keydown', onKey);

  // ---------------------------------------------------------------- update
  function findNear() {
    const p = hero.root.position;
    if (!active) {
      let best = null, bestD = mounted() ? 18 : 12;
      for (const dg of dungeons) {
        const d = Math.hypot(p.x - dg.promptPos.x, p.z - dg.promptPos.z);
        if (d < bestD && Math.abs(p.y - dg.promptPos.y) < 8) {
          bestD = d; best = { kind: 'entrance', dungeon: dg, dist: d };
        }
      }
      return best;
    }
    const run = active, dg = run.dg;
    const candidates = [];
    const add = (kind, id, x, z, range) => {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < range) candidates.push({ kind, id, dist: d, score: d / range });
    };
    for (const ex of run.layout.exits)
      add('exit', ex.id, ex.x, ex.z, mounted() ? 16 : 10);
    for (const door of Object.values(dg.doors))
      add('door', door.def.id, door.def.x, door.def.z, mounted() ? 10.5 : 7);
    for (const chest of Object.values(dg.chests))
      if (!chest.opened) add('chest', chest.def.id, chest.def.x, chest.def.z, 4.6);
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0] || null;
  }
  function promptText() {
    if (!near) return '';
    if (near.kind === 'entrance') {
      const dg = near.dungeon;
      const done = dg.entry.completed ? ' ✓ cleared' : '';
      if (mounted() && riding.flight?.mode !== 'mounted')
        return `🛬 Land to enter ${dg.def.name}`;
      return `🚪 <b>G</b> — ${mounted() ? 'Ride into' : 'Enter'} ${dg.def.name}${done}` +
        `<br><span>${dg.def.region} · ${dg.def.blurb}</span>`;
    }
    const run = active;
    if (near.kind === 'exit')
      return `🚪 <b>G</b> — ${mounted() ? 'Fly out of' : 'Leave'} ${run.def.name} (exit gate)`;
    if (near.kind === 'door') {
      const door = run.dg.doors[near.id];
      if (door.def.locked && run.encounter.state === 'waves')
        return `🔒 Boss Door — ${run.encounter.remaining} monsters remain`;
      return `🚪 <b>G</b> — ${door.target ? 'Close' : 'Open'} ${door.def.name}`;
    }
    if (near.kind === 'chest') {
      if (near.id === 'main' && !run.bossDefeated)
        return `👑 Main Reward Chest — sealed by ${run.def.boss.name}`;
      return `🧰 <b>G</b> — Open ${near.id === 'main' ? 'Main Reward Chest'
        : near.id === 'elite' ? 'Elite Chest' : 'Treasure Chest'}` +
        (mounted() ? ' (dismount first)' : '');
    }
    return '';
  }

  function updateTraps(run, dt, motion) {
    const p = hero.root.position;
    run.dg.trapVisuals.forEach((vis, i) => {
      const trap = vis.def, st = run.traps[i];
      const fired = stepTrap(st, dt);
      const tele = st.phase === 'telegraph', act = trapDangerous(st);
      vis.ring.material.opacity = tele ? .55 + Math.sin(performance.now() / 70) * .35
        : act ? .95 : .3;
      vis.ring.scale.setScalar(tele ? 1 + (1 - st.t / .9) * .25 : 1);
      vis.plate.material.emissiveIntensity = tele ? .8 : act ? 1.2 : .12;
      if (trap.kind === 'spike') {
        const target = act ? 0 : -2;
        vis.spikes.position.y += (target - vis.spikes.position.y) * Math.min(1, dt * 14);
      } else {
        const plume = vis.spikes.children[0];
        if (plume) plume.material.opacity = act ? .75 : Math.max(0, plume.material.opacity - dt * 2);
      }
      vis.icon.material.opacity = tele || act ? 1 : .55;
      if (!fired) return;
      // One hit per activation per target, grounded + line of sight only.
      const hit = (x, z, y) => Math.hypot(x - trap.x, z - trap.z) < trap.radius + .7 &&
        y < run.layout.floorY + 2.4 &&
        hasLineOfSight(run.layout, trap, { x, z }, run.doorStates);
      if (hit(p.x, p.z, p.y) && !motion?.rolling) {
        combat.hurtPlayer(trap.damage, new THREE.Vector3(trap.x, p.y, trap.z),
          { bypassCooldown: true });
        hud.toast(`⚠️ ${trap.name}! -${trap.damage} HP`, 2200, 'warning');
        if (trap.kind === 'poison')
          statusFx = { t: 4, dps: 2, next: .8, label: '☠ Poisoned' };
        if (trap.kind === 'lava')
          statusFx = { t: 3.5, dps: 2.8, next: .8, label: '🔥 Burning' };
        if (trap.kind === 'frost') hud.toast('❄️ Frost numbs your legs!', 1800, 'warning');
        if (trap.kind === 'lightning') hud.toast('💫 The storm rune staggers you!', 1800, 'warning');
      }
      if (dragonInside(run) && !mounted() && !run.dragonResting &&
          hit(dragon.pos.x, dragon.pos.z, dragon.pos.y)) {
        hurtDragon(run, trap.damage, null);
        hud.toast(`⚠️ ${trap.name} hits your dragon!`, 2200, 'warning');
      }
    });
  }

  function updateDrops(dt, t) {
    const p = hero.root.position;
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.t += dt;
      const dist = Math.hypot(p.x - d.x, p.z - d.z);
      if (dist < 4 && active) { // magnet toward the hero
        const pull = Math.min(1, dt * 5);
        d.x += (p.x - d.x) * pull; d.z += (p.z - d.z) * pull;
      }
      d.mesh.position.set(d.x, (active?.layout.floorY ?? p.y) + 1 +
        Math.sin(d.t * 3.2) * .22, d.z);
      d.mesh.rotation.y += dt * 2.6;
      if (dist < 1.35 && active) {
        if (d.kind === 'coins') combat.grant({ coins: d.amount }, 'Coins');
        else if (d.kind === 'crystal') combat.grant({ crystals: d.amount }, 'Crystal');
        else {
          combat.healPlayer(d.amount);
          if (active.dragonMaxHp > 0)
            active.dragonHp = Math.min(active.dragonMaxHp, active.dragonHp + d.amount);
          hud.toast(`💗 +${d.amount} HP${active.dragonMaxHp ? ' (you + dragon)' : ''}`, 2000);
          updateTracker(active);
        }
        scene.remove(d.mesh); drops.splice(i, 1);
      }
    }
  }

  function update(dt, t, motion) {
    // Door transition: pin positions, fade, swap at the midpoint.
    if (transition) {
      transition.t += dt;
      if (!transition.swapped) {
        hero.root.position.copy(transition.heroFrom);
        if (transition.dragonFrom && dragonPresent())
          dragon.pos.copy(transition.dragonFrom);
        if (transition.t >= .34) {
          transition.swapped = true;
          transition.midpoint();
          fade.classList.remove('on');
        }
      } else if (transition.t >= .72) {
        const done = transition.done; transition = null; done?.();
      }
    }
    // External teleport (fast travel / respawn) while inside: tidy up.
    if (active && !transition &&
        dungeonAt(hero.root.position.x, hero.root.position.z)?.id !== active.def.id) {
      const run = active, p = hero.root.position;
      cleanupRun(run, { bringDragonTo: { x: p.x, y: p.y, z: p.z } });
      hud.toast(`🚪 You left ${run.def.name}.`, 2600);
    }

    near = transition ? null : findNear();
    const text = promptText();
    prompt.hidden = !text;
    if (text && prompt.innerHTML !== text) prompt.innerHTML = text;

    // Entrance flames/lights wake when the camera is near.
    for (const dg of dungeons) {
      const camD = Math.hypot(view.cam.position.x - dg.promptPos.x,
        view.cam.position.z - dg.promptPos.z);
      dg.ent.light.visible = camD < 55;
      const pulse = 1 + Math.sin(t * 2.4 + dg.def.index) * .05;
      dg.ent.doorGroup.scale.set(pulse, 1, 1);
    }
    for (const f of flames) {
      const visible = f.dungeonId ? active?.def.id === f.dungeonId
        : Math.hypot(view.cam.position.x - f.mesh.getWorldPosition(tmpV).x,
            view.cam.position.z - tmpV.z) < 70;
      if (!visible) continue;
      const s = 1 + Math.sin(t * 11 + f.phase) * .16 + Math.sin(t * 23 + f.phase) * .07;
      f.mesh.scale.set(2 - s > 0 ? 1 / s : 1, s, 1 / s);
      f.mesh.rotation.y += dt * 3;
    }

    if (!active) return;
    const run = active, dg = run.dg;
    run.elapsed += dt;

    // Doors swing; collider + LOS/path state follow the physical opening.
    for (const [id, door] of Object.entries(dg.doors)) {
      door.amount += Math.sign(door.target - door.amount) *
        Math.min(Math.abs(door.target - door.amount), dt * 1.5);
      const swing = door.amount * 1.85;
      for (const leaf of door.leaves)
        leaf.pivot.rotation.y = -leaf.side * swing;
      door.collider.enabled = door.amount < .4;
      run.doorStates[id] = door.amount > .55;
    }
    // Chests animate.
    for (const chest of Object.values(dg.chests)) {
      if (chest.opened && chest.openT < 1) {
        chest.openT = Math.min(1, chest.openT + dt * 2.2);
        chest.lidPivot.rotation.x = -1.85 * chest.openT;
        chest.gem.visible = chest.openT < .5;
        chest.label.visible = false;
      }
      if (!chest.opened) chest.gem.rotation.y += dt * 2.4;
    }

    updateTraps(run, dt, motion);
    updateDrops(dt, t);

    // Status damage-over-time.
    if (statusFx) {
      statusFx.t -= dt; statusFx.next -= dt;
      if (statusFx.next <= 0 && statusFx.t > 0) {
        statusFx.next = .8;
        combat.hurtPlayer(statusFx.dps * .8, hero.root.position,
          { bypassCooldown: true });
        hud.toast(`${statusFx.label}…`, 1200, 'warning');
      }
      if (statusFx.t <= 0) statusFx = null;
    }
    if (dragonStatus) {
      dragonStatus.t -= dt; dragonStatus.next -= dt;
      if (dragonStatus.next <= 0 && dragonStatus.t > 0) {
        dragonStatus.next = .8;
        hurtDragon(run, dragonStatus.dps * .8, null);
      }
      if (dragonStatus.t <= 0) dragonStatus = null;
    }

    // Boss arrives only after the last monster falls (door opens, intro, then spawn).
    if (run.encounter.state === 'intro') run.dg.doors['boss-door'].target = 1;
    if (run.encounter.step(dt)) {
      spawnMonsters(run, true);
      run.bossEngaged = true;
      hud.toast(`☠ ${run.def.boss.name} has appeared!`, 4200, 'warning');
      updateTracker(run);
    }

    // Room tracking + objective refresh (boss HP bar).
    const cell = worldToCell(run.def, hero.root.position.x, hero.root.position.z);
    const room = run.layout.roomOf(cell.col, cell.row);
    if (room && room !== run.room) {
      run.room = room;
      hud.toast(`📍 ${run.def.rooms[room]}`, 2200);
      if (room === 'boss' && !run.bossDefeated)
        hud.toast(`☠ ${run.def.boss.name} awaits!`, 3600, 'warning');
      updateTracker(run);
    }
    run.objectiveT -= dt;
    if (run.objectiveT <= 0) { run.objectiveT = .3; updateTracker(run); }

    // Companion dragon: regroup after resting / catch up when left behind.
    if (dragonPresent() && !mounted() && dragon.friend && dragonInside(run)) {
      const p = hero.root.position;
      const dist = Math.hypot(dragon.pos.x - p.x, dragon.pos.z - p.z);
      if (run.dragonResting) {
        if (run.room === 'entry' || dist < 11) {
          run.dragonResting = false;
          run.dragonHp = Math.max(run.dragonHp, Math.round(run.dragonMaxHp * .6));
          hud.toast('🐉 Your dragon rejoins you, rested.', 3000);
          updateTracker(run);
        }
      } else if (dist > 34 ||
          (dist > 20 && !hasLineOfSight(run.layout, dragon.pos, p, run.doorStates))) {
        run.companionStuckT += dt;
        if (run.companionStuckT > 4) {
          run.companionStuckT = 0;
          const behind = { x: p.x - Math.sin(hero.root.rotation.y) * 5,
            z: p.z - Math.cos(hero.root.rotation.y) * 5 };
          const cell = nearestWalkable(run.layout, behind, run.doorStates);
          if (cell) dragon.pos.set(cell.x, run.layout.floorY, cell.z);
        }
      } else run.companionStuckT = 0;
    }
  }
  const tmpV = new THREE.Vector3();

  return {
    update,
    enter: (id) => byId[id] ? enter(byId[id]) : false,
    exit: exitDungeon,
    interact,
    get activeId() { return active?.def.id || null; },
    get transitioning() { return !!transition; },
    get run() { return active; },
    dungeons: dungeons.map((dg) => ({
      id: dg.def.id, name: dg.def.name, region: dg.def.region,
      x: dg.def.x, z: dg.def.z, approach: dg.approach,
      promptPos: dg.promptPos, entry: dg.entry,
    })),
    objective: () => active
      ? dungeonObjectives(active.def, objectiveState(active)) : null,
    dispose() {
      removeEventListener('keydown', onKey);
      combat.setDeathHandler(null);
      if (active) cleanupRun(active);
      for (const dg of dungeons) {
        dg.ent.group.parent?.remove(dg.ent.group);
        scene.remove(dg.interior.group);
      }
      for (const d of drops) scene.remove(d.mesh);
      drops.length = 0;
      Object.values(dropAssets).forEach((a) => a.dispose());
      prompt.remove(); tracker.remove(); fade.remove();
    },
  };
}
