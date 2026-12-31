// V10.4 main-world environment polish — pure placement data + clearance
// rules, no THREE/DOM imports so tests can verify every landmark, path,
// bridge, landing platform and scatter point before it is rendered.
//
// Placement contract (the V8.3 leak lesson, enforced here):
//  - every ground item belongs to exactly one region and regionAt()
//    must agree with that region (no scatter leaking across borders);
//  - nothing solid sits in a keep-out: palace plateau/precinct, dungeon
//    entrance clearings, building pads, fast-travel points, spawn, or
//    the corridor centrelines players/dragons travel along;
//  - landing platforms are wider than the largest dragon's 19.2
//    wingspan, so a dragon can land, turn and take off again.
import { regionAt, FAST_TRAVEL_POINTS } from './regions.js';

export const LARGEST_WINGSPAN = 19.2;

// Solid keep-outs: {x,z,r} circles nothing new may intrude into.
export const KEEP_OUTS = [
  { id: 'spawn', x: 0, z: 0, r: 16 },
  // Dungeon entrances (adventure/core.js DUNGEONS) + approach clearing.
  { id: 'mossy-hollow', x: -38, z: -30, r: 20 },
  { id: 'frostfall-crypt', x: 34, z: -268, r: 20 },
  { id: 'ember-forge', x: -268, z: 58, r: 20 },
  { id: 'sunken-tomb', x: 268, z: 72, r: 20 },
  // Region centres / villages and major structure pads.
  { id: 'frozen-center', x: 0, z: -235, r: 26 },
  { id: 'ice-castle', x: -46, z: -266, r: 29 },
  { id: 'volcano-crater', x: -250, z: 10, r: 34 },
  { id: 'desert-center', x: 235, z: 40, r: 27 },
  { id: 'pyramid-a', x: 268, z: -14, r: 33 },
  { id: 'pyramid-b', x: 300, z: 64, r: 27 },
  ...FAST_TRAVEL_POINTS.filter(p => p.y === undefined)
    .map(p => ({ id: 'ft-' + p.id, x: p.x, z: p.z, r: 13 })),
];
// Palace plateau + grand precinct rectangle (world coords, V10.3).
export const PALACE_RECT = { x1: -60, z1: 73, x2: 60, z2: 217 };
// Travel corridors (terrain.js CORRIDORS centrelines) kept clear.
export const CORRIDOR_SEGS = [
  [0, 0, 0, -235], [0, 0, -235, 30], [0, 0, 235, 40],
  [0, -235, -46, -266], [0, -235, 42, -262], [0, -235, 55, -215],
  [-204, 26, -186, -46], [235, 40, 202, 92], [235, 40, 262, 104],
  [0, 60, 0, 124], // palace approach avenue
];
export const CORRIDOR_CLEARANCE = 11;

export function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}
// True when a solid of radius r at (x,z) clears every keep-out, the
// palace rectangle and all corridor centrelines.
export function clearsKeepOuts(x, z, r = 0) {
  if (x + r > PALACE_RECT.x1 && x - r < PALACE_RECT.x2 &&
      z + r > PALACE_RECT.z1 && z - r < PALACE_RECT.z2) return false;
  for (const k of KEEP_OUTS)
    if (Math.hypot(x - k.x, z - k.z) < k.r + r) return false;
  for (const s of CORRIDOR_SEGS)
    if (segDist(x, z, ...s) < CORRIDOR_CLEARANCE + r) return false;
  return true;
}

// New exploration landmarks, one clear identity each. `r` is the solid
// footprint radius registered as a collider (0 = walk-through decor).
export const LANDMARKS = [
  { id: 'emerald-ruined-tower', kind: 'tower', region: 'emerald', x: -98, z: 58, r: 5, color: '#8d89a0', accent: '#5cbc4e' },
  { id: 'emerald-giant-crystal', kind: 'crystal', region: 'emerald', x: 98, z: -72, r: 4, color: '#35e8ff' },
  { id: 'emerald-dragon-statue', kind: 'statue', region: 'emerald', x: 78, z: 128, r: 4, color: '#9a8ab0', accent: '#ffd84a' },
  { id: 'emerald-hidden-cave', kind: 'cave', region: 'emerald', x: -112, z: -48, r: 6, color: '#6a5a72' },
  { id: 'emerald-shrine', kind: 'shrine', region: 'emerald', x: -72, z: 132, r: 4, color: '#b45cff' },
  { id: 'frozen-abandoned-tower', kind: 'tower', region: 'frozen', x: -98, z: -302, r: 5, color: '#c4dcf2', accent: '#7fb8e8' },
  { id: 'frozen-giant-crystal', kind: 'crystal', region: 'frozen', x: -72, z: -182, r: 4, color: '#bfe8ff' },
  { id: 'frozen-dragon-statue', kind: 'statue', region: 'frozen', x: 98, z: -292, r: 4, color: '#a8c8e0', accent: '#35e8ff' },
  { id: 'frozen-ruins', kind: 'ruins', region: 'frozen', x: 88, z: -168, r: 6, color: '#9ab4cc' },
  { id: 'volcanic-ruins', kind: 'ruins', region: 'volcanic', x: -312, z: -62, r: 6, color: '#4a3a3a' },
  { id: 'volcanic-giant-crystal', kind: 'crystal', region: 'volcanic', x: -162, z: 98, r: 4, color: '#ff7a2a' },
  { id: 'volcanic-dragon-statue', kind: 'statue', region: 'volcanic', x: -302, z: 112, r: 4, color: '#3a3238', accent: '#ff9a3d' },
  { id: 'volcanic-hidden-cave', kind: 'cave', region: 'volcanic', x: -148, z: -78, r: 6, color: '#2e2622' },
  { id: 'desert-ruins', kind: 'ruins', region: 'desert', x: 322, z: -62, r: 6, color: '#d8b878' },
  { id: 'desert-giant-crystal', kind: 'crystal', region: 'desert', x: 162, z: 112, r: 4, color: '#ffd84a' },
  { id: 'desert-abandoned-tower', kind: 'tower', region: 'desert', x: 332, z: 132, r: 5, color: '#e2c07c', accent: '#c96a3a' },
  { id: 'desert-shrine', kind: 'shrine', region: 'desert', x: 150, z: -52, r: 4, color: '#ff9a3d' },
  { id: 'south-dragon-statue', kind: 'statue', region: 'emerald', x: -88, z: 190, r: 4, color: '#8d89a0', accent: '#ff8fc0' },
  { id: 'south-giant-crystal', kind: 'crystal', region: 'emerald', x: 76, z: 214, r: 4, color: '#ff8fc0' },
];

// Stone pathways connecting palace, villages and dungeon approaches.
// Rendered as flat instanced slabs following terrain height; they are
// decoration only (no colliders), so they can never block travel.
export const PATHS = [
  { id: 'palace-avenue', from: [0, 58], to: [0, 80], width: 7 },
  { id: 'emerald-to-frozen', from: [6, -30], to: [6, -208], width: 5 },
  { id: 'emerald-to-volcanic', from: [-30, 8], to: [-196, 34], width: 5 },
  { id: 'emerald-to-desert', from: [30, 12], to: [204, 42], width: 5 },
  { id: 'frozen-to-crypt', from: [14, -246], to: [28, -262], width: 5 },
  { id: 'desert-to-tomb', from: [248, 56], to: [262, 68], width: 5 },
  { id: 'volcanic-to-forge', from: [-246, 44], to: [-262, 54], width: 5 },
  { id: 'emerald-to-mossy', from: [-16, -14], to: [-32, -26], width: 5 },
];
// Bridges: river crossing on the emerald river + frozen-lake causeway.
// Deck height is resolved against terrain at render time.
export const BRIDGES = [
  { id: 'river-bridge', x: 26, z: 18, length: 30, width: 7, angle: Math.PI / 2 },
  { id: 'lake-causeway', x: 55, z: -215, length: 44, width: 8, angle: 0.5 },
  { id: 'south-bridge', x: -84, z: 118, length: 26, width: 6, angle: 0.9 },
];

// Wide dragon landing platforms (mountain/south/frozen/desert/volcanic).
// Diameter must exceed the largest wingspan with turning margin.
export const LANDING_PADS = [
  { id: 'south-hill-pad', region: 'emerald', x: 84, z: 196, r: 13 },
  { id: 'frozen-pad', region: 'frozen', x: -126, z: -232, r: 13 },
  { id: 'volcanic-pad', region: 'volcanic', x: -156, z: -96, r: 13 },
  { id: 'desert-pad', region: 'desert', x: 156, z: -38, r: 13 },
  { id: 'west-meadow-pad', region: 'emerald', x: -96, z: 120, r: 12 },
];
// New floating islets (sky region) with full-size landing tops.
export const SKY_ISLETS = [
  { id: 'west-islet', x: -142, y: 56, z: -118, r: 13, color: '#35e8ff' },
  { id: 'east-islet', x: 142, y: 58, z: -58, r: 13, color: '#ff8fc0' },
  { id: 'south-islet', x: 0, y: 72, z: 44, r: 14, color: '#b45cff' },
];
// Distant mountain-range silhouettes ringing the continent (outside the
// playable radius, no colliders, purely to close the horizon).
export const MOUNTAIN_RING = Array.from({ length: 26 }, (_, i) => {
  const a = (i / 26) * Math.PI * 2 + 0.12;
  const rad = 500 + ((i * 53) % 90);
  return { x: Math.cos(a) * rad, z: Math.sin(a) * rad,
    r: 55 + ((i * 37) % 45), h: 70 + ((i * 61) % 80), snow: i % 3 === 0 };
});

// Deterministic scatter generator. `heightAt` is injected so this module
// stays THREE-free; the renderer and the tests share the exact points.
export function generateScatter(heightAt) {
  let seed = 20270101;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const slopeAt = (x, z) => {
    const e = 2;
    return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z),
      heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
  };
  const CENTERS = { emerald: [0, 40], frozen: [0, -235], volcanic: [-235, 30], desert: [235, 40] };
  function place(region, count, o = {}) {
    const [cx, cz] = CENTERS[region], out = [];
    let guard = count * 60;
    while (out.length < count && guard-- > 0) {
      const a = rng() * Math.PI * 2, d = (o.minR || 24) + Math.sqrt(rng()) * ((o.radius || 165) - (o.minR || 24));
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (Math.hypot(x, z) > 392) continue;
      if (regionAt(x, z).id !== region) continue; // never leak regions
      const y = heightAt(x, z);
      if (y < (o.minH ?? 2.6) || y > (o.maxH ?? 34)) continue;
      if (slopeAt(x, z) > (o.maxSlope ?? 0.55)) continue;
      if (!clearsKeepOuts(x, z, o.clear ?? 1.2)) continue;
      if (LANDMARKS.some(l => Math.hypot(x - l.x, z - l.z) < l.r + 5)) continue;
      if (LANDING_PADS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 4)) continue;
      out.push({ x, y, z, s: (o.minS ?? 0.8) + rng() * ((o.maxS ?? 1.7) - (o.minS ?? 0.8)),
        ry: rng() * Math.PI * 2, sy: 0.85 + rng() * 0.45, v: Math.floor(rng() * 4) });
    }
    return out;
  }
  return {
    // Large stylised + magical glowing trees, region-appropriate.
    glowTrees: [
      ...place('emerald', 46, { radius: 190, minS: 1.3, maxS: 2.4 }),
      ...place('frozen', 26, { radius: 150, minS: 1.2, maxS: 2.1 }),
      ...place('desert', 18, { radius: 150, minS: 1.1, maxS: 1.9 }),
    ],
    palms: place('desert', 70, { radius: 160, minS: 0.9, maxS: 1.7, maxSlope: 0.45 }),
    mushrooms: [
      ...place('emerald', 130, { radius: 185, minS: 0.7, maxS: 1.9 }),
      ...place('frozen', 40, { radius: 145, minS: 0.7, maxS: 1.5 }),
    ],
    bushes: [
      ...place('emerald', 220, { radius: 195, minS: 0.8, maxS: 1.8 }),
      ...place('frozen', 70, { radius: 150 }),
      ...place('desert', 80, { radius: 155, maxSlope: 0.5 }),
      ...place('volcanic', 40, { radius: 150 }),
    ],
    rockSpires: [
      ...place('emerald', 60, { radius: 200, minS: 1, maxS: 2.8, maxSlope: 0.9, maxH: 40 }),
      ...place('frozen', 55, { radius: 160, minS: 1, maxS: 3, maxSlope: 0.9, maxH: 44 }),
      ...place('volcanic', 70, { radius: 160, minS: 1, maxS: 3.2, maxSlope: 0.9, maxH: 46 }),
      ...place('desert', 50, { radius: 160, minS: 0.9, maxS: 2.4, maxSlope: 0.8 }),
    ],
    crystalClusters: [
      ...place('emerald', 34, { radius: 190, minS: 0.9, maxS: 2 }),
      ...place('frozen', 30, { radius: 150, minS: 0.9, maxS: 2 }),
      ...place('volcanic', 42, { radius: 155, minS: 0.9, maxS: 2.2 }),
      ...place('desert', 26, { radius: 155, minS: 0.9, maxS: 1.9 }),
    ],
    lanterns: [
      ...place('emerald', 40, { radius: 180, minS: 0.9, maxS: 1.3 }),
      ...place('frozen', 20, { radius: 145 }),
      ...place('desert', 20, { radius: 150 }),
      ...place('volcanic', 20, { radius: 150 }),
    ],
  };
}
export const SCATTER_COUNTS = { glowTrees: 90, palms: 70, mushrooms: 170, bushes: 410, rockSpires: 235, crystalClusters: 132, lanterns: 100 };
