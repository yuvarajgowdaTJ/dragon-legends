// Dragon Sanctuary stable — pure logic, no THREE/DOM, unit-testable.
//
// Ownership model (preserved from earlier stages):
//   * Zephyra is the implicit collection member with id 'zephyra'; her
//     progression lives in state.zephyraProg.
//   * Every hatched dragon is one record in state.dragons (babies and
//     legendaries, legendaries carry legendaryId). state.activeId names
//     the active companion.
// The stable adds state.stable = { assignments, selectedId, released,
// palaceLevel }:
//   * assignments: { dragonId: slotId } — which sanctuary perch/nest a
//     dragon rests at. Purely a display assignment: it never creates,
//     copies or deletes a dragon record.
//   * released: dragonIds the player released FROM the sanctuary. They
//     stay owned, keep level/xp/appearance, and are simply not auto-
//     assigned a perch again until the player assigns them back. This
//     is deliberately non-destructive — there is no release-to-wild.
//   * selectedId: last dragon selected in the stable panel.
//   * palaceLevel: progression hook. Capacity today is the built
//     sanctuary (6 adult nests + 10 baby perches/cushions = every
//     dragon that can currently be owned); a later palace-progression
//     stage can raise palaceLevel and add slots with a higher
//     minPalaceLevel without touching assignment logic.

import { PALACE } from '../world/palace-core.js';

export const ZEPHYRA_ID = 'zephyra';

// Sanctuary slots in palace-local coordinates (room x 11..30, z 14..34;
// see palace-core). Adults (Zephyra + 5 legendaries) get the perimeter
// nests, babies the perch bars and floor cushions. `yaw` faces the room
// centre; models face +Z. `y` is height above the palace floor.
export const SANCTUARY_SLOTS = [
  // --- adult nests (6: Zephyra + every legendary) ---
  { id: 'nest-sw', kind: 'adult', label: 'South-west nest', x: 15.5, z: 29.5, y: 0.35, yaw: 0.65, scale: 0.52 },
  { id: 'nest-se', kind: 'adult', label: 'South-east nest', x: 25.5, z: 29.5, y: 0.35, yaw: -0.65, scale: 0.52 },
  { id: 'nest-ne', kind: 'adult', label: 'North-east nest', x: 25.8, z: 19.2, y: 0.35, yaw: -1.25, scale: 0.52 },
  { id: 'nest-w', kind: 'adult', label: 'West nest', x: 14.8, z: 22.5, y: 0.1, yaw: 1.35, scale: 0.52 },
  { id: 'nest-s', kind: 'adult', label: 'South nest', x: 20.5, z: 30.4, y: 0.1, yaw: Math.PI, scale: 0.52 },
  { id: 'nest-e', kind: 'adult', label: 'East nest', x: 26.2, z: 24.6, y: 0.1, yaw: -1.35, scale: 0.52 },
  // --- baby perches (on the two perch bars) + cushions (10) ---
  { id: 'perch-n1', kind: 'baby', label: 'North perch', x: 13.9, z: 19.5, y: 4.85, yaw: 0.35, scale: 1.15 },
  { id: 'perch-n2', kind: 'baby', label: 'North perch', x: 16.1, z: 19.5, y: 4.85, yaw: -0.2, scale: 1.15 },
  { id: 'perch-s1', kind: 'baby', label: 'South perch', x: 19.4, z: 32, y: 4.85, yaw: Math.PI + 0.25, scale: 1.15 },
  { id: 'perch-s2', kind: 'baby', label: 'South perch', x: 21.6, z: 32, y: 4.85, yaw: Math.PI - 0.25, scale: 1.15 },
  { id: 'cushion-w', kind: 'baby', label: 'West cushion', x: 17.6, z: 24.6, y: 0.12, yaw: 1.2, scale: 1.35 },
  { id: 'cushion-e', kind: 'baby', label: 'East cushion', x: 23.4, z: 24.6, y: 0.12, yaw: -1.2, scale: 1.35 },
  { id: 'cushion-nw', kind: 'baby', label: 'North-west cushion', x: 17.9, z: 18.1, y: 0.12, yaw: 0.7, scale: 1.35 },
  { id: 'cushion-ne', kind: 'baby', label: 'North-east cushion', x: 23.1, z: 18.1, y: 0.12, yaw: -0.7, scale: 1.35 },
  { id: 'cushion-sw', kind: 'baby', label: 'South-west cushion', x: 17.4, z: 27.2, y: 0.12, yaw: 2.2, scale: 1.35 },
  { id: 'cushion-se', kind: 'baby', label: 'South-east cushion', x: 23.6, z: 27.2, y: 0.12, yaw: -2.2, scale: 1.35 },
].map((s) => ({ minPalaceLevel: 1, ...s }));

// Stage 10 palace progression: restored wings add sanctuary capacity
// through the palaceLevel hook. Extra adult roosts are raised sky
// platforms (the palace builds them when the wing is restored); extra
// baby perches line the sanctuary walls. Capacity by level:
//   L1 6+10=16 · L2 6+12=18 · L3 7+13=20 · L4 7+15=22 ·
//   L5 8+17=25 · L6 8+18=26
SANCTUARY_SLOTS.push(
  // L2 First Restoration — west wall perch bar
  { id: 'perch-w1', kind: 'baby', label: 'West perch', x: 12.6, z: 20.5, y: 4.85, yaw: 1.2, scale: 1.15, minPalaceLevel: 2 },
  { id: 'perch-w2', kind: 'baby', label: 'West perch', x: 12.6, z: 27.5, y: 4.85, yaw: 1.9, scale: 1.15, minPalaceLevel: 2 },
  // L3 Treasure Wing — north-west sky roost + east perch
  { id: 'roost-nw', kind: 'adult', label: 'North-west sky roost', x: 14.6, z: 16.6, y: 3.1, yaw: 0.8, scale: 0.46, minPalaceLevel: 3 },
  { id: 'perch-e1', kind: 'baby', label: 'East perch', x: 28.4, z: 20.5, y: 4.85, yaw: -1.2, scale: 1.15, minPalaceLevel: 3 },
  // L4 Royal Restoration — elemental garden cushions
  { id: 'cushion-garden-w', kind: 'baby', label: 'Garden cushion', x: 17.8, z: 20.9, y: 0.12, yaw: 0.9, scale: 1.35, minPalaceLevel: 4 },
  { id: 'cushion-garden-e', kind: 'baby', label: 'Garden cushion', x: 23.2, z: 20.9, y: 0.12, yaw: -0.9, scale: 1.35, minPalaceLevel: 4 },
  // L5 Elemental Sanctuary — south-west roost + storm perches
  { id: 'roost-sw', kind: 'adult', label: 'South-west elemental roost', x: 13.8, z: 31.6, y: 3.1, yaw: 2.4, scale: 0.46, minPalaceLevel: 5 },
  { id: 'perch-e2', kind: 'baby', label: 'East perch', x: 28.4, z: 27.5, y: 4.85, yaw: -1.9, scale: 1.15, minPalaceLevel: 5 },
  { id: 'perch-n3', kind: 'baby', label: 'North perch', x: 20.5, z: 15.6, y: 4.85, yaw: 0, scale: 1.15, minPalaceLevel: 5 },
  // L6 Grand Palace — grand south perch
  { id: 'perch-grand', kind: 'baby', label: 'Grand perch', x: 24.8, z: 32, y: 4.85, yaw: Math.PI - 0.6, scale: 1.2, minPalaceLevel: 6 },
);

const SLOT_BY_ID = new Map(SANCTUARY_SLOTS.map((s) => [s.id, s]));
export const slotById = (id) => SLOT_BY_ID.get(id) ?? null;

/** Slots unlocked at a palace level (progression hook for later stages). */
export function unlockedSlots(palaceLevel = 1) {
  const lv = Math.max(1, Math.floor(Number(palaceLevel)) || 1);
  return SANCTUARY_SLOTS.filter((s) => s.minPalaceLevel <= lv);
}

/** Sanctuary capacity at a palace level, split by dragon size. */
export function stableCapacity(palaceLevel = 1) {
  const slots = unlockedSlots(palaceLevel);
  const adult = slots.filter((s) => s.kind === 'adult').length;
  const baby = slots.filter((s) => s.kind === 'baby').length;
  return { adult, baby, total: adult + baby };
}

/** 'adult' for Zephyra/legendaries, 'baby' for hatched babies. */
export function dragonKind(entry) {
  if (!entry) return 'baby';
  return entry.id === ZEPHYRA_ID || entry.legendaryId ? 'adult' : 'baby';
}

// Baby species -> element (legendaries/Zephyra carry their own).
const SPECIES_ELEMENT = {
  Sproutwing: 'Nature', Brookfin: 'Water', Cinderpup: 'Fire',
  Mosshorn: 'Nature', Galewing: 'Wind', Umbrakit: 'Shadow',
  Snowcrest: 'Ice', Emberwyrm: 'Fire', Sandskipper: 'Earth',
  Cloudancer: 'Sky',
};
export function dragonElement(entry) {
  if (!entry) return '—';
  if (entry.element) return entry.element;
  if (entry.id === ZEPHYRA_ID) return 'Sky';
  return SPECIES_ELEMENT[entry.species] ?? '—';
}

/**
 * Display health for the stable panel. Dragons have no separate damage
 * pool in combat (the player takes the hits), so a dragon resting in
 * the sanctuary is at full health; max grows with level like the
 * player's. Derived, never stored — it cannot drift from progression.
 */
export function dragonHealth(entry) {
  const level = Math.max(1, Math.floor(Number(entry?.level)) || 1);
  const max = 100 + (level - 1) * 15;
  return { hp: max, maxHp: max };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A clean stable sub-state, whatever was stored. */
export function defaultStable() {
  return { assignments: {}, selectedId: null, released: [], palaceLevel: 1 };
}

/**
 * Coerce state.stable into a valid shape in place. Slot/ownership
 * validity is enforced by assignPerches (it knows the collection);
 * here we only guarantee types and that no slot is claimed twice.
 */
export function sanitizeStable(state) {
  const raw = isPlainObject(state?.stable) ? state.stable : {};
  const assignments = {};
  const claimed = new Set();
  if (isPlainObject(raw.assignments)) {
    for (const [dragonId, slotId] of Object.entries(raw.assignments)) {
      if (typeof dragonId !== 'string' || !dragonId) continue;
      if (typeof slotId !== 'string' || !SLOT_BY_ID.has(slotId)) continue;
      if (claimed.has(slotId)) continue; // first claim wins, no double-booking
      claimed.add(slotId);
      assignments[dragonId] = slotId;
    }
  }
  const released = Array.isArray(raw.released)
    ? [...new Set(raw.released.filter((id) => typeof id === 'string' && id))]
    : [];
  // A released dragon holds no perch, even if an old save says otherwise.
  for (const id of released) delete assignments[id];
  state.stable = {
    assignments,
    selectedId: typeof raw.selectedId === 'string' && raw.selectedId ? raw.selectedId : null,
    released,
    palaceLevel: Math.min(10, Math.max(1, Math.floor(Number(raw.palaceLevel)) || 1)),
  };
  return state.stable;
}

/**
 * Resolve perch assignments for a collection (eggs.collection() entries,
 * Zephyra first). Saved assignments that are still valid (dragon owned,
 * slot free, kind matches, slot unlocked) are kept exactly, so a dragon
 * rests where it rested before a restart. Every other owned dragon that
 * was not released from the sanctuary is auto-assigned the first free
 * slot of its kind, in collection order. Released dragons and overflow
 * beyond capacity are returned as `unassigned` — still owned, just not
 * displayed. Pure: inputs are not mutated.
 */
export function assignPerches(collection, stable) {
  const st = sanitizeStable({ stable: structuredCloneSafe(stable) });
  const slots = unlockedSlots(st.palaceLevel);
  const byId = new Map((collection ?? []).map((d) => [d.id, d]));
  const assignments = {};
  const taken = new Set();
  // 1) keep valid saved assignments
  for (const [dragonId, slotId] of Object.entries(st.assignments)) {
    const entry = byId.get(dragonId), slot = SLOT_BY_ID.get(slotId);
    if (!entry || !slot || taken.has(slotId)) continue;
    if (slot.kind !== dragonKind(entry) || slot.minPalaceLevel > st.palaceLevel) continue;
    assignments[dragonId] = slotId;
    taken.add(slotId);
  }
  // 2) auto-assign the rest (except released-from-sanctuary dragons)
  const released = new Set(st.released);
  const unassigned = [];
  for (const entry of collection ?? []) {
    if (assignments[entry.id]) continue;
    if (released.has(entry.id)) { unassigned.push(entry.id); continue; }
    const slot = slots.find((s) => s.kind === dragonKind(entry) && !taken.has(s.id));
    if (slot) { assignments[entry.id] = slot.id; taken.add(slot.id); }
    else unassigned.push(entry.id);
  }
  return { assignments, unassigned, capacity: stableCapacity(st.palaceLevel) };
}

function structuredCloneSafe(v) {
  try { return structuredClone(v ?? {}); } catch { return {}; }
}

/**
 * Which assigned dragons get a physical body in the sanctuary right now.
 * The active companion is embodied in the world beside the player, and
 * Zephyra is embodied as the adult-dragon slot whenever the active
 * companion is a baby — showing either in the sanctuary as well would
 * duplicate the dragon, so their perch shows a nameplate marker instead
 * (`embodiedElsewhere`). Every other assigned dragon is displayed.
 */
export function sanctuaryDisplay(collection, assignments, activeId) {
  const active = (collection ?? []).find((d) => d.id === activeId);
  const embodied = new Set();
  if (active) embodied.add(active.id);
  if (active && dragonKind(active) === 'baby') embodied.add(ZEPHYRA_ID);
  const displayed = [], markers = [];
  for (const entry of collection ?? []) {
    if (!assignments[entry.id]) continue;
    (embodied.has(entry.id) ? markers : displayed).push(entry.id);
  }
  return { displayed, markers };
}

/** Release a dragon from its sanctuary perch. Ownership/progression untouched. */
export function releaseFromStable(state, dragonId) {
  const st = sanitizeStable(state);
  delete st.assignments[dragonId];
  if (!st.released.includes(dragonId)) st.released.push(dragonId);
  return state;
}

/** Assign a dragon back into the sanctuary (clears a previous release). */
export function assignToStable(state, dragonId, slotId) {
  const st = sanitizeStable(state);
  st.released = st.released.filter((id) => id !== dragonId);
  if (slotId && SLOT_BY_ID.has(slotId)) {
    // Evict any other dragon claiming this slot back to auto-assignment.
    for (const [id, s] of Object.entries(st.assignments))
      if (s === slotId && id !== dragonId) delete st.assignments[id];
    st.assignments[dragonId] = slotId;
  } else {
    delete st.assignments[dragonId]; // auto-assign on next resolve
  }
  return state;
}

/** Remember the panel selection across restarts. */
export function setStableSelected(state, dragonId) {
  const st = sanitizeStable(state);
  st.selectedId = typeof dragonId === 'string' && dragonId ? dragonId : null;
  return state;
}

/** World position of a slot (palace-local + palace origin). */
export function slotWorld(slot) {
  return { x: PALACE.x + slot.x, y: PALACE.y + slot.y, z: PALACE.z + slot.z };
}
