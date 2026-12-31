import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALACE_TROPHIES } from './palace-progression.js';

// Stage 10 palace restoration visuals: ruined sections (rubble, vines,
// chained doors) that are replaced wing by wing as the palace level
// rises, throne improvements, elemental dragon areas, extra sanctuary
// perch bars/roost platforms matching the new stable slots, and the
// five dungeon-boss trophy pedestals in the Throne Room.
//
// Static decor is merged per colour per level-group (palace-style bag),
// so restoration adds only a handful of draw calls. Animated pieces
// (trophy crystals, elemental rings, grand halo) are individual meshes.

const C = {
  gold: '#e8b94f', trim: '#ff9ec4', wallPink: '#ffd9e8', cream: '#fff8ec',
  carpet: '#b03a6e', wood: '#8a5a3a', woodDark: '#5f3d26', stone: '#b8a8c8',
  rubble: '#9a8aa8', vine: '#3f9e57', iron: '#565e70', lavender: '#c9a8ff',
  hedge: '#3f9e57', blossom: '#ffb7d5', water: '#63e0ff',
};

function bagFor(group) {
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
  return {
    add,
    B: (c, w, h, d, x, y, z, o) => add(c, new THREE.BoxGeometry(w, h, d), x, y, z, o),
    Cyl: (c, r1, r2, h, x, y, z, o = {}) =>
      add(c, new THREE.CylinderGeometry(r1, r2, h, o.n || 12), x, y, z, o),
    Cone: (c, r, h, x, y, z, o = {}) =>
      add(c, new THREE.ConeGeometry(r, h, o.n || 10), x, y, z, o),
    Sph: (c, r, x, y, z, o = {}) =>
      add(c, new THREE.SphereGeometry(r, 12, 9), x, y, z, o),
    Tor: (c, r, tube, x, y, z, o = {}) =>
      add(c, new THREE.TorusGeometry(r, tube, 8, 28, o.arc || Math.PI * 2), x, y, z, o),
    Oct: (c, r, x, y, z, o = {}) =>
      add(c, new THREE.OctahedronGeometry(r), x, y, z, o),
    flush() {
      for (const [k, list] of bag) {
        const [color, glow] = k.split('|');
        const mesh = new THREE.Mesh(mergeGeometries(list),
          new THREE.MeshLambertMaterial({
            color, emissive: color, emissiveIntensity: +glow, flatShading: true,
          }));
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      bag.clear();
    },
  };
}

// Trophy pedestal positions along the Throne Room side walls.
export const TROPHY_SPOTS = [
  { x: -8.6, z: 17.2 }, { x: -8.6, z: 21 }, { x: -8.6, z: 24.8 },
  { x: 8.6, z: 17.2 }, { x: 8.6, z: 21 },
];

export function createRestoration(parent) {
  const root = new THREE.Group();
  root.name = 'palace-restoration';
  parent.add(root);
  const groups = {};   // restored decor per level (visible level >= n)
  const ruins = {};    // ruined decor per wing (visible until restored)
  for (let l = 2; l <= 6; l++) {
    groups[l] = new THREE.Group(); groups[l].name = 'palace-restored-' + l;
    root.add(groups[l]);
  }
  for (const wing of ['equipment', 'treasure', 'throne', 'sanctuary', 'courtyard']) {
    ruins[wing] = new THREE.Group(); ruins[wing].name = 'palace-ruin-' + wing;
    root.add(ruins[wing]);
  }

  const rubble = (bag, x, z, n = 7, spread = 1.6) => {
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + x, r = spread * (0.35 + (i % 3) * 0.3);
      bag.Oct(i % 2 ? C.rubble : C.stone, 0.32 + (i % 3) * 0.16,
        x + Math.cos(a) * r, 0.28, z + Math.sin(a) * r, { ry: a });
    }
    bag.Cone(C.rubble, spread * 0.8, 0.9, x, 0.45, z, { n: 9 });
  };
  const vines = (bag, x, z, h = 5) => {
    for (let i = 0; i < 5; i++)
      bag.Sph(i % 2 ? C.vine : C.hedge, 0.42, x + Math.sin(i * 1.7) * 0.3,
        0.8 + i * (h / 5), z + Math.cos(i * 2.1) * 0.3);
  };
  const banner = (bag, x, y, z, ry, color = C.carpet, h = 4.6) => {
    bag.B(color, 1.7, h, 0.12, x, y, z, { ry });
    bag.B(C.gold, 1.7, 0.35, 0.14, x, y - h / 2 + 0.2, z, { ry });
    bag.Oct(C.gold, 0.42, x, y + 0.7, z, { ry, glow: 0.4 });
  };
  const perchBar = (bag, x, z, ry) => {
    // Posts + horizontal bar at baby-perch height (slot y 4.85).
    const dx = Math.cos(ry), dz = -Math.sin(ry);
    for (const s of [-1, 1])
      bag.Cyl(C.woodDark, 0.3, 0.44, 4.7, x + dx * s * 1.9, 2.35, z + dz * s * 1.9, { n: 9 });
    bag.Cyl(C.wood, 0.24, 0.24, 4.4, x, 4.7, z, { rz: Math.PI / 2, ry, n: 9 });
    bag.Sph(C.gold, 0.34, x + dx * 2.2, 4.7, z + dz * 2.2, { glow: 0.3 });
    bag.Sph(C.gold, 0.34, x - dx * 2.2, 4.7, z - dz * 2.2, { glow: 0.3 });
  };
  const roost = (bag, x, z) => {
    // Raised adult sky-roost platform (slot y 3.1).
    bag.Cyl(C.stone, 0.85, 1.25, 3.1, x, 1.55, z, { n: 12 });
    bag.Cyl(C.cream, 2.5, 2.1, 0.42, x, 3.05, z, { n: 18 });
    bag.Tor('#c9a86a', 1.85, 0.4, x, 3.42, z, { rx: Math.PI / 2 });
    bag.Tor(C.trim, 2.5, 0.14, x, 3.28, z, { rx: Math.PI / 2 });
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      bag.Sph(C.gold, 0.2, x + Math.cos(a) * 2.5, 3.55, z + Math.sin(a) * 2.5, { glow: 0.55 });
    }
  };

  // ---- ruins (what restoration removes) -------------------------------
  {
    const bag = bagFor(ruins.equipment);
    rubble(bag, -13, 6, 9, 2); rubble(bag, -24, 11, 7, 1.6);
    vines(bag, -28.8, 1.5, 6); vines(bag, -11, 12.8, 5);
    bag.Cyl(C.stone, 0.5, 0.62, 3.4, -18, 1.7, 10.5, { rz: 0.22, n: 10 }); // fallen pillar
    bag.flush();
  }
  {
    const bag = bagFor(ruins.treasure);
    rubble(bag, -20, 18, 9, 2.2); rubble(bag, -27, 29, 7, 1.6);
    vines(bag, -29, 32.5, 6); vines(bag, -12.5, 15.5, 5);
    bag.flush();
  }
  {
    const bag = bagFor(ruins.throne);
    rubble(bag, -6.5, 31.5, 6, 1.3); rubble(bag, 6.8, 16.5, 6, 1.3);
    vines(bag, -10.3, 32.8, 6); vines(bag, 10.3, 15.2, 5);
    bag.flush();
  }
  {
    const bag = bagFor(ruins.sanctuary);
    rubble(bag, 12.8, 31.8, 7, 1.5); rubble(bag, 28.2, 16.2, 6, 1.3);
    vines(bag, 29, 32.8, 6);
    bag.flush();
  }
  {
    const bag = bagFor(ruins.courtyard);
    rubble(bag, -20, -28, 7, 1.7); rubble(bag, 21, -9, 7, 1.7);
    vines(bag, -33.2, -20, 7); vines(bag, 33.2, -26, 7);
    bag.flush();
  }

  // ---- lock barriers on ruined-wing doors -----------------------------
  const locks = {};
  const lockBarrier = (key, x, z, ry) => {
    const g = new THREE.Group(); g.name = 'palace-lock-' + key;
    const bag = bagFor(g);
    // Crossed chains + rubble + warning crystal in the doorway.
    for (const s of [-1, 1])
      bag.Cyl(C.iron, 0.09, 0.09, 4.6, 0, 2.1, 0, { rz: s * 0.85, ry, n: 6 });
    bag.Oct('#ff9ec4', 0.5, 0, 2.2, 0, { glow: 0.9 });
    bag.Tor(C.gold, 0.62, 0.1, 0, 2.2, 0, { ry });
    rubble(bag, 0, 0, 6, 1.5);
    bag.flush();
    g.position.set(x, 0, z);
    root.add(g);
    locks[key] = g;
  };
  lockBarrier('equipment', -9, 6, Math.PI / 2);
  lockBarrier('treasure', -20, 14, 0);
  lockBarrier('treasure-side', -11, 24, Math.PI / 2);

  // ---- L2 First Restoration: Equipment Room + west perches ------------
  {
    const bag = bagFor(groups[2]);
    // Forge glow + gold trim + banners in the Equipment Room
    bag.B('#ff8a3d', 2.4, 1.5, 1.6, -27.5, 0.9, 12.6, { glow: 0.95 });
    bag.Cyl(C.iron, 0.5, 0.7, 3.6, -27.5, 3.4, 12.6, { n: 10 });
    banner(bag, -19.5, 5.8, 13.4, 0, '#3a6eb0');
    banner(bag, -29.4, 5.8, 6, Math.PI / 2, '#3a6eb0');
    for (let i = 0; i < 4; i++)
      bag.Oct('#9fe8ff', 0.34, -24 + i * 2.6, 1.5, 1.2, { glow: 0.8 });
    // Sanctuary west perch bar (perch-w1/w2 slots)
    perchBar(bag, 12.6, 24, Math.PI / 2);
    // Courtyard flower beds restored
    for (const [x, z] of [[-20, -28], [21, -9], [-20, -9], [20, -28]]) {
      bag.B(C.hedge, 5, 0.8, 1.6, x, 0.4, z);
      for (let i = -2; i <= 2; i++)
        bag.Sph(i % 2 ? '#ff6fae' : '#ffd84a', 0.3, x + i * 1.1, 0.95, z, { glow: 0.35 });
    }
    bag.flush();
  }

  // ---- L3 Treasure Wing: vault, sky roost, Mission Board II -----------
  {
    const bag = bagFor(groups[3]);
    // Extra treasure: gold piles, gem pedestals, vault ring
    for (const [x, z, r, h] of [[-17, 19, 2, 1.3], [-25, 27.5, 2.4, 1.6], [-15.5, 26, 1.6, 1]]) {
      bag.Cone(C.gold, r, h, x, h / 2, z, { n: 16, glow: 0.25 });
    }
    bag.Tor(C.gold, 2.6, 0.22, -20.5, 3.4, 32.9, { glow: 0.5 });
    bag.Oct('#b45cff', 0.8, -20.5, 3.4, 32.9, { glow: 1.1 });
    banner(bag, -20.5, 6, 15.2, Math.PI, '#7a4a8b');
    // Mission Board II (gold board beside the first)
    bag.B(C.woodDark, 5.6, 3.6, 0.35, 5.4, 3.2, 13.4);
    bag.B('#ffe9a8', 5.1, 3.1, 0.16, 5.4, 3.2, 13.18, { glow: 0.35 });
    for (let i = 0; i < 6; i++)
      bag.B(['#ffd9e8', '#c9ecff', '#d9ffd9'][i % 3], 1.15, 1.3, 0.06,
        3.9 + (i % 3) * 1.55, 3.9 - Math.floor(i / 3) * 1.5, 13.05);
    // Sanctuary sky roost + east perch (roost-nw, perch-e1)
    roost(bag, 14.6, 16.6);
    perchBar(bag, 28.4, 20.5, Math.PI / 2);
    bag.flush();
  }

  // ---- L4 Royal Restoration: throne + healing + garden ----------------
  {
    const bag = bagFor(groups[4]);
    // Throne dais steps, gold carpet trim, tall banners, extra braziers
    bag.B(C.cream, 12.5, 0.22, 8.5, 0, 0.11, 29.5);
    bag.B(C.gold, 4.9, 0.1, 13.5, 0, 0.24, 20.5, { glow: 0.2 });
    banner(bag, -10.4, 5.9, 27, Math.PI / 2, C.carpet, 5.6);
    banner(bag, 10.4, 5.9, 27, Math.PI / 2, C.carpet, 5.6);
    for (const s of [-1, 1]) {
      bag.Cyl(C.iron, 0.3, 0.52, 1.5, s * 5.5, 0.75, 20.5, { n: 10 });
      bag.Cyl(C.gold, 0.82, 0.44, 0.55, s * 5.5, 1.75, 20.5, { n: 12 });
      bag.Cone('#ff9a3d', 0.5, 1.6, s * 5.5, 2.75, 20.5, { n: 9, glow: 1.1 });
    }
    // Healing Hall: crystal ring + herb arches
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      bag.Oct('#7dffc9', 0.42, 20 + Math.cos(a) * 5.6, 1.1, 6 + Math.sin(a) * 5.6, { glow: 0.95 });
    }
    // Sanctuary elemental garden planters (garden cushions)
    for (const [x, z] of [[15.4, 20.9], [20.5, 19.4], [25.6, 20.9]]) {
      bag.Cyl(C.wood, 0.85, 1, 0.8, x, 0.4, z, { n: 12 });
      bag.Sph(C.hedge, 0.95, x, 1.25, z);
      bag.Sph(C.blossom, 0.6, x + 0.55, 1.65, z + 0.3);
      bag.Sph('#ffd84a', 0.34, x - 0.6, 1.55, z - 0.25, { glow: 0.4 });
    }
    bag.flush();
  }

  // ---- L5 Elemental Sanctuary ------------------------------------------
  const elementalRings = [];
  {
    const bag = bagFor(groups[5]);
    roost(bag, 13.8, 31.6);
    perchBar(bag, 28.4, 27.5, Math.PI / 2);
    perchBar(bag, 20.5, 15.6, 0);
    // Fire / ice / storm dragon areas: pads + crystals (rings animated)
    const areas = [
      { x: 12.9, z: 17.6, color: '#ff8a3d', pad: '#7a3a1e' },
      { x: 28.1, z: 16.4, color: '#9fe8ff', pad: '#3a6e9e' },
      { x: 20.5, z: 24, color: '#b45cff', pad: '#4a2f82' },
    ];
    for (const a of areas) {
      bag.Cyl(a.pad, 1.9, 2.1, 0.22, a.x, 0.16, a.z, { n: 18 });
      for (let i = 0; i < 5; i++) {
        const ang = i / 5 * Math.PI * 2;
        bag.Oct(a.color, 0.34, a.x + Math.cos(ang) * 1.65, 0.65,
          a.z + Math.sin(ang) * 1.65, { glow: 1 });
      }
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.55, 0.09, 8, 36).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.8 }));
      ring.position.set(a.x, 0.42, a.z);
      groups[5].add(ring);
      elementalRings.push(ring);
    }
    bag.flush();
  }

  // ---- L6 Grand Palace ---------------------------------------------------
  let halo = null;
  {
    const bag = bagFor(groups[6]);
    // Grand arch + crystal spires behind the throne
    bag.Tor(C.gold, 4.6, 0.34, 0, 5.2, 32.6, { arc: Math.PI, glow: 0.45 });
    for (const s of [-1, 1]) {
      bag.Oct('#ff9ec4', 0.85, s * 4.6, 5.4, 32.6, { glow: 1 });
      bag.Cyl(C.cream, 0.55, 0.72, 5.2, s * 4.6, 2.6, 32.6, { n: 12 });
      bag.Cone(C.trim, 0.9, 2.6, s * 7.6, 6.4, 31.5, { n: 10, glow: 0.3 });
    }
    bag.Oct(C.gold, 1.05, 0, 10, 32.6, { glow: 1.2 });
    // Fountain gold ring + courtyard banners
    bag.Tor(C.gold, 7.4, 0.2, 0, 1.32, -18, { rx: Math.PI / 2, glow: 0.5 });
    banner(bag, -7.5, 8.6, -2.7, Math.PI, C.carpet, 5.4);
    banner(bag, 7.5, 8.6, -2.7, Math.PI, '#3a6eb0', 5.4);
    // Grand perch bar (perch-grand slot)
    perchBar(bag, 24.8, 32, 0);
    bag.flush();
    halo = new THREE.Mesh(
      new THREE.TorusGeometry(2.3, 0.12, 8, 44),
      new THREE.MeshBasicMaterial({ color: '#ffd85a', transparent: true, opacity: 0.85 }));
    halo.position.set(0, 7.6, 31.2);
    groups[6].add(halo);
  }

  // ---- trophy pedestals (always present; crystals when earned) ---------
  const trophyGroup = new THREE.Group();
  trophyGroup.name = 'palace-trophies';
  root.add(trophyGroup);
  const trophyCrystals = new Map();
  {
    const bag = bagFor(trophyGroup);
    PALACE_TROPHIES.forEach((t, i) => {
      const s = TROPHY_SPOTS[i];
      bag.Cyl(C.cream, 0.72, 0.95, 1.7, s.x, 0.85, s.z, { n: 12 });
      bag.Cyl(t.color, 0.8, 0.8, 0.22, s.x, 1.8, s.z, { n: 12, glow: 0.35 });
      bag.B(C.gold, 1.15, 0.5, 0.12, s.x + (s.x < 0 ? 0.85 : -0.85), 1.05, s.z,
        { ry: Math.PI / 2 });
    });
    bag.flush();
    PALACE_TROPHIES.forEach((t, i) => {
      const s = TROPHY_SPOTS[i];
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62).scale(1, 1.65, 1),
        new THREE.MeshLambertMaterial({
          color: t.color, emissive: t.color, emissiveIntensity: 0.95, flatShading: true,
        }));
      crystal.position.set(s.x, 2.85, s.z);
      crystal.visible = false;
      trophyGroup.add(crystal);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.07, 8, 32).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: t.color, transparent: true, opacity: 0.75 }));
      ring.position.set(s.x, 2.05, s.z);
      ring.visible = false;
      trophyGroup.add(ring);
      trophyCrystals.set(t.dungeonId, { crystal, ring, baseY: 2.85, phase: i * 1.3 });
    });
  }

  let level = 1;
  function applyLevel(nextLevel, earnedTrophies = []) {
    level = Math.min(6, Math.max(1, Math.floor(nextLevel) || 1));
    for (let l = 2; l <= 6; l++) groups[l].visible = level >= l;
    ruins.equipment.visible = level < 2;
    ruins.treasure.visible = level < 3;
    ruins.throne.visible = level < 4;
    ruins.sanctuary.visible = level < 5;
    ruins.courtyard.visible = level < 2;
    locks.equipment.visible = level < 2;
    locks.treasure.visible = level < 3;
    locks['treasure-side'].visible = level < 3;
    const earned = new Set(earnedTrophies);
    for (const [id, t] of trophyCrystals) {
      t.crystal.visible = earned.has(id);
      t.ring.visible = earned.has(id);
    }
    return level;
  }
  applyLevel(1, []);

  function update(t) {
    for (const [, o] of trophyCrystals) {
      if (!o.crystal.visible) continue;
      o.crystal.rotation.y = t * 0.9 + o.phase;
      o.crystal.position.y = o.baseY + Math.sin(t * 1.8 + o.phase) * 0.14;
      o.ring.material.opacity = 0.55 + Math.sin(t * 2.4 + o.phase) * 0.25;
    }
    if (groups[5].visible)
      elementalRings.forEach((r, i) => {
        r.scale.setScalar(1 + Math.sin(t * 2.2 + i * 2.1) * 0.07);
        r.material.opacity = 0.62 + Math.sin(t * 2.2 + i * 2.1) * 0.24;
      });
    if (halo && groups[6].visible) {
      halo.rotation.y = t * 0.45;
      halo.position.y = 7.6 + Math.sin(t * 1.4) * 0.16;
    }
  }

  function dispose() {
    root.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material])
        .forEach((m) => m.dispose());
    });
    root.removeFromParent();
  }

  return { root, groups, ruins, locks, trophyCrystals, applyLevel, update, dispose,
    get level() { return level; } };
}
