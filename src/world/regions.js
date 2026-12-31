// V7 world regions — pure data + lookup, no THREE/DOM imports so it can be
// unit-tested in Node and shared by terrain, scenery, HUD and fast travel.
//
// Layout (x east, z south, so north is -z):
//   emerald  centre island / village        (0, 0)
//   frozen   snow peaks + frozen lake       (0, -235)   north
//   volcanic ash cone + lava channel        (-235, 30)  west
//   desert   dunes, pyramids, temple        (235, 40)   east
//   sky      floating islands / shrines     above y = SKY_Y, any xz
// The walkable continent reaches WORLD_RADIUS; terrain falls to sea beyond.

export const WORLD_RADIUS = 410;
export const SKY_Y = 28;

// Floating-island anchors, mirrored from scenery.js (x, y, z, radius).
// regionAt() uses them so standing on/near an island reads as "sky" even
// on the lowest island, whose pad sits only just above SKY_Y.
export const SKY_ISLANDS = [
  { x: -62, y: 34, z: -60, r: 9 },
  { x: 30, y: 44, z: -95, r: 7 },
  { x: -85, y: 48, z: 20, r: 12 },
  { x: 5, y: 62, z: -150, r: 9 },
  { x: 80, y: 36, z: 30, r: 7 },
];

export const REGIONS = [
  {
    id: 'emerald',
    name: 'Emerald Forest',
    center: [0, 0],
    color: '#4fae45',
    fog: '#c9a3c4',
    ambient: '#bcd0ff',
    description: 'Rolling green hills, the village and the old river — home.',
  },
  {
    id: 'frozen',
    name: 'Frozen Kingdom',
    center: [0, -235],
    color: '#bfe8ff',
    fog: '#cfe6f5',
    ambient: '#d8ecff',
    description: 'Snowfields, pine forests, a frozen lake and an ice castle.',
  },
  {
    id: 'volcanic',
    name: 'Volcanic Lands',
    center: [-235, 30],
    color: '#ff7a2a',
    fog: '#5a3a3a',
    ambient: '#ffb08a',
    description: 'A smoking cone, basalt plains, lava rivers and glowing crystals.',
  },
  {
    id: 'desert',
    name: 'Desert Kingdom',
    center: [235, 40],
    color: '#e8c476',
    fog: '#f2d8a8',
    ambient: '#ffe6b8',
    description: 'Golden dunes, twin pyramids and a buried treasure temple.',
  },
  {
    id: 'sky',
    name: 'Sky Kingdom',
    center: [5, -150],
    color: '#7ff6ff',
    fog: '#d9c8ff',
    ambient: '#e6dcff',
    description: 'Floating islands, sky shrines and waterfalls that fall into cloud.',
  },
];

const BY_ID = new Map(REGIONS.map((r) => [r.id, r]));
export const regionById = (id) => BY_ID.get(id) ?? null;

// Region at a world position. Sky wins at altitude (y >= SKY_Y) or when
// close to a floating island; otherwise the nearest ground-region centre.
// Always returns a region object from REGIONS (never null).
export function regionAt(x, z, y = 0) {
  if (y >= SKY_Y) return BY_ID.get('sky');
  for (const isl of SKY_ISLANDS) {
    if (y > isl.y - 16 && Math.hypot(x - isl.x, z - isl.z) < isl.r + 12) {
      return BY_ID.get('sky');
    }
  }
  let best = REGIONS[0];
  let bestD = Infinity;
  for (const r of REGIONS) {
    if (r.id === 'sky') continue;
    const d = Math.hypot(x - r.center[0], z - r.center[1]);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

// One fast-travel point per region, plus the emerald village spawn area.
// Ground points omit y on purpose: consumers resolve heightAt(x, z) so the
// point always sits exactly on the terrain. The sky point carries the pad
// height of the highest island. All points are on flattened pads / gentle
// ground (see terrain.js PADS) with walkable corridor access.
export const FAST_TRAVEL_POINTS = [
  { id: 'emerald-village', name: 'Emerald Village', region: 'emerald', x: -10, z: 28 },
  { id: 'emerald-vale', name: 'Emerald Vale', region: 'emerald', x: 24, z: -14 },
  { id: 'frozen-peaks', name: 'Frozen Peaks', region: 'frozen', x: 0, z: -222 },
  { id: 'emberfall', name: 'Emberfall Overlook', region: 'volcanic', x: -204, z: 26 },
  { id: 'sunscar', name: 'Sunscar Desert', region: 'desert', x: 218, z: 37 },
  { id: 'sky-isles', name: 'Sky Isles', region: 'sky', x: 5, z: -150, y: 64 },
  // V9 Dragon Palace: shrine just outside the north gate (palace centre
  // 0,165, gate at z=131). Emerald region, so it is open from the start.
  { id: 'dragon-palace', name: 'Dragon Palace', region: 'emerald', x: 12, z: 124 },
];
