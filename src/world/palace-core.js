// Dragon Palace layout — pure data + logic, no THREE/DOM, so the floor
// plan, door state machine and room reachability are unit-testable.
// Local coordinates: origin at the palace centre, +z south (deepest
// rooms), entrance gate on the north wall facing Emerald Village.
// World placement: centre (PALACE.x, PALACE.z), floor at PALACE.y on a
// flattened terrain plateau (see terrain.js). The reference look is the
// white/pink fountain-courtyard palace: pale walls, pink + sky-blue
// spires, winged fountain in a colonnaded courtyard.

export const PALACE = { x: 0, z: 165, y: 6, half: 34 };

// V10.3 Grand Dragon Palace precinct (local coords). The historic palace
// footprint/rooms/progression coordinates are unchanged; a huge open
// dragon precinct now fronts the north gate so the largest dragon
// (19.2 wingspan) can land, turn, take off and display outside, then
// ride/fly through the widened gate into the courtyard.
export const PALACE_GRAND = {
  dragonWingspan: 19.2,
  precinct: { x1: -52, z1: -82, x2: 52, z2: -34 },   // 104 x 48 open court
  avenue: { x1: -12, z1: -82, x2: 12, z2: -2 },       // 24-wide clear route
  landingPads: [
    { id: 'west-landing', name: 'West Dragon Landing', x: -29, z: -60, r: 15 },
    { id: 'east-landing', name: 'East Dragon Landing', x: 29, z: -60, r: 15 },
    { id: 'courtyard-west', name: 'Courtyard West', x: -19, z: -18, r: 10.5 },
    { id: 'courtyard-east', name: 'Courtyard East', x: 19, z: -18, r: 10.5 },
  ],
  // Decor/statues/gardens must stay outside these clear circles + avenue.
  clearTurnDiameter: 30,
};

// Rooms (local rects). Interior rooms are checked before the courtyard,
// which also covers the side alleys between building and outer wall.
export const PALACE_ROOMS = [
  { id: 'mission', name: 'Mission Hall', x1: -9, z1: -2, x2: 9, z2: 14 },
  { id: 'equipment', name: 'Equipment Room', x1: -30, z1: -2, x2: -9, z2: 14 },
  { id: 'healing', name: 'Healing Hall', x1: 9, z1: -2, x2: 30, z2: 14 },
  { id: 'treasure', name: 'Treasure Chamber', x1: -30, z1: 14, x2: -11, z2: 34 },
  { id: 'throne', name: 'Throne Room', x1: -11, z1: 14, x2: 11, z2: 34 },
  { id: 'sanctuary', name: 'Dragon Sanctuary', x1: 11, z1: 14, x2: 30, z2: 34 },
  { id: 'courtyard', name: 'Palace Courtyard', x1: -34, z1: -34, x2: 34, z2: 34 },
];

// Doors: centre (x,z) local, `width` the clear opening, `axis` the wall
// direction ('x' = wall runs along x, you walk through along z).
// `between` names the two spaces it connects (reachability graph).
// The main gate is 14 wide and the sanctuary doors 5-6 wide so a ridden
// dragon (collision radius ~1.6) can pass; room doors are >= 3.4.
export const PALACE_DOORS = [
  { id: 'gate', name: 'Grand Palace Gate', x: 0, z: -34, width: 22, axis: 'x', height: 16, between: ['outside', 'courtyard'] },
  { id: 'main', name: 'Grand Palace Doors', x: 0, z: -2, width: 10, axis: 'x', height: 9, between: ['courtyard', 'mission'] },
  { id: 'equipment', name: 'Equipment Room Door', x: -9, z: 6, width: 5, axis: 'z', height: 6, between: ['mission', 'equipment'] },
  { id: 'healing', name: 'Healing Hall Door', x: 9, z: 6, width: 5, axis: 'z', height: 6, between: ['mission', 'healing'] },
  { id: 'throne', name: 'Throne Room Doors', x: 0, z: 14, width: 8, axis: 'x', height: 7.5, between: ['mission', 'throne'] },
  { id: 'treasure', name: 'Treasure Chamber Door', x: -20, z: 14, width: 5, axis: 'x', height: 6, between: ['equipment', 'treasure'] },
  { id: 'sanctuary', name: 'Sanctuary Gate', x: 20, z: 14, width: 10, axis: 'x', height: 8.5, between: ['healing', 'sanctuary'] },
  { id: 'treasure-side', name: 'Treasure Side Door', x: -11, z: 24, width: 5, axis: 'z', height: 6, between: ['throne', 'treasure'] },
  { id: 'sanctuary-side', name: 'Sanctuary Side Doors', x: 11, z: 24, width: 8, axis: 'z', height: 7.5, between: ['throne', 'sanctuary'] },
];

// Wall runs with door gaps cut out. `h` = wall height above the floor.
function wallRun(x1, z1, x2, z2, h, gaps = []) {
  // gaps: [centreAlongRun, width] measured from (x1,z1)
  const len = Math.hypot(x2 - x1, z2 - z1);
  const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
  const cuts = gaps.map(([c, w]) => [c - w / 2, c + w / 2]).sort((a, b) => a[0] - b[0]);
  const segs = [];
  let at = 0;
  for (const [a, b] of cuts) {
    if (a > at) segs.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < len) segs.push([at, len]);
  return segs.map(([a, b]) => ({
    x1: x1 + ux * a, z1: z1 + uz * a, x2: x1 + ux * b, z2: z1 + uz * b, h,
  }));
}

const OUTER_H = 12, FACADE_H = 16, INNER_H = 9;
export const PALACE_WALLS = [
  // Outer curtain walls (gate gap 14 wide on the north wall)
  ...wallRun(-34, -34, 34, -34, OUTER_H, [[34, 22]]),
  ...wallRun(-34, 34, 34, 34, OUTER_H),
  ...wallRun(-34, -34, -34, 34, OUTER_H),
  ...wallRun(34, -34, 34, 34, OUTER_H),
  // Palace building: facade + side walls (back wall is the south curtain)
  ...wallRun(-30, -2, 30, -2, FACADE_H, [[30, 10]]),
  ...wallRun(-30, -2, -30, 34, FACADE_H),
  ...wallRun(30, -2, 30, 34, FACADE_H),
  // Interior: cross wall at z=14 (treasure / throne / sanctuary doors)
  ...wallRun(-30, 14, 30, 14, INNER_H, [[10, 5], [30, 8], [50, 10]]),
  // Interior: mission hall sides
  ...wallRun(-9, -2, -9, 14, INNER_H, [[8, 5]]),
  ...wallRun(9, -2, 9, 14, INNER_H, [[8, 5]]),
  // Interior: throne room sides
  ...wallRun(-11, 14, -11, 34, INNER_H, [[10, 5]]),
  ...wallRun(11, 14, 11, 34, INNER_H, [[10, 8]]),
];

/** Room id at a local point, or 'outside'. */
export function palaceRoomAt(lx, lz) {
  for (const r of PALACE_ROOMS) {
    if (lx >= r.x1 && lx <= r.x2 && lz >= r.z1 && lz <= r.z2) return r.id;
  }
  return 'outside';
}
export const palaceRoomName = (id) =>
  PALACE_ROOMS.find((r) => r.id === id)?.name ?? 'Dragon Palace';

/** Rooms reachable from outside through doors (all doors assumed openable). */
export function reachableRooms() {
  const seen = new Set(['outside']);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of PALACE_DOORS) {
      const [a, b] = d.between;
      if (seen.has(a) && !seen.has(b)) { seen.add(b); grew = true; }
      if (seen.has(b) && !seen.has(a)) { seen.add(a); grew = true; }
    }
  }
  return seen;
}

// --- door state machine -------------------------------------------------
// amount 0 = shut, 1 = fully open; target is where it is heading.
// The collider is live only while mostly shut AND closing/shut, so the
// player who just opened a door is never shoved by its swing, and a
// closing door re-arms only near the end of its travel.
export function createDoorState(def) {
  return { def, amount: 0, target: 0 };
}
export function toggleDoor(state) {
  state.target = state.target > 0.5 ? 0 : 1;
  return state.target;
}
export function stepDoor(state, dt) {
  const rate = dt / (state.def.id === 'gate' ? 1.6 : 0.9);
  state.amount = state.target > state.amount
    ? Math.min(state.target, state.amount + rate)
    : Math.max(state.target, state.amount - rate);
  return state.amount;
}
export const doorColliderEnabled = (state) =>
  state.target === 0 && state.amount < 0.35;
export const doorIsOpen = (state) => state.target === 1;

/** True if closing this door now would trap/shove an actor at local (lx,lz). */
export function doorwayBlocked(def, lx, lz, pad = 1.1) {
  const along = def.axis === 'x' ? lx - def.x : lz - def.z;
  const across = def.axis === 'x' ? lz - def.z : lx - def.x;
  return Math.abs(along) < def.width / 2 + pad && Math.abs(across) < 1.6;
}

/** Segment collider (world coords) for a wall run or a door opening. */
export function wallCollider(w) {
  return {
    seg: true,
    x1: PALACE.x + w.x1, z1: PALACE.z + w.z1,
    x2: PALACE.x + w.x2, z2: PALACE.z + w.z2,
    x: PALACE.x + (w.x1 + w.x2) / 2, z: PALACE.z + (w.z1 + w.z2) / 2,
    r: 0.45, top: PALACE.y + w.h,
  };
}
export function doorCollider(def) {
  const hw = def.width / 2;
  const [dx, dz] = def.axis === 'x' ? [hw, 0] : [0, hw];
  return {
    seg: true,
    x1: PALACE.x + def.x - dx, z1: PALACE.z + def.z - dz,
    x2: PALACE.x + def.x + dx, z2: PALACE.z + def.z + dz,
    x: PALACE.x + def.x, z: PALACE.z + def.z,
    r: 0.4, top: PALACE.y + def.height,
  };
}
