// Dragon Legends V9 Stage 4 — accessible dungeon data + layout logic.
//
// Pure data/math (no THREE/DOM): the five existing adventure dungeons keep
// their names, regions, exterior coordinates, puzzles, rewards and quest
// ids, but each now owns a real explorable interior. Interiors are built
// in offset "instance" space far outside the continent so terrain, sky and
// region scenery can never leak through a wall; the player physically
// walks up to a themed entrance door and crosses it (fade transition in
// dungeons.js), then explores corridors/rooms on foot or dragonback.
//
// Layouts are grid-based (cell = 6 world units, corridors 3 cells = 18
// wide so the largest dragon can fly through). Walls, collision segments, line of sight,
// A* pathfinding and reachability all derive from the same grid, so what
// the player sees is exactly what monsters path through.

import { DUNGEONS } from '../adventure/core.js';
import { ENEMY_TYPES } from '../combat/core.js';

export const CELL = 6; // V10.2 massive dragon dungeons (2x footprint)
export const COLS = 25;
export const ROWS = 34;
export const CEILING = 30; // vaulted interior ceiling: room to fly, turn and dive
export const DOOR_WIDTH = 18; // every interior door: largest-dragon-wide
export const DOOR_HEIGHT = 18;
// Largest rideable dragons (Stormwing wingspan / Frostbane height+length).
export const LARGEST_DRAGON = Object.freeze({ wingspan: 19.2, length: 14.8, height: 6.9, bodyWidth: 5.2 });
// Exterior cave mouth every dungeon presents to the overworld.
export const ENTRANCE = Object.freeze({ width: 20, height: 18, courtyard: 34 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, f = 0) => (Number.isFinite(v) ? v : f);

// ------------------------------------------------------------- monster kit
// Dungeon monster archetypes. `model` reuses a combat-core model kind;
// the runtime tints it and adds procedural overlays (skeleton ribs, poison
// sacs, ice spikes, magma cracks, scarab shell...) per `overlay`.
// Stats derive from ENEMY_TYPES so dungeon tuning tracks overworld tuning.
function monster(id, name, model, overlay, mul, behavior) {
  const base = ENEMY_TYPES[model];
  return Object.freeze({
    id, name, model, overlay,
    hp: Math.round(base.hp * (mul.hp ?? 1)),
    speed: +(base.speed * (mul.speed ?? 1)).toFixed(2),
    damage: Math.round(base.damage * (mul.damage ?? 1)),
    range: behavior.range ?? base.range,
    detect: behavior.detect ?? base.detect,
    leash: behavior.leash ?? 34,
    attackCooldown: behavior.attackCooldown ?? base.attackCooldown,
    windup: behavior.windup ?? base.windup,
    xp: Math.round(base.xp * (mul.xp ?? 1)),
    coins: Math.round(base.coins * (mul.coins ?? 1)),
    crystals: mul.crystals ?? base.crystals,
    radius: base.radius * (mul.scale ?? 1),
    height: base.height * (mul.scale ?? 1),
    scale: mul.scale ?? 1,
    respawn: 0, // dungeon monsters reset per run, never mid-run
    ...behavior,
  });
}

export const DUNGEON_MONSTERS = Object.freeze({
  // Mossy Hollow — poison + roots
  thornwolf: monster('thornwolf', 'Thorn Wolf', 'wolf', 'moss',
    { hp: 1.15, damage: 1.1, xp: 1.2 }, { targetBias: { player: 0.8, dragon: 1.25 }, defendChance: 0.08 }),
  sporecap: monster('sporecap', 'Sporecap Slinger', 'goblin', 'poison',
    { hp: 1.1, damage: 1.2, xp: 1.3 },
    { ranged: true, range: 11, preferredRange: 8, windup: 0.65, attackCooldown: 2.1, poison: 3, targetBias: { player: 1.3, dragon: 0.7 }, defendChance: 0.15 }),
  mossguardian: monster('mossguardian', 'Moss Guardian', 'guardian', 'moss',
    { hp: 1.25, damage: 1.15, xp: 1.5, crystals: 1 },
    { defendChance: 0.45, staggerThreshold: 55, targetBias: { player: 1, dragon: 1 } }),
  // Frostfall Crypt — undead + frost
  rimewolf: monster('rimewolf', 'Rime Wolf', 'wolf', 'ice',
    { hp: 1.3, damage: 1.25, speed: 1.05, xp: 1.6 }, { slow: 2.5, targetBias: { player: 0.85, dragon: 1.2 }, defendChance: 0.08 }),
  cryptskeleton: monster('cryptskeleton', 'Crypt Skeleton', 'goblin', 'skeleton',
    { hp: 1.5, damage: 1.4, xp: 1.7 },
    { defendChance: 0.35, staggerThreshold: 34, targetBias: { player: 1.25, dragon: 0.75 } }),
  frostshade: monster('frostshade', 'Frost Shade', 'shade', 'ice',
    { hp: 1.25, damage: 1.2, xp: 1.8, crystals: 1 },
    { ranged: true, range: 12, preferredRange: 9, windup: 0.7, attackCooldown: 2.3, slow: 3, targetBias: { player: 0.8, dragon: 1.3 }, defendChance: 0.2 }),
  // Ember Forge — magma + heavy hitters
  cindergoblin: monster('cindergoblin', 'Cinder Goblin', 'goblin', 'magma',
    { hp: 1.5, damage: 1.5, speed: 1.1, xp: 2 }, { burn: 2.5, defendChance: 0.18, targetBias: { player: 1.2, dragon: 0.8 } }),
  magmawolf: monster('magmawolf', 'Magma Wolf', 'wolf', 'magma',
    { hp: 1.5, damage: 1.45, xp: 2.1 }, { burn: 2, targetBias: { player: 0.8, dragon: 1.3 }, defendChance: 0.05 }),
  forgeguardian: monster('forgeguardian', 'Forge Guardian', 'guardian', 'magma',
    { hp: 1.45, damage: 1.35, xp: 2.2, crystals: 2 },
    { defendChance: 0.5, staggerThreshold: 75, burn: 2, targetBias: { player: 1, dragon: 1.1 } }),
  // Sunken Tomb — scarabs, skeletons, poison
  tombskeleton: monster('tombskeleton', 'Tomb Skeleton', 'goblin', 'skeleton',
    { hp: 1.8, damage: 1.6, xp: 2.4 },
    { defendChance: 0.4, staggerThreshold: 42, targetBias: { player: 1.3, dragon: 0.7 } }),
  scarab: monster('scarab', 'Gilded Scarab', 'wolf', 'scarab',
    { hp: 1.4, damage: 1.3, speed: 1.18, xp: 2.2 }, { poison: 2.5, targetBias: { player: 0.9, dragon: 1.15 }, defendChance: 0.12 }),
  sandshade: monster('sandshade', 'Sand Shade', 'shade', 'sand',
    { hp: 1.45, damage: 1.4, xp: 2.6, crystals: 1 },
    { ranged: true, range: 12, preferredRange: 9, windup: 0.65, attackCooldown: 2.2, poison: 3, targetBias: { player: 1.1, dragon: 1 } }),
  // Sky Temple — storm shades + temple guardians
  stormshade: monster('stormshade', 'Storm Shade', 'shade', 'storm',
    { hp: 1.7, damage: 1.55, speed: 1.08, xp: 3.2, crystals: 2 },
    { ranged: true, range: 13, preferredRange: 10, windup: 0.6, attackCooldown: 2, stun: 0.8, targetBias: { player: 0.85, dragon: 1.35 } }),
  templeguardian: monster('templeguardian', 'Temple Guardian', 'guardian', 'storm',
    { hp: 1.7, damage: 1.5, xp: 3.4, crystals: 2 },
    { defendChance: 0.55, staggerThreshold: 95, targetBias: { player: 1, dragon: 1.15 } }),
  skyskeleton: monster('skyskeleton', 'Sky Skeleton', 'goblin', 'skeleton',
    { hp: 2, damage: 1.7, xp: 3 }, { defendChance: 0.38, staggerThreshold: 48, targetBias: { player: 1.25, dragon: 0.8 } }),
});

// Elite wrapper: bigger, tougher, guaranteed crystal drop, gold health bar.
export function eliteStats(base) {
  return {
    ...base,
    name: `Elite ${base.name}`,
    hp: Math.round(base.hp * 2.6),
    damage: Math.round(base.damage * 1.45),
    speed: +(base.speed * 0.92).toFixed(2),
    xp: Math.round(base.xp * 3),
    coins: Math.round(base.coins * 3),
    crystals: Math.max(1, base.crystals),
    radius: base.radius * 1.35,
    height: base.height * 1.35,
    scale: (base.scale ?? 1) * 1.35,
    detect: base.detect + 4,
    defendChance: Math.min(0.65, (base.defendChance ?? 0.15) + 0.15),
    staggerThreshold: (base.staggerThreshold ?? 30) * 2.2,
    elite: true,
  };
}

// Boss wrapper (Stage 8 unique encounters live in boss-core.js): big HP
// pool and a large, impressive body; patterns/phases come from the brain.
export function bossStats(def) {
  const base = ENEMY_TYPES.boss;
  const tier = def.tier; // 1..5
  return {
    id: def.boss.id, name: def.boss.name, model: def.boss.model,
    overlay: def.boss.overlay,
    hp: Math.round(420 + tier * 190),
    speed: 2.7 + tier * 0.12,
    damage: Math.round(15 + tier * 3.2),
    range: 3.4, detect: 26, leash: 60,
    attackCooldown: 2.1, windup: 0.85,
    xp: 160 + tier * 90, coins: 90 + tier * 55, crystals: 1 + tier,
    radius: base.radius * def.boss.scale, height: base.height * def.boss.scale,
    scale: def.boss.scale, respawn: 0,
    defendChance: 0.25, staggerThreshold: 160 + tier * 40,
    targetBias: { player: 1.1, dragon: 1.1 },
    boss: true, specialCooldown: 6.5 - tier * 0.4,
    poison: def.boss.poison, burn: def.boss.burn, slow: def.boss.slow,
  };
}

// ------------------------------------------------------------ dungeon defs
// Exterior approach: `outward` is the direction the door faces (local +z
// of the entrance group). Interiors sit in offset space, one per dungeon.
const THEMES = {
  'mossy-hollow': {
    tier: 1, outward: [0.83, 0.55], mirror: false, eliteSide: 'west',
    palette: { stone: '#43584a', stoneDark: '#2c3d33', floorA: '#33473a', floorB: '#3e5747', trim: '#57a047', accent: '#8dff9a', glow: '#c738ff', light: '#9dffb0', carpet: '#2e6b4f', flame: '#ff55e8', },
    trap: { kind: 'poison', name: 'Poison Spore Vent', damage: 7, color: '#7dd87d' },
    roster: { west: ['thornwolf', 'sporecap'], east: ['sporecap', 'thornwolf'], central: ['thornwolf', 'sporecap', 'thornwolf'], elite: 'mossguardian', eliteGuard: 'sporecap' },
    boss: { id: 'briarheart', name: 'Briarheart, the Giant Forest Beast', model: 'guardian', overlay: 'moss', scale: 2.55, poison: 4 },
    rooms: { entry: 'Rootbound Entry', west: 'Spore Chamber', east: 'Thorn Gallery', central: 'Hollow Heart', elite: 'Guardian Vault', boss: "Briarheart's Hollow" },
    blurb: 'Roots choke the old hollow. Spores drift in purple light.',
  },
  'frostfall-crypt': {
    tier: 2, outward: [0, 1], mirror: true, eliteSide: 'east',
    palette: { stone: '#7fa8c8', stoneDark: '#31556e', floorA: '#a8cfe8', floorB: '#8fb8d8', trim: '#dff2ff', accent: '#7ff6ff', glow: '#c738ff', light: '#bfe8ff', carpet: '#3a6eb0', flame: '#7ff6ff', },
    trap: { kind: 'frost', name: 'Frost Rune', damage: 9, color: '#8fe8ff' },
    roster: { west: ['cryptskeleton', 'rimewolf'], east: ['rimewolf', 'cryptskeleton'], central: ['frostshade', 'cryptskeleton', 'rimewolf'], elite: 'frostshade', eliteGuard: 'cryptskeleton' },
    boss: { id: 'rime-revenant', name: 'Vhalor, the Ancient Ice Guardian', model: 'boss', overlay: 'ice', scale: 2.15, slow: 3 },
    rooms: { entry: 'Crypt Stair', west: 'Hall of the Frozen Dead', east: 'Rime Gallery', central: 'Aurora Tomb', elite: 'Revenant Vault', boss: "Revenant's Throne" },
    blurb: 'The dead sleep under blue ice — and some of them walk.',
  },
  'ember-forge': {
    tier: 3, outward: [0, -1], mirror: false, eliteSide: 'west',
    palette: { stone: '#4a3436', stoneDark: '#2a1c1e', floorA: '#3a2a2c', floorB: '#4a3430', trim: '#ff7a1a', accent: '#ffb02a', glow: '#c738ff', light: '#ffb08a', carpet: '#7a2a1a', flame: '#ff8a3d', },
    trap: { kind: 'lava', name: 'Lava Vent', damage: 12, color: '#ff7a1a' },
    roster: { west: ['cindergoblin', 'magmawolf'], east: ['magmawolf', 'cindergoblin'], central: ['forgeguardian', 'cindergoblin', 'magmawolf'], elite: 'forgeguardian', eliteGuard: 'cindergoblin' },
    boss: { id: 'magma-forgemaster', name: 'Magmorath, the Infernal Fire Demon', model: 'boss', overlay: 'magma', scale: 2.25, burn: 3 },
    rooms: { entry: 'Ashen Entry', west: 'Smelter Hall', east: 'Cinder Gallery', central: 'The Great Forge', elite: 'Obsidian Vault', boss: "Forgemaster's Crucible" },
    blurb: 'The forge still burns. Something huge still works the bellows.',
  },
  'sunken-tomb': {
    tier: 4, outward: [-1, 0], mirror: true, eliteSide: 'east',
    palette: { stone: '#c9a86a', stoneDark: '#8a6f42', floorA: '#d9bc82', floorB: '#c4a468', trim: '#ffd85a', accent: '#ffe9a8', glow: '#c738ff', light: '#ffe6b8', carpet: '#b5332b', flame: '#ffb02a', },
    trap: { kind: 'spike', name: 'Sand Spike Trap', damage: 13, color: '#e8c476' },
    roster: { west: ['tombskeleton', 'scarab'], east: ['scarab', 'tombskeleton'], central: ['sandshade', 'tombskeleton', 'scarab'], elite: 'sandshade', eliteGuard: 'tombskeleton' },
    boss: { id: 'sunken-pharaoh', name: 'Nerathys, the Abyssal Sea Monster', model: 'boss', overlay: 'abyss', scale: 2.25, poison: 4 },
    rooms: { entry: 'Buried Stair', west: 'Hall of Scarabs', east: 'Sarcophagus Gallery', central: 'Sunken Court', elite: 'Pharaoh Vault', boss: "Pharaoh's Burial Chamber" },
    blurb: 'Sand pours through cracks in a tomb that should not exist.',
  },
  'sky-temple': {
    tier: 5, outward: [0, 1], mirror: false, eliteSide: 'west', sky: true,
    palette: { stone: '#cfc4e8', stoneDark: '#7a6aa8', floorA: '#e8e2f4', floorB: '#d4c8ec', trim: '#ffd27a', accent: '#7ff6ff', glow: '#c738ff', light: '#d8ccff', carpet: '#5a3fd6', flame: '#c77dff', },
    trap: { kind: 'lightning', name: 'Storm Rune', damage: 15, color: '#ffe14d' },
    roster: { west: ['skyskeleton', 'stormshade'], east: ['stormshade', 'skyskeleton'], central: ['templeguardian', 'stormshade', 'skyskeleton'], elite: 'templeguardian', eliteGuard: 'stormshade' },
    boss: { id: 'tempest-warden', name: 'Astrael, the Ancient Storm Titan', model: 'boss', overlay: 'storm', scale: 2.35 },
    rooms: { entry: 'Temple Threshold', west: 'Hall of Winds', east: 'Star Gallery', central: 'Celestial Court', elite: 'Warden Vault', boss: "Warden's Sanctum" },
    blurb: 'Bells ring above the clouds. The Warden still keeps the door.',
  },
};

// Stage 12: hard cap on simultaneously spawned dungeon monsters
// (layout spawns 10; boss summons revive defeated monsters, never add).
export const MAX_DUNGEON_ENEMIES = 12;
export const DUNGEON_DEFS = DUNGEONS.map((d, i) => Object.freeze({
  ...d,
  ...THEMES[d.id],
  index: i,
  // Offset interior origin (instance space). Bounds stay well clear of
  // the continent (radius 410) and of each other.
  origin: Object.freeze({ x: 720 + i * 200, y: 0, z: 720 }),
  ceiling: CEILING,
}));
const DEF_BY_ID = new Map(DUNGEON_DEFS.map((d) => [d.id, d]));
export const dungeonDef = (id) => DEF_BY_ID.get(id) ?? null;

// Interior world bounds (for environment/floor/ceiling queries).
export function interiorBounds(def) {
  return {
    x1: def.origin.x - 84, x2: def.origin.x + 84,
    z1: def.origin.z - 24, z2: def.origin.z + 216,
    floorY: def.origin.y, ceilingY: def.origin.y + def.ceiling,
  };
}

/** Dungeon whose interior contains world (x,z), or null (overworld). */
export function dungeonAt(x, z) {
  for (const def of DUNGEON_DEFS) {
    const b = interiorBounds(def);
    if (x >= b.x1 && x <= b.x2 && z >= b.z1 && z <= b.z2) return def;
  }
  return null;
}
export const isInDungeon = (x, z) => dungeonAt(x, z) !== null;

// ------------------------------------------------------------------ layout
// Rects in cell coords [col,row,w,h]. Row increases toward +z (deeper).
const RECTS = {
  entry: [9, 1, 7, 5],
  entryCorr: [11, 5, 3, 8],
  west: [2, 8, 7, 7],
  east: [16, 8, 7, 7],
  westCorr: [7, 10, 4, 3],
  eastCorr: [14, 10, 4, 3],
  central: [8, 12, 9, 8],
  eliteCorrW: [4, 18, 3, 5],
  eliteLinkW: [4, 17, 6, 3],
  eliteW: [1, 21, 5, 6],
  eliteCorrE: [18, 18, 3, 5],
  eliteLinkE: [16, 17, 6, 3],
  eliteE: [19, 21, 5, 6],
  bossCorr: [11, 19, 3, 6],
  boss: [7, 24, 11, 9],
};
const PILLARS = [
  [9, 14], [15, 14], [9, 17], [15, 17], // central court
  [8, 27], [16, 27], [8, 30], [16, 30], // boss arena
  [5, 11], [19, 11], // side chambers
];

export const cellCenter = (def, col, row) => ({
  x: def.origin.x + (col - (COLS - 1) / 2) * CELL,
  z: def.origin.z + (row - 1) * CELL,
});
export const worldToCell = (def, x, z) => ({
  col: Math.round((x - def.origin.x) / CELL + (COLS - 1) / 2),
  row: Math.round((z - def.origin.z) / CELL + 1),
});

/**
 * Build one dungeon's layout: floor grid, wall segments (world coords),
 * doors, spawns, chests, traps, rooms. Mirrored variants
 * flip columns so the five interiors do not feel identical.
 */
export function buildLayout(def) {
  const mirror = def.mirror;
  const mc = (col) => (mirror ? COLS - 1 - col : col);
  const grid = Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
  const rects = {};
  const eliteKey = def.eliteSide === 'east' ? 'eliteE' : 'eliteW';
  const eliteCorrKey = def.eliteSide === 'east' ? 'eliteCorrE' : 'eliteCorrW';
  const eliteLinkKey = def.eliteSide === 'east' ? 'eliteLinkE' : 'eliteLinkW';
  for (const [name, r] of Object.entries(RECTS)) {
    const key = name === eliteKey ? 'elite' : name === eliteCorrKey ? 'eliteCorr'
      : name === eliteLinkKey ? 'eliteLink' : name; // opposite wing = loop route
    rects[key] = mirror ? [COLS - r[0] - r[2], r[1], r[2], r[3]] : r;
    for (let row = r[1]; row < r[1] + r[3]; row++)
      for (let col = r[0]; col < r[0] + r[2]; col++) grid[row][mc(col)] = 1;
  }
  const pillars = PILLARS.map(([c, r]) => [mc(c), r]);
  for (const [c, r] of pillars) grid[r][c] = 2; // blocked pillar cell

  const at = (col, row) => cellCenter(def, mc(col), row);
  const roomOf = (col, row) => {
    for (const name of ['boss', 'elite', 'central', 'west', 'east', 'entry']) {
      const r = rects[name];
      if (r && col >= r[0] && col < r[0] + r[2] && row >= r[1] && row < r[1] + r[3]) return name;
    }
    return 'corridor';
  };

  // Doors: across the 3-cell-wide corridors. `cells` are blocked for
  // pathfinding/LOS while shut; the segment is the collision/LOS line.
  const doorDef = (id, name, col, row, axis, locked = false) => {
    const c = at(col, row);
    const half = DOOR_WIDTH / 2;
    const seg = axis === 'x'
      ? { x1: c.x - half, z1: c.z, x2: c.x + half, z2: c.z }
      : { x1: c.x, z1: c.z - half, x2: c.x, z2: c.z + half };
    const cells = axis === 'x'
      ? [[mc(col - 1), row], [mc(col), row], [mc(col + 1), row]]
      : [[mc(col), row - 1], [mc(col), row], [mc(col), row + 1]];
    return { id, name, ...c, axis, locked, seg, cells, width: DOOR_WIDTH, height: DOOR_HEIGHT };
  };
  const eliteDoorCol = def.eliteSide === 'east' ? 19 : 5;
  const doors = [
    doorDef('west-door', 'West Door', 8, 11, 'z'),
    doorDef('east-door', 'East Door', 16, 11, 'z'),
    doorDef('elite-door', 'Vault Door', eliteDoorCol, 20, 'x'),
    doorDef('boss-door', `${def.boss.name.split(',')[0]}'s Door`, 12, 23, 'x', true),
  ];

  // Wall segments: boundary edges between floor and void/pillar, merged
  // into collinear runs. World coords, ready for segment colliders.
  const floorAt = (c, r) => r >= 0 && r < ROWS && c >= 0 && c < COLS && grid[r][c] === 1;
  const edges = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (!floorAt(c, r)) continue;
    const ctr = cellCenter(def, c, r), h = CELL / 2;
    if (!floorAt(c, r - 1)) edges.push({ x1: ctr.x - h, z1: ctr.z - h, x2: ctr.x + h, z2: ctr.z - h });
    if (!floorAt(c, r + 1)) edges.push({ x1: ctr.x - h, z1: ctr.z + h, x2: ctr.x + h, z2: ctr.z + h });
    if (!floorAt(c - 1, r)) edges.push({ x1: ctr.x - h, z1: ctr.z - h, x2: ctr.x - h, z2: ctr.z + h });
    if (!floorAt(c + 1, r)) edges.push({ x1: ctr.x + h, z1: ctr.z - h, x2: ctr.x + h, z2: ctr.z + h });
  }
  const walls = mergeSegments(edges);

  const spawn = (kind, col, row, room, extra = {}) => ({
    kind, room, ...at(col, row), col: mc(col), row, ...extra,
  });
  const eliteCol = def.eliteSide === 'east' ? 19 : 5;
  const spawns = [
    spawn(def.roster.west[0], 4, 10, 'west'), spawn(def.roster.west[1], 7, 13, 'west'),
    spawn(def.roster.east[0], 20, 10, 'east'), spawn(def.roster.east[1], 17, 13, 'east'),
    spawn(def.roster.central[0], 10, 16, 'central'),
    spawn(def.roster.central[1], 14, 16, 'central'),
    spawn(def.roster.central[2], 12, 18, 'central'),
    spawn(def.roster.eliteGuard, def.eliteSide === 'east' ? 20 : 4, 26, 'elite'),
    spawn(def.roster.elite, eliteCol, 25, 'elite', { elite: true }),
    spawn(def.boss.id, 12, 29, 'boss', { boss: true }),
  ];
  const chests = [
    { id: 'west', room: 'west', ...at(3, 13), reward: chestReward(def, 0.35) },
    { id: 'east', room: 'east', ...at(21, 13), reward: chestReward(def, 0.35) },
    { id: 'elite', room: 'elite', ...at(def.eliteSide === 'east' ? 21 : 3, 26), reward: chestReward(def, 0.6), elite: true },
    { id: 'main', room: 'boss', ...at(12, 32), reward: { ...def.reward }, main: true },
  ];
  const traps = [
    { ...at(12, 7), room: 'corridor' }, { ...at(8, 11), room: 'west' },
    { ...at(16, 11), room: 'east' }, { ...at(12, 17), room: 'central' },
    { ...at(eliteDoorCol, 21), room: 'elite' }, { ...at(12, 21), room: 'boss' },
  ].map((t, i) => ({ id: `trap-${i}`, ...t, ...def.trap, radius: 3.4 }));

  return {
    def, grid, rects, pillars, walls, doors, spawns, chests, traps,
    roomOf,
    entry: { ...at(12, 2), yaw: 0 }, // spawn facing +z (deeper)
    dragonEntry: { ...at(9, 2) },
    exit: { ...at(12, 1) },
    // Multiple recognisable escape routes: main gate, central sky shaft,
    // and a sky gate behind the boss arena (no dead-end trap after boss).
    exits: [
      { id: 'main-gate', name: 'Main Gate', ...at(12, 1) },
      { id: 'sky-shaft', name: 'Sky Shaft', ...at(12, 13) },
      { id: 'boss-sky-gate', name: 'Boss Sky Gate', ...at(16, 32) },
    ],
    arena: { ...at(12, 16), radius: 27 },
    bossArena: { ...at(12, 28), radius: 34 },
    floorY: def.origin.y, ceilingY: def.origin.y + def.ceiling,
  };
}

function chestReward(def, f) {
  return {
    xp: Math.round(def.reward.xp * f),
    coins: Math.round(def.reward.coins * f),
    crystals: Math.max(1, Math.round(def.reward.crystals * f)),
  };
}

/** Merge collinear adjacent unit edges into long runs. */
export function mergeSegments(edges) {
  const key = (v) => Math.round(v * 10) / 10;
  const horiz = new Map(), vert = new Map();
  for (const e of edges) {
    if (Math.abs(e.z1 - e.z2) < 0.01) {
      const k = key(e.z1);
      if (!horiz.has(k)) horiz.set(k, []);
      horiz.get(k).push([Math.min(e.x1, e.x2), Math.max(e.x1, e.x2)]);
    } else {
      const k = key(e.x1);
      if (!vert.has(k)) vert.set(k, []);
      vert.get(k).push([Math.min(e.z1, e.z2), Math.max(e.z1, e.z2)]);
    }
  }
  const out = [];
  const runs = (map, make) => {
    for (const [fixed, spans] of map) {
      spans.sort((a, b) => a[0] - b[0]);
      let [s, e] = spans[0];
      for (let i = 1; i <= spans.length; i++) {
        if (i < spans.length && spans[i][0] <= e + 0.01) e = Math.max(e, spans[i][1]);
        else { out.push(make(fixed, s, e)); if (i < spans.length) [s, e] = spans[i]; }
      }
    }
  };
  runs(horiz, (z, x1, x2) => ({ x1, z1: z, x2, z2: z }));
  runs(vert, (x, z1, z2) => ({ x1: x, z1, x2: x, z2 }));
  return out;
}

// ------------------------------------------------------- grid queries / LOS
export function cellWalkable(layout, col, row, doorStates = {}) {
  if (row < 0 || row >= ROWS || col < 0 || col >= COLS) return false;
  if (layout.grid[row][col] !== 1) return false;
  for (const d of layout.doors) {
    if (doorStates[d.id]) continue; // open
    if (d.cells.some(([c, r]) => c === col && r === row)) return false;
  }
  return true;
}

function segmentsCross(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z }, s = { x: d.x - c.x, z: d.z - c.z };
  const den = r.x * s.z - r.z * s.x;
  if (Math.abs(den) < 1e-9) return false; // parallel: no proper crossing
  const t = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den;
  const u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  // Strict interior crossing: grazing a wall endpoint does not block.
  return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
}

/**
 * Line of sight between two world points inside a dungeon: blocked by
 * any wall segment or shut door. This is what stops monsters detecting
 * or attacking through walls.
 */
export function hasLineOfSight(layout, a, b, doorStates = {}) {
  for (const w of layout.walls)
    if (segmentsCross(a, b, { x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 })) return false;
  for (const d of layout.doors) {
    if (doorStates[d.id]) continue;
    if (segmentsCross(a, b, { x: d.seg.x1, z: d.seg.z1 }, { x: d.seg.x2, z: d.seg.z2 })) return false;
  }
  return true;
}

/** A* over the floor grid. Returns world waypoints (cell centres) or []. */
export function findPath(layout, from, to, doorStates = {}) {
  const def = layout.def;
  const start = nearestWalkable(layout, from, doorStates);
  const goal = nearestWalkable(layout, to, doorStates);
  if (!start || !goal) return [];
  const key = (c, r) => r * COLS + c;
  const open = [{ ...start, g: 0, f: 0, parent: null }];
  const seen = new Map([[key(start.col, start.row), open[0]]]);
  const trapCells = new Set(layout.traps.map((t) => {
    const c = worldToCell(def, t.x, t.z); return key(c.col, c.row);
  }));
  const heur = (c, r) => Math.abs(c - goal.col) + Math.abs(r - goal.row);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.col === goal.col && cur.row === goal.row) {
      const cells = [];
      for (let n = cur; n; n = n.parent) cells.push(n);
      cells.reverse();
      return smoothPath(layout, cells.map((n) => cellCenter(def, n.col, n.row)), doorStates);
    }
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = cur.col + dc, r = cur.row + dr;
      if (!cellWalkable(layout, c, r, doorStates)) continue;
      const g = cur.g + 1 + (trapCells.has(key(c, r)) ? 3 : 0); // avoid traps
      const prev = seen.get(key(c, r));
      if (prev && prev.g <= g) continue;
      const node = { col: c, row: r, g, f: g + heur(c, r), parent: cur };
      seen.set(key(c, r), node);
      open.push(node);
    }
  }
  return [];
}

function smoothPath(layout, points, doorStates) {
  if (points.length <= 2) return points;
  const out = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && !hasLineOfSight(layout, points[i], points[j], doorStates)) j--;
    out.push(points[j]);
    i = j;
  }
  return out;
}

/** Nearest walkable cell to a world point (expanding ring search). */
export function nearestWalkable(layout, p, doorStates = {}) {
  const { col, row } = worldToCell(layout.def, p.x, p.z);
  for (let rad = 0; rad < 8; rad++)
    for (let dr = -rad; dr <= rad; dr++)
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
        if (cellWalkable(layout, col + dc, row + dr, doorStates))
          return { col: col + dc, row: row + dr, ...cellCenter(layout.def, col + dc, row + dr) };
      }
  return null;
}

/** Set of "col,row" reachable from the entry spawn (doors per states). */
export function reachableCells(layout, doorStates = {}) {
  const start = worldToCell(layout.def, layout.entry.x, layout.entry.z);
  const seen = new Set([`${start.col},${start.row}`]);
  const queue = [start];
  while (queue.length) {
    const { col, row } = queue.pop();
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = col + dc, r = row + dr, k = `${c},${r}`;
      if (seen.has(k) || !cellWalkable(layout, c, r, doorStates)) continue;
      seen.add(k); queue.push({ col: c, row: r });
    }
  }
  return seen;
}

// ------------------------------------------------------------------- traps
// Trap cycle: idle (safe, faint) -> telegraph (warning glow) -> active
// (damage window) -> cooldown. Pure state machine; the runtime renders
// spikes/vents and applies damage once per activation per target.
export const TRAP_CYCLE = Object.freeze({ idle: 1.6, telegraph: 0.8, active: 0.7, cooldown: 1.2 });
export function createTrapState(offset = 0) {
  return { phase: 'idle', t: TRAP_CYCLE.idle - (offset % TRAP_CYCLE.idle), activations: 0 };
}
export function stepTrap(state, dt) {
  state.t -= Math.max(0, finite(dt));
  let fired = false;
  while (state.t <= 0) {
    const order = ['idle', 'telegraph', 'active', 'cooldown'];
    const next = order[(order.indexOf(state.phase) + 1) % order.length];
    state.phase = next;
    state.t += TRAP_CYCLE[next];
    if (next === 'active') { state.activations++; fired = true; }
  }
  return fired;
}
export const trapDangerous = (state) => state.phase === 'active';

// ------------------------------------------------------------------- drops
/**
 * Roll physical drops for a defeated dungeon monster. Coins/crystals are
 * pickups (not instant grants); health orbs heal on touch. Elites always
 * drop a crystal; bosses drop a small hoard.
 */
export function rollDrops(stats, rng = Math.random, { elite = false, boss = false } = {}) {
  const drops = [];
  const coinAmt = Math.max(2, Math.round((stats.coins ?? 10) * (0.6 + rng() * 0.8)));
  if (boss || rng() < 0.85) drops.push({ kind: 'coins', amount: coinAmt });
  const crystalChance = boss ? 1 : elite ? 1 : 0.16 + (stats.crystals ?? 0) * 0.12;
  if (rng() < crystalChance)
    drops.push({ kind: 'crystal', amount: boss ? 2 : 1 });
  if (boss || elite || rng() < 0.22)
    drops.push({ kind: 'health', amount: boss ? 45 : elite ? 35 : 22 });
  if (boss) drops.push({ kind: 'coins', amount: coinAmt });
  return drops;
}

// --------------------------------------------------------------- objectives
/**
 * Objective tracker lines for a run. `run` = {
 * monstersDefeated, monstersTotal, elitesDefeated, elitesTotal,
 * bossDefeated, mainChestOpened }; `save` = persisted dungeon entry.
 */
export function dungeonObjectives(def, run, save = {}) {
  const bossDone = run.bossDefeated || save.bossDefeated || save.completed;
  const chestDone = run.mainChestOpened || save.chestOpened;
  const lines = [
    { id: 'monsters', label: 'Defeat dungeon monsters',
      current: run.monstersDefeated ?? 0, count: run.monstersTotal ?? 0,
      done: (run.monstersTotal ?? 0) > 0 && (run.monstersDefeated ?? 0) >= run.monstersTotal },
    { id: 'elite', label: 'Defeat the elite guardian',
      current: run.elitesDefeated ?? 0, count: run.elitesTotal ?? 1,
      done: (run.elitesDefeated ?? 0) >= (run.elitesTotal ?? 1) },
    { id: 'boss', label: `Defeat ${def.boss.name}`,
      current: bossDone ? 1 : 0, count: 1, done: !!bossDone },
    { id: 'chest', label: 'Claim the main treasure chest',
      current: chestDone ? 1 : 0, count: 1, done: !!chestDone },
    { id: 'exit', label: 'Escape through any glowing exit gate',
      current: 0, count: 1, done: false },
  ];
  const next = lines.find((l) => !l.done && l.id !== 'exit') ?? lines[lines.length - 1];
  return { lines, next, complete: !!bossDone };
}

