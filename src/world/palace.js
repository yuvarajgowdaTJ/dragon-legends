import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {glowPoints} from './noise.js';
import {
  PALACE, PALACE_WALLS, PALACE_DOORS, palaceRoomAt, palaceRoomName,
  createDoorState, toggleDoor, stepDoor, doorColliderEnabled, doorIsOpen,
  doorwayBlocked, wallCollider, doorCollider,
} from './palace-core.js';
import {
  PALACE_LEVELS, PALACE_CACHES, syncPalace, restoreNextLevel,
  claimPalaceCache, pendingCaches, doorUnlocked, roomUnlocked,
  healRateForLevel, ROOM_MIN_LEVEL,
} from './palace-progression.js';
import { createRestoration } from './palace-restoration.js';

// V9 Dragon Palace: a real enterable castle south of Emerald Village,
// matching the reference art — white/pink walls, pink + sky-blue spires,
// colonnaded courtyard with a winged fountain. Layout/doors/rooms live
// in palace-core.js (pure, tested); this module builds merged geometry,
// registers segment colliders, animates doors/fountain, and owns the
// interaction prompt (G opens/closes the nearest door, also from
// dragonback for the wide gate/sanctuary doors so you can ride out).
// Rooms: courtyard fountain, Mission Hall, Equipment Room, Healing
// Hall (stand in the pool ring to recover HP), Treasure Chamber,
// Throne Room, Dragon Sanctuary (open space + nests; dragon management
// arrives in a later stage).

const C = {
  wall: '#fff3f7', wallPink: '#ffd9e8', cream: '#fff8ec', trim: '#ff9ec4',
  roofPink: '#e86aa8', spireBlue: '#5aa9e6', spirePink: '#f278b0',
  gold: '#e8b94f', lavender: '#c9a8ff', marble: '#f3e9f5', paving: '#e9dff0',
  carpet: '#b03a6e', carpetBlue: '#3a6eb0', carpetGreen: '#2e8b6e',
  wood: '#8a5a3a', woodDark: '#5f3d26', water: '#63e0ff', hedge: '#3f9e57',
  blossom: '#ffb7d5', stone: '#cfc4d8', iron: '#6a7080', flame: '#ff9a3d',
};

export function createPalace(scene, colliders, opts = {}) {
  // Stage 10 hooks (closures; state may not exist yet at construction,
  // so the first progression sync happens on the first update).
  const getState = opts.getState || (() => null);
  const persist = opts.persist || (() => {});
  const onRestore = opts.onRestore || (() => {});
  const grantCache = opts.grantCache || (() => {});
  const openInventory = opts.openInventory || (() => {});
  const group = new THREE.Group();
  group.name = 'dragon-palace';
  group.position.set(PALACE.x, PALACE.y, PALACE.z);
  scene.add(group);

  // --- merged static geometry, one mesh per colour/glow ---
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
  const B = (color, w, h, d, x, y, z, o) => add(color, new THREE.BoxGeometry(w, h, d), x, y, z, o);
  const Cyl = (color, r1, r2, h, x, y, z, o = {}) =>
    add(color, new THREE.CylinderGeometry(r1, r2, h, o.n || 14), x, y, z, o);
  const Cone = (color, r, h, x, y, z, o = {}) =>
    add(color, new THREE.ConeGeometry(r, h, o.n || 14), x, y, z, o);
  const Sph = (color, r, x, y, z, o = {}) =>
    add(color, new THREE.SphereGeometry(r, 14, 10), x, y, z, o);
  const Tor = (color, r, tube, x, y, z, o = {}) =>
    add(color, new THREE.TorusGeometry(r, tube, 8, 28, o.arc || Math.PI * 2), x, y, z, o);
  const solid = (x, z, r, top) => colliders.push({ x: PALACE.x + x, z: PALACE.z + z, r, top: PALACE.y + top });

  // --- walls from the floor plan ---
  PALACE_WALLS.forEach((w, i) => {
    colliders.push(wallCollider(w));
    const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
    const cx = (w.x1 + w.x2) / 2, cz = (w.z1 + w.z2) / 2;
    const ry = Math.atan2(w.x2 - w.x1, w.z2 - w.z1) + Math.PI / 2;
    const outer = i < 5, facade = i >= 5 && i < 9;
    B(outer || facade ? C.wall : C.cream, len, w.h, 0.9, cx, w.h / 2, cz, { ry });
    // pink coping along every wall top; gold cornice on the facade
    B(C.trim, len, 0.45, 1.25, cx, w.h + 0.22, cz, { ry });
    if (facade) B(C.gold, len, 0.35, 1.15, cx, 9.1, cz, { ry });
    if (outer) { // battlements
      const ux = (w.x2 - w.x1) / len, uz = (w.z2 - w.z1) / len;
      for (let d = 1.6; d < len - 1; d += 3.1)
        B(C.wallPink, 1.3, 1.1, 1.1, w.x1 + ux * d, w.h + 0.95, w.z1 + uz * d, { ry });
    }
    if (!outer && !facade) { // interior frieze + high glowing windows
      B(C.lavender, len, 0.4, 1.0, cx, 8.2, cz, { ry });
    }
  });

  // Facade arched windows (two rows) + rose window over the main doors
  for (let x = -26; x <= 26; x += 5.2) {
    if (Math.abs(x) < 4) continue;
    B('#9fd4ff', 1.5, 3.2, 0.18, x, 5.2, -2.52, { glow: 0.85 });
    B(C.gold, 1.8, 0.3, 0.22, x, 3.5, -2.52);
    B('#ffc7dd', 1.3, 2.4, 0.18, x, 11, -2.52, { glow: 0.7 });
  }
  Cyl('#bfe6ff', 2.1, 2.1, 0.2, 0, 10.6, -2.55, { rx: Math.PI / 2, glow: 0.9, n: 24 });
  Tor(C.gold, 2.25, 0.22, 0, 10.6, -2.6);
  // Outer wall windows facing the courtyard
  for (let x = -28; x <= 28; x += 7) {
    if (Math.abs(x) < 9) continue;
    B('#9fd4ff', 1.2, 2.4, 0.18, x, 5.6, -33.5, { glow: 0.6 });
  }

  // --- towers with pink/blue spires (reference silhouette) ---
  const tower = (x, z, r, h, spire) => {
    Cyl(C.wall, r, r * 1.14, h, x, h / 2, z, { n: 16 });
    Cyl(C.wallPink, r * 1.22, r * 1.05, 1.1, x, h + 0.55, z, { n: 16 });
    Cone(spire, r * 1.38, r * 3.1, x, h + 1.1 + r * 1.55, z, { n: 16 });
    Sph(C.gold, 0.42, x, h + 1.3 + r * 3.1, z, { glow: 0.5 });
    Cyl(C.gold, 0.07, 0.07, 1.6, x, h + 1.9 + r * 3.1, z, { n: 6 });
    for (let y = 4.5; y < h - 1.5; y += 4.6) {
      B('#ffe9a8', 0.85, 1.7, 0.16, x, y, z - r * 1.06, { glow: 0.9 });
      B('#ffe9a8', 0.85, 1.7, 0.16, x, y, z + r * 1.06, { glow: 0.9 });
    }
    solid(x, z, r * 1.12, h + 1);
  };
  tower(-34, -34, 3.6, 15, C.spirePink); tower(34, -34, 3.6, 15, C.spireBlue);
  tower(-34, 34, 3.6, 14, C.spireBlue); tower(34, 34, 3.6, 14, C.spirePink);
  tower(-15.5, -34, 3.4, 23, C.spireBlue); tower(15.5, -34, 3.4, 23, C.spirePink);
  tower(-30, -2, 3.8, 26, C.spirePink); tower(30, -2, 3.8, 26, C.spireBlue);
  tower(-30, 34, 3.4, 18, C.spireBlue); tower(30, 34, 3.4, 18, C.spirePink);
  tower(-16, -2, 2.8, 22, C.spireBlue); tower(16, -2, 2.8, 22, C.spirePink);

  // --- roof mass, central dome + spire ---
  B(C.roofPink, 61.5, 0.9, 37.5, 0, 16.4, 16);                    // roof slab
  Cone(C.roofPink, 24, 7, -16, 20.2, 16, { n: 4, ry: Math.PI / 4 });
  Cone(C.roofPink, 24, 7, 16, 20.2, 16, { n: 4, ry: Math.PI / 4 });
  Cyl(C.wall, 7.2, 7.8, 3.6, 0, 18.4, 16, { n: 20 });             // dome drum
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    B('#bfe6ff', 1.1, 2.2, 0.16, Math.cos(a) * 7.45, 18.4, 16 + Math.sin(a) * 7.45,
      { ry: -a + Math.PI / 2, glow: 0.8 });
  }
  add(C.spirePink, new THREE.SphereGeometry(7.4, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0, 20.2, 16);
  Cone(C.spireBlue, 1.7, 7.5, 0, 29.2, 16, { n: 12 });
  Sph(C.gold, 0.8, 0, 33.4, 16, { glow: 0.8 });
  // interior ceiling (below the roof mass, above the 9-high rooms)
  B('#f7e3ee', 60, 0.5, 36, 0, 9.25, 16);
  for (let x = -27; x <= 27; x += 6) B(C.wood, 0.7, 0.55, 36, x, 8.9, 16); // beams

  // --- floors ---
  B(C.paving, 68.5, 0.24, 32.5, 0, 0.02, -18);                    // courtyard
  B(C.marble, 60.5, 0.24, 36.5, 0, 0.02, 16);                     // building
  B(C.trim, 5, 0.3, 32, 0, 0.05, -18);                            // gate->fountain path
  B(C.carpet, 4.4, 0.3, 16, 0, 0.05, 6);                          // mission runner
  B(C.carpet, 4.4, 0.3, 13, 0, 0.05, 20.5);                       // throne runner
  B(C.carpetBlue, 12, 0.28, 9, -19.5, 0.04, 6);
  B(C.carpetGreen, 12, 0.28, 9, 19.5, 0.04, 6);
  B('#e8d9b0', 17, 0.28, 17, 20.5, 0.04, 24);                     // sanctuary sand
  B('#7a4a8b', 15, 0.28, 15, -20.5, 0.04, 24);                    // treasure rug
  // courtyard paving inlay rings around the fountain
  Tor(C.trim, 9.5, 0.22, 0, 0.18, -18, { rx: Math.PI / 2 });
  Tor(C.gold, 12.5, 0.16, 0, 0.16, -18, { rx: Math.PI / 2 });

  // --- colonnades + hedges + blossom trees (courtyard) ---
  for (const sx of [-31, 31]) {
    for (let z = -30; z <= -6; z += 6) {
      Cyl(C.wall, 0.42, 0.5, 5.6, sx, 2.8, z, { n: 10 });
      B(C.gold, 1.1, 0.35, 1.1, sx, 5.75, z);
      solid(sx, z, 0.62, 5.6);
    }
    B(C.wallPink, 1.3, 0.55, 27, sx, 6.2, -18);
    for (let z = -30; z <= -6; z += 2.4) B(C.trim, 2.6, 0.22, 0.9, sx, 6.6, z);
    B(C.hedge, 1.4, 1.1, 24, sx * 1.04, 0.55, -18);
  }
  const tree = (x, z, s = 1) => {
    Cyl(C.wood, 0.32 * s, 0.48 * s, 3.4 * s, x, 1.7 * s, z, { n: 8 });
    Sph(C.blossom, 2.1 * s, x, 4.6 * s, z);
    Sph('#ffc7dd', 1.5 * s, x + 1.3 * s, 3.9 * s, z + 0.6 * s);
    Sph('#ff9ec4', 1.4 * s, x - 1.3 * s, 4.1 * s, z - 0.5 * s);
    solid(x, z, 0.6 * s, 3.4 * s);
  };
  tree(-24, -29); tree(24, -29); tree(-24, -7, 0.9); tree(24, -7, 0.9);
  tree(-15, -40, 1.15); tree(15, -40, 1.15); // outside the gate
  for (const [x, z] of [[-18, -4.6], [18, -4.6], [-31, -18], [31, -18]]) {
    B(C.hedge, 5, 0.9, 1.6, x, 0.45, z);
    for (let i = -2; i <= 2; i++) Sph(i % 2 ? '#ff6fae' : '#ffd84a', 0.28, x + i * 1.1, 1.05, z, { glow: 0.35 });
    solid(x, z, 1.5, 1);
  }

  // --- winged fountain (courtyard centrepiece) ---
  const FX = 0, FZ = -18;
  Cyl(C.wall, 6.6, 7.1, 1.15, FX, 0.57, FZ, { n: 28 });
  Tor(C.trim, 6.6, 0.34, FX, 1.18, FZ, { rx: Math.PI / 2 });
  Cyl(C.wall, 1.1, 1.7, 2.6, FX, 1.6, FZ, { n: 14 });
  Cyl(C.wallPink, 2.2, 1.4, 0.8, FX, 3.1, FZ, { n: 18 });        // upper bowl
  // winged dragon statue
  Cone('#f6e6ff', 0.85, 2.6, FX, 4.9, FZ, { n: 10 });
  Sph('#f6e6ff', 0.55, FX, 6.5, FZ - 0.35);
  Cone(C.lavender, 0.3, 1.1, FX, 6.35, FZ - 1.05, { rx: -Math.PI / 2.4, n: 8 }); // snout
  for (const s of [-1, 1]) {
    Cone(C.gold, 0.16, 0.9, FX + s * 0.34, 7.05, FZ - 0.1, { rz: s * 0.5, n: 6 }); // horns
    for (let i = 0; i < 4; i++) // layered wing feathers
      B(i % 2 ? '#e9d8ff' : '#ffffff', 2.6 - i * 0.42, 0.16, 1.15 - i * 0.14,
        FX + s * (1.5 + i * 0.72), 5.9 + i * 0.62, FZ + 0.25, { rz: s * 0.62, ry: -s * 0.18, glow: 0.18 });
  }
  Cone(C.lavender, 0.42, 2.4, FX, 3.9, FZ + 1.15, { rx: 0.85, n: 8 }); // tail
  for (let i = 0; i < 12; i++) { // rim colliders (jumpable, not a wall)
    const a = i / 12 * Math.PI * 2;
    solid(FX + Math.cos(a) * 6.55, FZ + Math.sin(a) * 6.55, 1.05, 1.2);
  }
  solid(FX, FZ, 1.5, 7.2); // statue
  const water = new THREE.Mesh(new THREE.CircleGeometry(6.15, 36).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: C.water, emissive: '#1d7ea8', transparent: true, opacity: 0.88 }));
  water.position.set(FX, 1.02, FZ); group.add(water);
  const jets = new THREE.Group(); jets.position.set(FX, 0, FZ); group.add(jets);
  const jetMat = new THREE.MeshBasicMaterial({ color: '#bdf1ff', transparent: true, opacity: 0.55 });
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.34, 3.4, 8), jetMat);
    jet.position.set(Math.cos(a) * 3.4, 2.5, Math.sin(a) * 3.4);
    jet.rotation.z = Math.cos(a) * 0.5; jet.rotation.x = -Math.sin(a) * 0.5;
    jets.add(jet);
  }
  const spout = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.6, 10), jetMat);
  spout.position.y = 4.4; jets.add(spout);

  // --- room props ---
  const table = (x, z, ry = 0, w = 5) => {
    B(C.wood, w, 0.28, 2, x, 1.05, z, { ry });
    for (const [dx, dz] of [[-w / 2 + 0.4, -0.75], [w / 2 - 0.4, -0.75], [-w / 2 + 0.4, 0.75], [w / 2 - 0.4, 0.75]])
      B(C.woodDark, 0.3, 1, 0.3, x + dx * Math.cos(ry) - dz * Math.sin(ry), 0.5,
        z + dx * Math.sin(ry) + dz * Math.cos(ry));
    solid(x, z, Math.max(1.2, w / 2.4), 1.2);
  };
  const banner = (x, y, z, ry, color = C.carpet) => {
    B(color, 1.7, 4.6, 0.12, x, y, z, { ry });
    B(C.gold, 1.7, 0.35, 0.14, x, y - 2.1, z, { ry });
    add(C.gold, new THREE.OctahedronGeometry(0.42).scale(1, 1.5, 0.3), x, y + 0.7, z, { ry, glow: 0.4 });
  };
  const chandelier = (x, z) => {
    Cyl(C.iron, 0.06, 0.06, 1.8, x, 8.1, z, { n: 6 });
    Tor(C.gold, 1.35, 0.14, x, 7.15, z, { rx: Math.PI / 2 });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      Sph('#ffe9a8', 0.21, x + Math.cos(a) * 1.35, 7.45, z + Math.sin(a) * 1.35, { glow: 1.3 });
    }
  };
  const pillar = (x, z, h = 9) => {
    Cyl(C.wall, 0.55, 0.68, h, x, h / 2, z, { n: 12 });
    B(C.gold, 1.5, 0.4, 1.5, x, h - 0.2, z);
    B(C.wallPink, 1.5, 0.5, 1.5, x, 0.25, z);
    solid(x, z, 0.78, h);
  };

  // Mission Hall: board with pinned quests, map table, benches
  B(C.woodDark, 7.5, 4.4, 0.35, -5.2, 3.4, 13.4);
  B(C.wood, 7, 3.9, 0.16, -5.2, 3.4, 13.18);
  const noteCols = ['#fff3c9', '#ffd9e8', '#c9ecff', '#d9ffd9', '#ffe3c9'];
  for (let i = 0; i < 12; i++)
    B(noteCols[i % 5], 1.15, 1.45, 0.06, -8 + (i % 4) * 1.85, 4.35 - Math.floor(i / 4) * 1.75, 13.05,
      { rz: (i % 3 - 1) * 0.06 });
  solid(-5.2, 13.2, 1.6, 5.6);
  table(4.6, 9.5, 0.5, 6);
  B('#9fd4ff', 4.6, 0.1, 1.6, 4.6, 1.26, 9.5, { ry: 0.5, glow: 0.55 }); // glowing map
  table(-4.8, 2.5, -0.4, 4.4);
  for (const [x, z, ry] of [[-6.5, 8, 0], [6.5, 3.5, Math.PI / 2]]) {
    B(C.wood, 3.6, 0.25, 0.9, x, 0.62, z, { ry }); solid(x, z, 1.3, 0.8);
  }
  banner(-8.4, 5.6, 0.5, Math.PI / 2); banner(8.4, 5.6, 11.5, Math.PI / 2, C.carpetBlue);
  pillar(-7, 12); pillar(7, 12); chandelier(0, 6);

  // Equipment Room: racks, armor stands, shields, anvil, barrels
  const rack = (x, z, ry) => {
    B(C.woodDark, 4.6, 3.4, 0.3, x, 1.9, z, { ry });
    for (let i = -1; i <= 1; i++) {
      const dx = Math.cos(ry) * i * 1.4, dz = -Math.sin(ry) * i * 1.4;
      B('#dfe8f5', 0.16, 2.5, 0.34, x + dx + Math.sin(ry) * 0.35, 2, z + dz + Math.cos(ry) * 0.35, { ry, glow: 0.25 });
      B(C.gold, 0.7, 0.16, 0.4, x + dx + Math.sin(ry) * 0.35, 1.05, z + dz + Math.cos(ry) * 0.35, { ry });
    }
    solid(x, z, 1.7, 3.6);
  };
  rack(-20, 0.2, 0); rack(-28.6, 6, Math.PI / 2); rack(-20, 12.2, Math.PI);
  const armor = (x, z, color) => {
    Cyl(C.woodDark, 0.14, 0.14, 2.6, x, 1.3, z, { n: 8 });
    Cyl(color, 0.62, 0.85, 1.7, x, 1.85, z, { n: 12 });
    Sph('#dfe8f5', 0.48, x, 3.15, z);
    Cone(C.trim, 0.2, 1, x, 3.75, z, { n: 8 });
    solid(x, z, 0.85, 3.4);
  };
  armor(-13, 2, '#8fa8c8'); armor(-13, 10, '#c88fa8'); armor(-26.5, 10.5, '#a8c88f');
  for (let i = 0; i < 3; i++)
    Cyl(['#b03a6e', '#3a6eb0', '#2e8b6e'][i], 0.95, 0.95, 0.18, -15 + i * 3.4, 4.6, 13.45, { rx: Math.PI / 2, n: 18 });
  B(C.iron, 1.7, 0.8, 0.8, -17, 0.85, 6); B(C.iron, 0.8, 0.9, 0.7, -17, 0.3, 6);
  solid(-17, 6, 1, 1.3);
  for (const [x, z] of [[-27, 2], [-25.6, 2.4], [-26.3, 3.6]]) {
    Cyl(C.wood, 0.72, 0.8, 1.5, x, 0.75, z, { n: 12 }); solid(x, z, 0.85, 1.5);
  }
  chandelier(-19.5, 6);

  // Healing Hall: glowing pool, beds, herb planters, crystals
  Cyl(C.wall, 3.9, 4.3, 0.75, 20, 0.37, 6, { n: 24 });
  Tor(C.carpetGreen, 3.9, 0.26, 20, 0.78, 6, { rx: Math.PI / 2 });
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    solid(20 + Math.cos(a) * 3.9, 6 + Math.sin(a) * 3.9, 0.8, 0.85);
  }
  const healWater = new THREE.Mesh(new THREE.CircleGeometry(3.55, 30).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: '#7dffc9', emissive: '#1d9e6e', transparent: true, opacity: 0.9 }));
  healWater.position.set(20, 0.72, 6); group.add(healWater);
  const healRing = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.13, 8, 40).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#8dff9a', transparent: true, opacity: 0.75 }));
  healRing.position.set(20, 0.35, 6); group.add(healRing);
  const bed = (x, z, ry) => {
    B(C.wood, 2.1, 0.55, 4.4, x, 0.45, z, { ry });
    B('#ffffff', 1.9, 0.35, 4.1, x, 0.85, z, { ry });
    B(C.carpetGreen, 1.9, 0.22, 2.6, x - Math.sin(ry) * 0.6, 1.02, z - Math.cos(ry) * 0.6, { ry });
    B('#ffe9f2', 1.4, 0.3, 0.9, x + Math.sin(ry) * 1.55, 1.05, z + Math.cos(ry) * 1.55, { ry });
    solid(x, z, 1.5, 1.1);
  };
  bed(12.5, 2.5, 0); bed(12.5, 10, 0); bed(27.5, 2.5, 0); bed(27.5, 10, 0);
  for (const [x, z] of [[15, 12.4], [25, 12.4], [15, -0.4], [25, -0.4]]) {
    B(C.wood, 3.4, 0.8, 1.2, x, 0.4, z);
    for (let i = -1; i <= 1; i++) Sph(C.hedge, 0.55, x + i * 1.1, 1.15, z);
    solid(x, z, 1.3, 1.4);
  }
  for (const [x, z, s] of [[28.4, 6, 1.5], [11.6, 6, 1.1]]) {
    add('#7dffc9', new THREE.OctahedronGeometry(0.55 * s).scale(1, 2.6, 1), x, 1.4 * s, z, { glow: 0.95 });
    solid(x, z, 0.7, 2.8 * s);
  }
  chandelier(20, 6);

  // Treasure Chamber: gold piles, chests, gems
  const chest = (x, z, ry) => {
    B(C.woodDark, 2.2, 1.1, 1.4, x, 0.55, z, { ry });
    add(C.wood, new THREE.CylinderGeometry(0.72, 0.72, 2.2, 12, 1, false, 0, Math.PI),
      x, 1.1, z, { rz: Math.PI / 2, ry });
    B(C.gold, 0.35, 1.5, 1.5, x, 0.8, z, { ry });
    Sph(C.gold, 0.24, x + Math.sin(ry) * 0.78, 1.05, z + Math.cos(ry) * 0.78, { glow: 0.6 });
    solid(x, z, 1.25, 1.8);
  };
  chest(-26, 30, 0.4); chest(-15, 31, -0.3); chest(-27.5, 18, 1.2); chest(-14, 17.5, 2.6);
  const goldPile = (x, z, r, h) => {
    Cone(C.gold, r, h, x, h / 2, z, { n: 18, glow: 0.22 });
    for (let i = 0; i < 5; i++) {
      const a = i * 1.7 + x;
      Cyl('#ffd85a', 0.34, 0.34, 0.14, x + Math.cos(a) * r * 0.75, 0.25 + (i % 3) * 0.16,
        z + Math.sin(a) * r * 0.75, { n: 12, glow: 0.4 });
    }
    solid(x, z, r * 0.92, h);
  };
  goldPile(-20.5, 27, 3.4, 2); goldPile(-26.5, 23.5, 2.2, 1.4); goldPile(-14.5, 22, 1.9, 1.2);
  const gemCols = ['#ff3860', '#35e8ff', '#8dff9a', '#b45cff', '#ffd85a'];
  for (let i = 0; i < 10; i++) {
    const x = -27 + (i * 37 % 13), z = 17 + (i * 23 % 14);
    add(gemCols[i % 5], new THREE.OctahedronGeometry(0.42).scale(1, 1.7, 1), x, 0.75, z, { glow: 0.9 });
  }
  banner(-20.5, 5.6, 33.4, 0, '#7a4a8b'); chandelier(-20.5, 24);

  // Throne Room: dais, throne, pillars, stained glass, braziers
  B(C.wallPink, 11, 0.36, 7, 0, 0.18, 29.5);
  B(C.trim, 9, 0.2, 5.4, 0, 0.42, 29.5);
  colliders.push({ x: PALACE.x, z: PALACE.z + 29.5, r: 4.7, top: PALACE.y + 0.52 });
  B(C.woodDark, 3.4, 1.1, 2.6, 0, 1.05, 30.6);                    // throne seat base
  B('#7a2a5e', 2.7, 0.55, 2.1, 0, 1.85, 30.5);                    // cushion
  B(C.woodDark, 3.4, 6.4, 0.7, 0, 4.6, 31.9);                     // high back
  B('#7a2a5e', 2.6, 5.2, 0.35, 0, 4.5, 31.45);
  add(C.gold, new THREE.OctahedronGeometry(0.85).scale(1, 1.6, 0.4), 0, 8.35, 31.7, { glow: 0.85 });
  for (const s of [-1, 1]) {
    B(C.gold, 0.55, 1.7, 2.5, s * 1.85, 2.2, 30.5);
    Sph(C.gold, 0.45, s * 1.85, 3.25, 29.5, { glow: 0.5 });
    Cone(C.spirePink, 0.5, 2.6, s * 2.6, 6.6, 31.9, { n: 10 });
  }
  solid(0, 30.8, 2.1, 8);
  for (const [x, z] of [[-8, 18], [8, 18], [-8, 24], [8, 24]]) pillar(x, z);
  // stained glass on the south wall
  const glassCols = ['#ff6fae', '#63e0ff', '#ffd85a', '#b45cff', '#8dff9a'];
  for (let i = 0; i < 5; i++)
    B(glassCols[i], 1.7, 5.6, 0.16, -4.4 + i * 2.2, 5.4, 33.42, { glow: 0.95 });
  B(C.gold, 11.4, 0.4, 0.2, 0, 8.4, 33.42); B(C.gold, 11.4, 0.4, 0.2, 0, 2.4, 33.42);
  banner(-10.4, 5.6, 19, Math.PI / 2); banner(10.4, 5.6, 19, Math.PI / 2);
  const flames = [];
  for (const s of [-1, 1]) {
    Cyl(C.iron, 0.32, 0.55, 1.5, s * 5.5, 0.75, 26.5, { n: 10 });
    Cyl(C.gold, 0.85, 0.45, 0.55, s * 5.5, 1.75, 26.5, { n: 12 });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.7, 10),
      new THREE.MeshBasicMaterial({ color: C.flame, transparent: true, opacity: 0.9 }));
    flame.position.set(s * 5.5, 2.8, 26.5); group.add(flame); flames.push(flame);
    solid(s * 5.5, 26.5, 0.8, 2);
  }
  chandelier(0, 20); chandelier(0, 27);

  // Dragon Sanctuary: nests, perches, egg pedestals, trough (open centre)
  const nest = (x, z, r) => {
    Tor('#c9a86a', r, 0.55, x, 0.5, z, { rx: Math.PI / 2 });
    Cyl('#e8d9b0', r * 0.92, r, 0.4, x, 0.2, z, { n: 20 });
    Sph('#fff3d6', 0.62, x - r * 0.3, 0.75, z + 0.2);
    Sph('#ffd9e8', 0.55, x + r * 0.32, 0.7, z - 0.25);
  };
  nest(16.5, 29, 2.6); nest(25.5, 29.5, 3); nest(25.5, 19, 2.3);
  const perch = (x, z) => {
    Cyl(C.woodDark, 0.34, 0.5, 4.6, x, 2.3, z, { n: 10 });
    Cyl(C.wood, 0.26, 0.26, 4.6, x, 4.7, z, { rz: Math.PI / 2, n: 10 });
    solid(x, z, 0.65, 4.6);
  };
  perch(15, 19.5); perch(20.5, 32);
  for (const [x, z, col] of [[13.2, 32.2, '#63e0ff'], [28.4, 24, '#ff9ec4']]) {
    Cyl(C.wall, 0.9, 1.15, 1.5, x, 0.75, z, { n: 14 });
    add(col, new THREE.SphereGeometry(0.72, 14, 12).scale(1, 1.3, 1), x, 2.35, z, { glow: 0.45 });
    solid(x, z, 1, 3.1);
  }
  B(C.wood, 4.6, 0.9, 1.5, 20.5, 0.45, 16.2);                      // water trough
  B(C.water, 4.2, 0.18, 1.15, 20.5, 0.92, 16.2, { glow: 0.5 });
  solid(20.5, 16.2, 1.6, 1);
  for (const [x, z] of [[13.5, 16], [28, 16], [28, 32.5]]) {
    Cone('#d9c28a', 1.5, 1.5, x, 0.75, z, { n: 12 }); solid(x, z, 1.3, 1.5); // hay
  }
  banner(20.5, 5.8, 33.4, 0, C.carpetGreen);
  chandelier(20.5, 24);

  // Interior point lights (kept to three for perf)
  for (const [x, z, col] of [[0, 8, '#ffe0c9'], [0, 24, '#ffd9e8'], [20.5, 24, '#d9ffe8']]) {
    const l = new THREE.PointLight(col, 260, 34, 1.9);
    l.position.set(x, 7.6, z); group.add(l);
  }
  group.add(glowPoints([-20.5, 2.5, 27, 20, 2, 6, 0, 3, -18], '#ffd85a', 7, 0.5));


  // ================= V10.3 GRAND DRAGON PALACE =================
  // Grand precinct north of the gate (local z -82..-34): 104x48 open
  // dragon court, 24-wide avenue, two 32-diameter landing/display pads
  // kept completely clear for the largest dragon (19.2 wingspan) to
  // land, turn and take off. All decor sits on the edges / high up so
  // no flight, riding or walking route is obstructed. Geometry merges
  // into the same colour bags (no new draw-call explosion).
  const grandFalls = [];
  const grandLights = [];
  // Precinct paving, avenue, landing-pad rings + centre emblems
  B(C.paving, 104, 0.22, 48, 0, 0.01, -58);
  B(C.trim, 24, 0.28, 48, 0, 0.04, -58);
  B(C.carpet, 10, 0.32, 48, 0, 0.06, -58);
  for (const sx of [-29, 29]) {
    Cyl(C.marble, 15, 15, 0.3, sx, 0.05, -60, { n: 36 });
    Tor(C.gold, 14.4, 0.28, sx, 0.24, -60, { rx: Math.PI / 2 });
    Tor(C.trim, 11, 0.2, sx, 0.22, -60, { rx: Math.PI / 2 });
    add(C.lavender, new THREE.OctahedronGeometry(2.2).scale(1, 0.22, 1.6), sx, 0.26, -60, { glow: 0.55 });
    for (let i = 0; i < 12; i++) { // glowing pad edge crystals (low, outside clear circle edge)
      const a = i / 12 * Math.PI * 2;
      add(i % 2 ? '#63e0ff' : '#ff9ec4', new THREE.OctahedronGeometry(0.42).scale(1, 2.2, 1),
        sx + Math.cos(a) * 15.7, 0.85, -60 + Math.sin(a) * 15.7, { glow: 1 });
    }
  }
  // Avenue lanterns + crystal obelisks (avenue edges, clear of the 24 route)
  for (let z = -78; z <= -40; z += 9.5) for (const sx of [-13.5, 13.5]) {
    Cyl(C.wall, 0.34, 0.48, 5.4, sx, 2.7, z, { n: 10 });
    Sph('#ffe9a8', 0.62, sx, 5.9, z, { glow: 1.4 });
    Cone(C.spirePink, 0.95, 1.3, sx, 6.9, z, { n: 10 });
    solid(sx, z, 0.62, 5.4);
  }
  // Dragon statues flanking the avenue + precinct corners (outside pads)
  const dragonStatue = (x, z, s, ry, color = '#f6e6ff') => {
    Cyl(C.stone, 2.2 * s, 2.7 * s, 1.4 * s, x, 0.7 * s, z, { n: 14 });
    Cone(color, 1.25 * s, 4.6 * s, x, 3.6 * s, z, { n: 12 });
    Sph(color, 0.95 * s, x - Math.sin(ry) * 0.7 * s, 6.4 * s, z - Math.cos(ry) * 0.7 * s);
    Cone(C.lavender, 0.5 * s, 2 * s, x - Math.sin(ry) * 1.9 * s, 6.1 * s,
      z - Math.cos(ry) * 1.9 * s, { rx: -Math.PI / 2.3, ry, n: 8 });
    for (const sd of [-1, 1]) {
      Cone(C.gold, 0.26 * s, 1.7 * s, x + sd * 0.6 * s, 7.5 * s, z, { rz: sd * 0.45, n: 6 });
      for (let i = 0; i < 4; i++)
        B(i % 2 ? '#e9d8ff' : '#ffffff', (4.4 - i * 0.7) * s, 0.24 * s, 1.8 * s,
          x + sd * (2.2 + i * 1.15) * s, (5.6 + i * 0.95) * s, z + 0.5 * s,
          { rz: sd * 0.6, glow: 0.2 });
    }
    Cone(C.lavender, 0.65 * s, 4 * s, x, 2.6 * s, z + 2 * s, { rx: 0.8, n: 8 });
    solid(x, z, 2.5 * s, 7.6 * s);
  };
  dragonStatue(-17, -40, 1.25, 0); dragonStatue(17, -40, 1.25, 0);
  dragonStatue(-47, -78, 1.5, 0.6); dragonStatue(47, -78, 1.5, -0.6);
  dragonStatue(-47, -38, 1.1, 0.4, '#ffe6f2'); dragonStatue(47, -38, 1.1, -0.4, '#e6f4ff');
  // Mega corner + gate towers (taller landmark silhouette)
  tower(-40, -40, 4.6, 26, C.spirePink); tower(40, -40, 4.6, 26, C.spireBlue);
  tower(-40, 40, 4.6, 24, C.spireBlue); tower(40, 40, 4.6, 24, C.spirePink);
  tower(-52, -82, 4, 22, C.spireBlue); tower(52, -82, 4, 22, C.spirePink);
  // Sky bridges: over the gate (clear above the 16-high opening) and
  // between precinct corner towers, with balustrades + hanging crystals
  const bridge = (x1, z1, x2, z2, y) => {
    const len = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(x2 - x1, z2 - z1) + Math.PI / 2;
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    B(C.wall, len, 0.7, 3.4, cx, y, cz, { ry });
    B(C.trim, len, 0.35, 3.9, cx, y + 0.5, cz, { ry });
    for (const sd of [-1, 1]) {
      const ox = Math.cos(ry) * sd * 1.55, oz = -Math.sin(ry) * sd * 1.55;
      B(C.gold, len, 0.28, 0.28, cx + ox, y + 1.55, cz + oz, { ry });
      for (let d = -len / 2 + 2; d < len / 2; d += 4)
        Cyl(C.wallPink, 0.16, 0.16, 1.1, cx + Math.sin(ry) * -d + ox, y + 1, cz + Math.cos(ry) * -d + oz, { n: 6 });
    }
    for (let d = -len / 2 + 4; d < len / 2; d += 8)
      add('#9fe8ff', new THREE.OctahedronGeometry(0.5).scale(1, 2, 1),
        cx - Math.sin(ry) * d, y - 1.3, cz - Math.cos(ry) * d, { glow: 1 });
  };
  bridge(-15.5, -34, 15.5, -34, 19.5);          // grand gate bridge
  bridge(-40, -40, -52, -82, 24); bridge(40, -40, 52, -82, 24);
  bridge(-34, -34, -40, -40, 17); bridge(34, -34, 40, -40, 17);
  // Facade balconies (high, above the widened palace doors)
  for (const bx of [-20, -10, 10, 20]) {
    B(C.marble, 6.4, 0.55, 2.6, bx, 8.6, -3.6);
    B(C.gold, 6.4, 0.3, 0.3, bx, 9.9, -4.8);
    for (let i = -2; i <= 2; i++) Cyl(C.wallPink, 0.15, 0.15, 1.1, bx + i * 1.4, 9.35, -4.8, { n: 6 });
    Sph(C.blossom, 0.85, bx - 2.2, 9.5, -3.8); Sph('#8dff9a', 0.7, bx + 2.2, 9.4, -3.8);
  }
  // Gardens: flower beds, magical trees, hedges along precinct edges
  for (const sx of [-46, 46]) {
    B(C.hedge, 3.2, 1.1, 34, sx, 0.55, -60);
    for (let z = -75; z <= -45; z += 3)
      Sph(['#ff6fae', '#ffd84a', '#b45cff', '#63e0ff'][(z / 3 | 0) % 4 < 0 ? 0 : (z / 3 | 0) % 4],
        0.42, sx, 1.35, z, { glow: 0.5 });
    solid(sx, -60, 2.2, 1.2);
  }
  tree(-44, -72, 1.5); tree(44, -72, 1.5); tree(-44, -47, 1.3); tree(44, -47, 1.3);
  tree(-38, 44, 1.4); tree(38, 44, 1.4); tree(-44, 8, 1.3); tree(44, 8, 1.3);
  for (const [x, z] of [[-38, -79], [38, -79], [-20, -80], [20, -80]]) {
    Cyl(C.wall, 2.6, 3, 0.9, x, 0.45, z, { n: 18 });           // garden fountains
    Cyl(C.water, 2.3, 2.3, 0.25, x, 0.95, z, { n: 18, glow: 0.5 });
    Cone('#f6e6ff', 0.55, 2.2, x, 2, z, { n: 10 });
    solid(x, z, 2.8, 1.1);
  }
  // Waterfall walls at the precinct sides (animated sheets + basins)
  for (const sx of [-50.5, 50.5]) {
    B(C.stone, 2.4, 13, 16, sx, 6.5, -60);
    Cone(C.spireBlue, 3.4, 4.5, sx, 15.2, -60, { n: 4, ry: Math.PI / 4 });
    B(C.wall, 3.4, 0.8, 17, sx, 0.4, -60);
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(13, 11.5),
      new THREE.MeshBasicMaterial({ color: '#8fe8ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    fall.position.set(sx + (sx < 0 ? 1.35 : -1.35), 6.4, -60);
    fall.rotation.y = Math.PI / 2; group.add(fall); grandFalls.push(fall);
    solid(sx, -60, 2.4, 13);
  }
  // Floating islets with crystals + blossom trees (high, no colliders)
  for (const [x, y, z, s] of [[-46, 30, -66, 1.2], [46, 33, -66, 1.05], [-42, 36, 26, 0.9], [42, 30, 30, 1.15], [0, 42, -70, 0.85]]) {
    Cone(C.stone, 5.5 * s, 6 * s, x, y - 3 * s, z, { n: 9, rx: Math.PI });
    Cyl(C.hedge, 5.6 * s, 4.6 * s, 1.1 * s, x, y + 0.4 * s, z, { n: 14 });
    Sph(C.blossom, 2.4 * s, x, y + 3.6 * s, z);
    Cyl(C.wood, 0.4 * s, 0.6 * s, 2.6 * s, x, y + 1.8 * s, z, { n: 8 });
    add('#9fe8ff', new THREE.OctahedronGeometry(0.9 * s).scale(1, 2.6, 1), x + 3 * s, y + 2 * s, z + 1.5 * s, { glow: 1.1 });
    add('#ff9ec4', new THREE.OctahedronGeometry(0.65 * s).scale(1, 2.4, 1), x - 3.2 * s, y + 1.6 * s, z - 1 * s, { glow: 1 });
  }
  // Crystal clusters + glowing runes around courtyard / throne / sanctuary
  for (const [x, z, col] of [[-31, -31, '#63e0ff'], [31, -31, '#ff9ec4'], [-31, -5, '#b45cff'], [31, -5, '#ffd85a']]) {
    add(col, new THREE.OctahedronGeometry(0.9).scale(1, 3, 1), x, 2.2, z, { glow: 1.1 });
    add(col, new THREE.OctahedronGeometry(0.55).scale(1, 2.6, 1), x + 1.1, 1.4, z + 0.7, { glow: 1 });
    solid(x, z, 1, 4.4);
  }
  // Interior grandeur: throne/mission mezzanine balconies + grand stair
  // cheeks (high / against walls, floor routes stay wide), display arches
  for (const [x, z, ry] of [[-9.8, 24, Math.PI / 2], [9.8, 24, Math.PI / 2], [-7.8, 6, Math.PI / 2], [7.8, 6, Math.PI / 2]]) {
    B(C.marble, 13, 0.5, 2.2, x, 6.1, z, { ry });
    B(C.gold, 13, 0.28, 0.28, x + (x < 0 ? 1 : -1) * 1.05, 7.3, z, { ry });
  }
  for (let i = 0; i < 5; i++) { // ceremonial stair to throne dais (centre runner)
    B(C.marble, 7 - i * 0.5, 0.22, 0.9, 0, 0.11 + i * 0.1, 25.6 + i * 0.85);
  }
  Tor(C.gold, 5.6, 0.34, 0, 6.4, 32.9, { arc: Math.PI, glow: 0.55 });       // throne arch
  Tor(C.carpetGreen, 6.4, 0.34, 20.5, 6.2, 33, { arc: Math.PI, glow: 0.45 }); // sanctuary display arch
  dragonStatue(13.4, 17.2, 0.62, 0.5, '#eafff2');  // sanctuary display statues
  dragonStatue(27.6, 17.2, 0.62, -0.5, '#fff2e6');
  Tor(C.gold, 8.5, 0.3, 0, 15.5, -18, { rx: Math.PI / 2, glow: 0.5 }); // courtyard sky ring
  // Grand magical lights: precinct + courtyard (night-boosted in update)
  for (const [x, y, z, col] of [[0, 14, -60, '#ffd9e8'], [0, 13, -18, '#c9e8ff'], [0, 18, -38, '#ffe9a8']]) {
    const l = new THREE.PointLight(col, 320, 62, 1.8);
    l.position.set(x, y, z); group.add(l); grandLights.push(l);
  }

  // Flush merged bags
  for (const [k, list] of bag) {
    const [color, glow] = k.split('|');
    const mesh = new THREE.Mesh(mergeGeometries(list),
      new THREE.MeshLambertMaterial({
        color, emissive: color, emissiveIntensity: +glow, flatShading: true,
      }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Stage 10 restoration decor / ruins / trophies (level-gated groups)
  const restoration = createRestoration(group);

  // --- room signs above doors ---
  const sign = (text, x, y, z, ry, w = 4.6) => {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const g = cv.getContext('2d');
    g.fillStyle = '#2b1d55'; g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#e8b94f'; g.lineWidth = 6; g.strokeRect(4, 4, 504, 88);
    g.fillStyle = '#ffe9f2'; g.font = 'bold 44px Trebuchet MS, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 50);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 512),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.y = ry; group.add(m);
  };
  sign('✦ GRAND DRAGON PALACE ✦', 0, 18.4, -34.7, Math.PI, 17);
  sign('Mission Hall', 0, 7.9, -2.7, Math.PI, 5.4);
  sign('Throne Room', 0, 7, 13.3, Math.PI, 5);
  sign('Equipment', -9.7, 5.6, 6, -Math.PI / 2, 4.2);
  sign('Healing Hall', 9.7, 5.6, 6, Math.PI / 2, 4.2);
  sign('Treasure', -20, 5.6, 13.3, Math.PI, 4.2);
  sign('Dragon Sanctuary', 20, 7.9, 13.3, Math.PI, 6.4);
  sign('Dragon Sanctuary', 10.3, 7, 24, Math.PI / 2, 5.6);

  // --- doors: frames, leaves, colliders, state ---
  const doorMat = new THREE.MeshLambertMaterial({ color: '#a04a7a', emissive: '#2a0f20', flatShading: true });
  const gateMat = new THREE.MeshLambertMaterial({ color: '#7a5aa8', emissive: '#1c1030', flatShading: true });
  const goldMat = new THREE.MeshLambertMaterial({ color: C.gold, emissive: '#6a4a10', flatShading: true });
  const doors = PALACE_DOORS.map((def) => {
    const state = createDoorState(def);
    const collider = doorCollider(def);
    colliders.push(collider);
    const hw = def.width / 2, h = def.height;
    // frame pillars + lintel
    const frame = new THREE.Group();
    frame.position.set(def.x, 0, def.z);
    frame.rotation.y = def.axis === 'x' ? 0 : Math.PI / 2;
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, h + 0.6, 10),
        new THREE.MeshLambertMaterial({ color: C.wallPink, flatShading: true }));
      p.position.set(s * (hw + 0.35), (h + 0.6) / 2, 0); p.castShadow = true; frame.add(p);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), goldMat);
      ball.position.set(s * (hw + 0.35), h + 1, 0); frame.add(ball);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(def.width + 1.7, 0.65, 1.25), goldMat);
    lintel.position.y = h + 0.55; lintel.castShadow = true; frame.add(lintel);
    group.add(frame);
    // leaves: double for wide openings, single otherwise
    const leaves = [];
    const mkLeaf = (hingeX, dirSign) => {
      const pivot = new THREE.Group();
      pivot.position.set(def.x, 0, def.z);
      pivot.rotation.y = def.axis === 'x' ? 0 : Math.PI / 2;
      const hinge = new THREE.Group();
      hinge.position.x = hingeX;
      const w = def.width >= 5 ? hw : def.width;
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, h - 0.25, 0.34),
        def.id === 'gate' ? gateMat : doorMat);
      leaf.position.set(dirSign * w / 2, (h - 0.25) / 2 + 0.06, 0);
      leaf.castShadow = leaf.receiveShadow = true;
      hinge.add(leaf);
      for (const fy of [0.3, 0.62]) { // inset panels
        const panel = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, h * 0.24, 0.1), goldMat);
        panel.position.set(dirSign * w / 2, h * fy, 0.2); hinge.add(panel);
        const panel2 = panel.clone(); panel2.position.z = -0.2; hinge.add(panel2);
      }
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), goldMat);
      knob.position.set(dirSign * (w - 0.55), h * 0.42, 0.34); hinge.add(knob);
      pivot.add(hinge); group.add(pivot);
      leaves.push({ hinge, swing: -dirSign });
    };
    if (def.width >= 5) { mkLeaf(-hw, 1); mkLeaf(hw, -1); }
    else mkLeaf(-hw, 1);
    return { def, state, collider, leaves };
  });

  // --- Stage 10 progression: stations, panel, locks, healing ----------
  const prompt = document.createElement('div');
  prompt.className = 'box'; prompt.id = 'palaceprompt'; prompt.hidden = true;
  document.body.append(prompt);
  const panel = document.createElement('div');
  panel.className = 'box'; panel.id = 'palacepanel'; panel.hidden = true;
  document.body.append(panel);

  // Functional palace stations (palace-local). G opens the palace panel
  // (mission board / treasure vault / throne) or the inventory (forge).
  const STATIONS = [
    { id: 'mission-board', name: 'Mission Board', x: -5.2, z: 11.4, range: 4.2, room: 'mission' },
    { id: 'mission-board-2', name: 'Mission Board II', x: 5.4, z: 11.6, range: 4.2, room: 'mission', minLevel: 3 },
    { id: 'treasure-vault', name: 'Renown Vault', x: -20.5, z: 24.6, range: 5.2, room: 'treasure' },
    { id: 'throne', name: 'Dragon Throne', x: 0, z: 27.6, range: 4.6, room: 'throne' },
    { id: 'forge', name: 'Palace Forge', x: -17, z: 6, range: 3.8, room: 'equipment', action: 'inventory' },
  ];

  let lastPlayer = null, lastHud = null, lastMounted = false, lastRoom = 'outside';
  let healToastT = 0, syncT = 0, hintShownFor = 0;
  let snap = null, panelSig = ''; // last syncPalace snapshot / panel render sig
  const level = () => snap?.level ?? 1;
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g,
    (c) => '&#' + c.charCodeAt(0) + ';');

  function applyProgression() {
    if (!snap) return;
    restoration.applyLevel(snap.level,
      snap.trophies.filter((t) => t.earned).map((t) => t.dungeonId));
    // Locked-wing doors are forced shut (they cannot be toggled).
    for (const d of doors) {
      if (!doorUnlocked(d.def.id, snap.level)) {
        d.state.target = 0; d.state.amount = 0;
      }
    }
  }

  function syncProgression(force = false) {
    const state = getState();
    if (!state) return snap;
    const before = snap ? snap.level + ':' +
      snap.trophies.filter((t) => t.earned).length : '';
    snap = syncPalace(state);
    const after = snap.level + ':' +
      snap.trophies.filter((t) => t.earned).length;
    if (force || before !== after) applyProgression();
    if (!panel.hidden) {
      // Re-render only when something the panel shows actually changed
      // (2 Hz sync must not reset scroll / recreate buttons under the
      // player's cursor).
      const sig = [snap.level, snap.renown.total, snap.canRestore,
        snap.trophies.filter((t) => t.earned).length,
        pendingCaches(state).join(',')].join(':');
      if (sig !== panelSig) { panelSig = sig; renderPanel(); }
    }
    return snap;
  }

  function doRestore() {
    const state = getState();
    if (!state) return null;
    const next = restoreNextLevel(state);
    if (!next) {
      lastHud?.toast('Not enough renown to restore the next wing yet', 3000, 'warning');
      return null;
    }
    persist();
    syncProgression(true);
    onRestore(next);
    const def = PALACE_LEVELS[next];
    lastHud?.toast(`🏰 Palace restored to Level ${next} — ${def.name}! ` +
      def.unlocks.join(' · '), 7000, 'discovery');
    panelSig = ''; if (!panel.hidden) renderPanel();
    return next;
  }

  function doClaimCache(lv) {
    const state = getState();
    if (!state) return null;
    const reward = claimPalaceCache(state, lv);
    if (!reward) return null;
    persist();
    grantCache(reward, `🏰 Renown cache (Palace Lv ${lv})`);
    panelSig = ''; if (!panel.hidden) renderPanel();
    return reward;
  }

  function renderPanel() {
    const state = getState();
    if (!state || !snap) { panel.hidden = true; return; }
    const def = PALACE_LEVELS[snap.level];
    const nextDef = snap.nextLevel ? PALACE_LEVELS[snap.nextLevel] : null;
    const caches = pendingCaches(state);
    const parts = snap.renown.parts;
    const partLine = [
      ['Dungeon bosses', parts.bosses], ['Replay clears', parts.replayClears],
      ['Quests', parts.quests], ['Treasures', parts.treasures],
      ['Dragons', parts.dragons], ['Legendaries', parts.legendaries],
    ].filter(([, v]) => v > 0)
      .map(([k, v]) => `${k} +${v}`).join(' · ') || 'No renown yet — defeat a dungeon boss!';
    const rooms = ['mission', 'equipment', 'healing', 'treasure', 'throne', 'sanctuary']
      .map((id) => {
        const open = roomUnlocked(id, snap.level);
        return `<div class="palace-room ${open ? '' : 'locked'}">
          ${open ? '✦' : '🔒'} ${esc(palaceRoomName(id))}
          ${open ? '' : `<span>restores at Palace Lv ${ROOM_MIN_LEVEL[id]}</span>`}</div>`;
      }).join('');
    panel.innerHTML = `
      <h3>🏰 Dragon Palace — Level ${snap.level}: ${esc(def.name)}</h3>
      <p>Renown <b>${snap.renown.total}</b>${nextDef
        ? ` / ${snap.nextThreshold} for Level ${snap.nextLevel} (${esc(nextDef.name)})`
        : ' — the palace is fully restored!'}</p>
      <div class="bar"><i style="width:${nextDef
        ? Math.min(100, Math.round(snap.renown.total / snap.nextThreshold * 100)) : 100}%;
        background:#e8b94f"></i></div>
      <p class="palace-parts">${esc(partLine)}</p>
      ${nextDef ? `<p><b>Next restoration unlocks:</b><br>
        ${nextDef.unlocks.map((u) => '✦ ' + esc(u)).join('<br>')}</p>` : ''}
      <div class="actions">
        ${nextDef ? `<button data-a="restore" ${snap.canRestore ? '' : 'disabled'}>
          ${snap.canRestore ? `Restore Level ${snap.nextLevel} — ${esc(nextDef.name)}`
            : `Restore Level ${snap.nextLevel} (need ${snap.nextThreshold - snap.renown.total} more renown)`}
          </button>` : '<button disabled>✦ Grand Palace complete</button>'}
        <button data-a="close">Close (G)</button>
      </div>
      ${caches.length ? `<p><b>Renown caches waiting:</b></p>
        <div class="actions">${caches.map((lv) =>
          `<button data-cache="${lv}">Claim Lv ${lv} cache · 🪙 ${PALACE_CACHES[lv].coins} · 💎 ${PALACE_CACHES[lv].crystals}</button>`).join('')}
        </div>` : ''}
      <h4>🏆 Dungeon Boss Trophies (${snap.trophies.filter((t) => t.earned).length}/5)</h4>
      ${snap.trophies.map((t) => `<div class="palace-trophy ${t.earned ? '' : 'locked'}">
        <span style="color:${t.color}">◆</span> <b>${esc(t.title)}</b> —
        ${t.earned ? `from ${esc(t.boss)} (${esc(t.element)})`
          : `defeat ${esc(t.boss)} to earn it`}</div>`).join('')}
      <h4>Rooms</h4>${rooms}
      <p class="lore">Sanctuary capacity grows with palace level — check the
        Dragon Sanctuary panel. Healing pool: ${healRateForLevel(snap.level)} HP/s.</p>`;
    panel.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => {
      b.blur();
      if (b.dataset.a === 'close') closePanel();
      else if (b.dataset.a === 'restore') doRestore();
    });
    panel.querySelectorAll('[data-cache]').forEach((b) => b.onclick = () => {
      b.blur(); doClaimCache(Number(b.dataset.cache));
    });
  }

  function openPanel() {
    panelSig = '';
    syncProgression(true);
    panel.hidden = false;
    document.exitPointerLock?.();
    renderPanel();
  }
  function closePanel() { panel.hidden = true; }

  const nearestDoor = (lx, lz, range) => {
    let best = null, bd = range;
    for (const d of doors) {
      const dist = Math.hypot(lx - d.def.x, lz - d.def.z);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  };
  const nearestStation = (lx, lz) => {
    let best = null, bd = 1e9;
    for (const st of STATIONS) {
      if (st.minLevel && level() < st.minLevel) continue;
      if (!roomUnlocked(st.room, level())) continue;
      const dist = Math.hypot(lx - st.x, lz - st.z);
      if (dist < st.range && dist < bd) { bd = dist; best = st; }
    }
    return best;
  };

  addEventListener('keydown', (e) => {
    if (e.repeat || e.target?.tagName === 'INPUT' || !lastPlayer) return;
    if (e.code === 'Escape' && !panel.hidden) { closePanel(); return; }
    if (e.code !== 'KeyG') return;
    const lx = lastPlayer.x - PALACE.x, lz = lastPlayer.z - PALACE.z;
    if (Math.abs(lx) > 62 || lz < -92 || lz > 52) return;
    if (!panel.hidden) { closePanel(); return; }
    // Stations win over doors when in reach (forge opens inventory).
    const st = lastMounted ? null : nearestStation(lx, lz);
    if (st) {
      if (st.action === 'inventory') {
        lastHud?.toast('⚒ Palace Forge — equip & forge-upgrade your gear', 3200);
        openInventory();
      } else openPanel();
      return;
    }
    const d = nearestDoor(lx, lz, lastMounted ? 8.5 : 4.6);
    if (!d) return;
    if (!doorUnlocked(d.def.id, level())) {
      const need = d.def.id === 'equipment' ? 2 : 3;
      lastHud?.toast(`🔒 ${d.def.name} is ruined shut — restore the palace ` +
        `to Level ${need} at the Mission Board (renown from dungeon bosses ` +
        `& achievements)`, 4600, 'warning');
      return;
    }
    if (doorIsOpen(d.state) && doorwayBlocked(d.def, lx, lz)) {
      lastHud?.toast('Stand clear of the doorway to close it', 2200, 'warning');
      return;
    }
    toggleDoor(d.state);
  });

  function update(dt, t, player, opts = {}) {
    lastPlayer = player; lastHud = opts.hud || lastHud;
    lastMounted = !!opts.mounted;
    const lx = player.x - PALACE.x, lz = player.z - PALACE.z;
    const nearPalace = Math.abs(lx) < 66 && lz > -96 && lz < 56 && player.y < PALACE.y + 34;

    // Progression sync at 2 Hz (trophies/renown change outside the
    // palace); first sync also applies a returning player's level.
    syncT -= dt;
    if (syncT <= 0) { syncT = 0.5; syncProgression(); }

    for (const d of doors) {
      stepDoor(d.state, dt);
      d.collider.enabled = doorColliderEnabled(d.state);
      const ang = d.state.amount * 1.82;
      for (const leaf of d.leaves) leaf.hinge.rotation.y = leaf.swing * ang;
    }
    // fountain + healing + flame animation (cheap, always on)
    water.rotation.z = t * 0.12;
    jets.scale.y = 1 + Math.sin(t * 3.2) * 0.07;
    healRing.scale.setScalar(1 + Math.sin(t * 2.4) * 0.05);
    healRing.material.opacity = 0.55 + Math.sin(t * 2.4) * 0.25;
    flames.forEach((f, i) => {
      f.scale.set(1 + Math.sin(t * 11 + i * 2.4) * 0.16, 1 + Math.sin(t * 13 + i) * 0.22, 1);
    });
    grandFalls.forEach((f, i) => { f.material.opacity = 0.42 + Math.sin(t * 2.6 + i * 2) * 0.1; });
    { // magical palace lighting swells at night, softens by day
      const elev = Math.sin(((t % 240) / 240) * Math.PI * 2 - 0.6);
      const night = Math.min(1, Math.max(0, 0.5 - elev));
      for (const l of grandLights) l.intensity = 240 + night * 620;
    }
    if (nearPalace) restoration.update(t);
    // Stage 12: whole palace culls when far away (fog hides it anyway).
    group.visible = Math.abs(lx) < 190 && Math.abs(lz) < 190;

    if (!nearPalace) { prompt.hidden = true; if (!panel.hidden) closePanel(); return lastRoom; }
    const room = palaceRoomAt(lx, lz);
    if (room !== lastRoom) {
      if (room !== 'outside' && opts.hud) {
        const locked = !roomUnlocked(room, level());
        opts.hud.toast((locked ? '🔒 ' : '🏰 ') + palaceRoomName(room) +
          (locked ? ` — restores at Palace Lv ${ROOM_MIN_LEVEL[room]}` : ''),
          2600, locked ? 'warning' : 'discovery');
      }
      lastRoom = room;
      // One hint per eligible level when entering the palace.
      if (room !== 'outside' && snap?.canRestore && hintShownFor !== snap.eligible) {
        hintShownFor = snap.eligible;
        opts.hud?.toast(`🏰 Renown ${snap.renown.total} — you can restore the ` +
          `palace to Level ${snap.nextLevel} at the Mission Board!`, 5600, 'discovery');
      }
    }
    // Healing pool: recover HP while standing in the ring (rate grows
    // with palace level — Royal Restoration strengthens it).
    if (room === 'healing' && opts.hud && Math.hypot(lx - 20, lz - 6) < 5.2) {
      const s = opts.hud.state, max = s.maxHp || 100;
      if (s.hp < max) {
        s.hp = Math.min(max, s.hp + healRateForLevel(level()) * dt);
        healToastT -= dt;
        if (healToastT <= 0) { healToastT = 2.5; opts.hud.update(); }
      }
    }
    if (panel.hidden && !opts.suppressPrompt &&
        Math.abs(player.y - PALACE.y) < 6) {
      const st = lastMounted ? null : nearestStation(lx, lz);
      const d = nearestDoor(lx, lz, lastMounted ? 8.5 : 4.6);
      if (st) {
        prompt.textContent = `G — ${st.name}` +
          (snap?.canRestore && st.id.startsWith('mission')
            ? ` · 🏰 restoration ready!` : '');
        prompt.hidden = false;
      } else if (d) {
        prompt.textContent = doorUnlocked(d.def.id, level())
          ? `G — ${doorIsOpen(d.state) ? 'Close' : 'Open'} ${d.def.name}`
          : `🔒 ${d.def.name} — ruined (Palace Lv ${d.def.id === 'equipment' ? 2 : 3})`;
        prompt.hidden = false;
      } else prompt.hidden = true;
    } else prompt.hidden = true;
    return room;
  }

  return {
    group, doors, update, restoration, stations: STATIONS,
    landmark: { name: 'Dragon Palace', x: PALACE.x, z: PALACE.z - 40 },
    roomAtWorld: (x, z) => palaceRoomAt(x - PALACE.x, z - PALACE.z),
    setDoor(id, open) {
      const d = doors.find((o) => o.def.id === id);
      if (d) { d.state.target = open ? 1 : 0; d.state.amount = open ? 1 : 0; }
    },
    // Stage 10 progression API (UI + headless checks)
    get level() { return level(); },
    get panel() { return panel; },
    snapshot: () => syncProgression(),
    restore: doRestore,
    claimCache: doClaimCache,
    openPanel, closePanel,
    dispose() {
      restoration.dispose();
      prompt.remove(); panel.remove();
      group.removeFromParent();
    },
  };
}
