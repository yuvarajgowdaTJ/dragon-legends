// V9 Stage 4+5 — accessible dungeons + dungeon monster AI.
// Run: node --test tests/dungeon.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DUNGEONS, sanitizeWorldState, defaultWorldState } from '../src/adventure/core.js';
import {
  CELL, CEILING, DOOR_WIDTH, DUNGEON_DEFS, DUNGEON_MONSTERS,
  eliteStats, bossStats, dungeonDef, interiorBounds, dungeonAt, isInDungeon,
  buildLayout, cellWalkable, hasLineOfSight, findPath, nearestWalkable,
  reachableCells, worldToCell, createTrapState, stepTrap, trapDangerous,
  rollDrops, dungeonObjectives,
} from '../src/dungeon/core.js';
import { AI_STATES, createDungeonAI } from '../src/dungeon/ai.js';

const layouts = new Map(DUNGEON_DEFS.map((d) => [d.id, buildLayout(d)]));
const ALL_OPEN = { 'west-door': true, 'east-door': true, 'elite-door': true, 'boss-door': true };
const cellKey = (def, p) => {
  const c = worldToCell(def, p.x, p.z);
  return `${c.col},${c.row}`;
};

// ------------------------------------------------------------------- defs
test('five dungeon defs preserve existing ids, names, regions, coords, rewards', () => {
  assert.equal(DUNGEON_DEFS.length, 5);
  assert.deepEqual(DUNGEON_DEFS.map((d) => d.id),
    ['mossy-hollow', 'frostfall-crypt', 'ember-forge', 'sunken-tomb', 'sky-temple']);
  assert.deepEqual(DUNGEON_DEFS.map((d) => d.region),
    ['emerald', 'frozen', 'volcanic', 'desert', 'sky']);
  for (const def of DUNGEON_DEFS) {
    const orig = DUNGEONS.find((d) => d.id === def.id);
    assert.equal(def.name, orig.name);
    assert.equal(def.x, orig.x); assert.equal(def.z, orig.z);
    assert.deepEqual(def.reward, orig.reward);
    assert.ok(def.boss?.name && def.rooms?.boss && def.blurb);
    assert.ok(def.palette.glow && def.palette.flame);
    assert.equal(dungeonDef(def.id), def);
  }
});

test('interior instances sit clear of the continent and each other', () => {
  const bounds = DUNGEON_DEFS.map(interiorBounds);
  for (const b of bounds) {
    assert.ok(Math.hypot(b.x1, b.z1) > 500, 'outside continent radius');
    assert.equal(b.ceilingY - b.floorY, CEILING);
  }
  for (let i = 0; i < bounds.length; i++) for (let j = i + 1; j < bounds.length; j++) {
    const a = bounds[i], b = bounds[j];
    assert.ok(a.x2 < b.x1 || b.x2 < a.x1 || a.z2 < b.z1 || b.z2 < a.z1,
      'interiors do not overlap');
  }
  for (const def of DUNGEON_DEFS) {
    assert.equal(dungeonAt(def.origin.x, def.origin.z + 40)?.id, def.id);
    assert.ok(isInDungeon(def.origin.x, def.origin.z));
  }
  assert.equal(dungeonAt(0, 0), null);
  assert.equal(dungeonAt(-38, -30), null, 'exterior entrance is overworld');
});

// ----------------------------------------------------------------- layout
test('every dungeon layout: rooms, doors, spawns, chests, traps, encounters', () => {
  for (const def of DUNGEON_DEFS) {
    const l = layouts.get(def.id);
    for (const room of ['entry', 'west', 'east', 'central', 'elite', 'boss'])
      assert.ok(l.rects[room], `${def.id} has ${room}`);
    assert.equal(l.doors.length, 4);
    assert.equal(l.doors.filter((d) => d.locked).length, 1);
    assert.equal(l.doors.find((d) => d.locked).id, 'boss-door');
    for (const d of l.doors) {
      assert.equal(d.width, DOOR_WIDTH);
      assert.ok(d.width >= 18 && d.height >= 18, 'largest dragon fits through');
    }
    assert.equal(l.spawns.length, 10);
    assert.equal(l.spawns.filter((s) => s.elite).length, 1);
    assert.equal(l.spawns.filter((s) => s.boss).length, 1);
    assert.deepEqual(l.chests.map((c) => c.id), ['west', 'east', 'elite', 'main']);
    assert.equal(l.traps.length, 6);
    assert.ok(l.walls.length > 20, 'enclosed by wall segments');
    assert.equal(l.ceilingY - l.floorY, CEILING);
  }
});

test('reachability: everything reachable with doors open; boss sealed while boss door shut', () => {
  for (const def of DUNGEON_DEFS) {
    const l = layouts.get(def.id);
    const open = reachableCells(l, ALL_OPEN);
    const points = [...l.spawns, ...l.chests, l.exit, l.entry, l.dragonEntry];
    for (const p of points)
      assert.ok(open.has(cellKey(def, p)), `${def.id}: ${cellKey(def, p)} reachable`);
    const shut = reachableCells(l, { ...ALL_OPEN, 'boss-door': false });
    const boss = l.spawns.find((s) => s.boss);
    const main = l.chests.find((c) => c.id === 'main');
    assert.ok(!shut.has(cellKey(def, boss)), `${def.id}: boss unreachable behind locked door`);
    assert.ok(!shut.has(cellKey(def, main)), `${def.id}: main chest unreachable`);
    assert.ok(shut.has(cellKey(def, l.exit)), 'exit always reachable');
    // Side doors block their chambers when shut.
    const westShut = reachableCells(l, { ...ALL_OPEN, 'west-door': false });
    const westSpawn = l.spawns.find((s) => s.room === 'west');
    // West chamber may still be reachable via central court; the door
    // cells themselves must be unwalkable while shut.
    const wd = l.doors.find((d) => d.id === 'west-door');
    for (const [c, r] of wd.cells) {
      assert.equal(cellWalkable(l, c, r, {}), false);
      assert.equal(cellWalkable(l, c, r, ALL_OPEN), true);
    }
    assert.ok(westShut.size <= open.size);
    assert.ok(westSpawn);
  }
});

test('collision grid: walls and pillars unwalkable, corridor dragon-wide', () => {
  for (const def of DUNGEON_DEFS) {
    const l = layouts.get(def.id);
    for (const [c, r] of l.pillars) assert.equal(cellWalkable(l, c, r, ALL_OPEN), false);
    // Entry corridor is 3 cells (18 units) wide — flyable.
    const corr = l.rects.entryCorr;
    assert.equal(Math.min(corr[2], corr[3]) * CELL, 18);
    // Outside the grid is never walkable.
    assert.equal(cellWalkable(l, -1, 5, ALL_OPEN), false);
    assert.equal(cellWalkable(l, 12, 99, ALL_OPEN), false);
    // nearestWalkable snaps a wall point back onto floor.
    const snapped = nearestWalkable(l, { x: def.origin.x - 60, z: def.origin.z }, ALL_OPEN);
    assert.ok(!snapped || cellWalkable(l, snapped.col, snapped.row, ALL_OPEN));
  }
});

// ------------------------------------------------------------- LOS / path
test('line of sight: same room clear, through wall blocked, door state matters', () => {
  for (const def of DUNGEON_DEFS) {
    const l = layouts.get(def.id);
    assert.equal(hasLineOfSight(l, l.entry, l.exit, {}), true, 'entry hall sees exit');
    const boss = l.spawns.find((s) => s.boss);
    assert.equal(hasLineOfSight(l, l.entry, boss, {}), false,
      'shut doors block the spine sight line');
    const westSpawn = l.spawns.find((sp) => sp.room === 'west');
    assert.equal(hasLineOfSight(l, l.entry, westSpawn, ALL_OPEN), false,
      'no sight through walls into the side chamber');
    // Across the shut boss door: blocked. Open: clear.
    const bd = l.doors.find((d) => d.id === 'boss-door');
    const before = { x: bd.x, z: bd.z - 6 }, after = { x: bd.x, z: bd.z + 6 };
    assert.equal(hasLineOfSight(l, before, after, {}), false, 'shut door blocks sight');
    assert.equal(hasLineOfSight(l, before, after, ALL_OPEN), true, 'open door lets sight through');
  }
});

test('pathfinding: entry to boss with doors open, none through shut boss door', () => {
  for (const def of DUNGEON_DEFS) {
    const l = layouts.get(def.id);
    const boss = l.spawns.find((s) => s.boss);
    const path = findPath(l, l.entry, boss, ALL_OPEN);
    assert.ok(path.length >= 2, `${def.id} path exists`);
    const last = path[path.length - 1];
    assert.ok(Math.hypot(last.x - boss.x, last.z - boss.z) < CELL * 1.5);
    // Every smoothed leg keeps line of sight (no wall clipping).
    for (let i = 1; i < path.length; i++)
      assert.ok(hasLineOfSight(l, path[i - 1], path[i], ALL_OPEN),
        `${def.id} leg ${i} has LOS`);
    assert.deepEqual(findPath(l, l.entry, boss, {}), [],
      'no path while doors are shut');
    assert.deepEqual(
      findPath(l, l.entry, boss, { ...ALL_OPEN, 'boss-door': false }), [],
      'boss door alone seals the arena');
  }
});

// ---------------------------------------------------------------- monsters
test('monster roster: themed variants with behaviour differences', () => {
  const overlays = new Set(Object.values(DUNGEON_MONSTERS).map((m) => m.overlay));
  for (const o of ['skeleton', 'poison', 'ice', 'magma', 'moss', 'scarab', 'sand', 'storm'])
    assert.ok(overlays.has(o), `overlay ${o}`);
  const ranged = Object.values(DUNGEON_MONSTERS).filter((m) => m.ranged);
  assert.ok(ranged.length >= 4 && ranged.every((m) => m.range >= 10 && m.preferredRange > 0));
  // Wolves bias toward the dragon; skeletons/goblins toward the rider.
  assert.ok(DUNGEON_MONSTERS.thornwolf.targetBias.dragon > DUNGEON_MONSTERS.thornwolf.targetBias.player);
  assert.ok(DUNGEON_MONSTERS.cryptskeleton.targetBias.player > DUNGEON_MONSTERS.cryptskeleton.targetBias.dragon);
  for (const def of DUNGEON_DEFS) {
    const l = layouts.get(def.id);
    for (const s of l.spawns)
      if (!s.boss) assert.ok(DUNGEON_MONSTERS[s.kind], `${s.kind} defined`);
  }
});

test('elite and boss stats are strictly stronger; boss scales with tier', () => {
  const base = DUNGEON_MONSTERS.mossguardian;
  const elite = eliteStats(base);
  assert.ok(elite.hp > base.hp * 2 && elite.damage > base.damage);
  assert.ok(elite.scale > base.scale && elite.defendChance > base.defendChance);
  assert.ok(elite.staggerThreshold > base.staggerThreshold);
  assert.ok(elite.crystals >= 1);
  const bosses = DUNGEON_DEFS.map(bossStats);
  for (let i = 1; i < bosses.length; i++)
    assert.ok(bosses[i].hp > bosses[i - 1].hp, 'later dungeon boss tougher');
  for (const b of bosses) {
    assert.ok(b.boss && b.specialCooldown > 0 && b.scale >= 1.85);
    assert.ok(b.xp > 0 && b.coins > 0 && b.crystals >= 2);
  }
});

// ---------------------------------------------------------------------- AI
const wolf = () => ({ ...DUNGEON_MONSTERS.thornwolf });
const target = (kind, dist, los = true, x = dist, z = 0) =>
  ({ kind, x, z, dist, los, alive: true, present: true });
const ctx = (targets, pos = { x: 0, z: 0 }) => ({ pos, targets });

test('AI: idle patrols, detects only with LOS or point-blank hearing', () => {
  const ai = createDungeonAI(wolf(), { x: 0, z: 0 },
    { rng: () => 0, patrolPoints: [{ x: 0, z: 0 }, { x: 6, z: 0 }] });
  assert.equal(ai.state, 'idle');
  // Behind a wall at mid range: never detected.
  let r = ai.update(0.5, ctx([target('player', 10, false)]));
  assert.notEqual(ai.state, 'chase');
  assert.ok(!r.events.includes('detected'));
  // Beyond detect range with LOS: not detected.
  ai.update(0.5, ctx([target('player', wolf().detect + 8, true)]));
  assert.notEqual(ai.state, 'chase');
  // Point-blank hearing works without LOS.
  r = ai.update(0.1, ctx([target('player', 3.5, false)]));
  assert.equal(ai.state, 'chase');
  assert.ok(r.events.includes('detected'));
});

test('AI: chase -> windup -> attack lands with LOS; cooldown gates the next strike', () => {
  const stats = wolf();
  const ai = createDungeonAI(stats, { x: 0, z: 0 }, { rng: () => 0.99 });
  ai.update(0.1, ctx([target('player', 8)]));
  assert.equal(ai.state, 'chase');
  ai.update(0.1, ctx([target('player', stats.range - 0.5)]));
  assert.equal(ai.state, 'windup');
  let r = ai.update(stats.windup + 0.05, ctx([target('player', stats.range - 0.5)]));
  assert.ok(r.events.includes('attack'), 'strike lands');
  assert.equal(ai.attackTarget, 'player');
  assert.ok(ai.attackCooldownRemaining > 0);
  ai.update(0.4, ctx([target('player', stats.range - 0.5)])); // attack -> chase
  ai.update(0.1, ctx([target('player', stats.range - 0.5)]));
  assert.notEqual(ai.state, 'windup', 'cooldown prevents instant re-attack');
});

test('AI: stepping behind a wall during windup makes the attack miss', () => {
  const stats = wolf();
  const ai = createDungeonAI(stats, { x: 0, z: 0 }, { rng: () => 0.99 });
  ai.update(0.1, ctx([target('player', 8)]));
  ai.update(0.1, ctx([target('player', stats.range - 0.5)]));
  assert.equal(ai.state, 'windup');
  const r = ai.update(stats.windup + 0.05,
    ctx([target('player', stats.range - 0.5, false)])); // LOS lost
  assert.ok(r.events.includes('attack-missed'));
  assert.ok(!r.events.includes('attack'));
});

test('AI: target choice follows bias; damage aggros the attacker', () => {
  const stats = wolf(); // dragon-biased
  const ai = createDungeonAI(stats, { x: 0, z: 0 }, { rng: () => 0.99 });
  ai.update(0.1, ctx([target('player', 9), target('dragon', 10, true, -10)]));
  assert.equal(ai.targetKind, 'dragon', 'wolf prefers the dragon');
  ai.takeDamage(5, { source: 'player' });
  assert.equal(ai.targetKind, 'player', 'damage aggros the source');
  const skel = createDungeonAI({ ...DUNGEON_MONSTERS.cryptskeleton },
    { x: 0, z: 0 }, { rng: () => 0.99 });
  skel.update(0.1, ctx([target('player', 10), target('dragon', 9, true, -9)]));
  assert.equal(skel.targetKind, 'player', 'skeleton prefers the rider');
});

test('AI: defend reduces damage; heavy damage staggers and interrupts windup', () => {
  const stats = { ...DUNGEON_MONSTERS.mossguardian };
  const ai = createDungeonAI(stats, { x: 0, z: 0 }, { rng: () => 0 });
  ai.forceState('defend');
  const blocked = ai.takeDamage(100, { source: 'player' });
  assert.equal(blocked.blocked, true);
  assert.ok(Math.abs(blocked.actual - 30) < 0.01, 'defend cuts to 30%');
  const ai2 = createDungeonAI(wolf(), { x: 0, z: 0 }, { rng: () => 0.99 });
  ai2.update(0.1, ctx([target('player', 8)]));
  ai2.update(0.1, ctx([target('player', wolf().range - 0.5)]));
  assert.equal(ai2.state, 'windup');
  const hit = ai2.takeDamage(25, { heavy: true, source: 'dragon' });
  assert.equal(hit.staggered, true);
  assert.equal(ai2.state, 'stagger', 'windup interrupted');
  const r = ai2.update(1.2, ctx([target('dragon', 6, true, -6)]));
  assert.ok(r.events.includes('stagger-start') || r.events.includes('stagger-end'));
});

test('AI: leash return heals at home; death is final; ranged keeps distance', () => {
  const stats = wolf();
  const ai = createDungeonAI(stats, { x: 0, z: 0 }, { rng: () => 0.99 });
  ai.takeDamage(12, { source: 'player' });
  const hurtHp = ai.hp;
  ai.update(0.1, ctx([target('player', 8)], { x: stats.leash + 5, z: 0 }));
  assert.equal(ai.state, 'return', 'beyond leash it gives up');
  assert.equal(ai.hp, hurtHp, 'no heal until home');
  const r = ai.update(0.1, ctx([], { x: 0.2, z: 0 }));
  assert.equal(ai.state, 'idle');
  assert.equal(ai.hp, ai.maxHp, 'healed at home');
  assert.ok(r.events.includes('returned'));
  const dead = ai.takeDamage(99999, { source: 'player' });
  assert.equal(dead.defeated, true);
  assert.equal(ai.state, 'defeated');
  assert.deepEqual(ai.update(0.5, ctx([target('player', 3)])).events, []);

  const shade = createDungeonAI({ ...DUNGEON_MONSTERS.frostshade },
    { x: 0, z: 0 }, { rng: () => 0.99 });
  shade.update(0.1, ctx([target('player', 9)]));
  const retreat = shade.update(0.1, ctx([target('player', 2.5)]));
  assert.equal(retreat.move?.mode, 'retreat', 'ranged backs away when crowded');
  assert.ok(AI_STATES.includes(shade.state));
});

// ------------------------------------------------------------ traps/drops
test('traps cycle idle -> telegraph -> active -> cooldown and fire once', () => {
  const st = createTrapState(0);
  assert.equal(st.phase, 'idle');
  assert.equal(trapDangerous(st), false);
  let fired = 0;
  for (let t = 0; t < 12; t += 0.1) if (stepTrap(st, 0.1)) fired++;
  assert.ok(fired >= 2, 'fires repeatedly on its cycle');
  assert.equal(st.activations, fired);
  const st2 = createTrapState(0);
  stepTrap(st2, 1.7); assert.equal(st2.phase, 'telegraph');
  assert.equal(stepTrap(st2, 0.85), true);
  assert.equal(trapDangerous(st2), true);
});

test('drops: elite guarantees a crystal, boss drops a hoard, amounts sane', () => {
  const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
  const elite = rollDrops(eliteStats(DUNGEON_MONSTERS.mossguardian),
    seq([0.99]), { elite: true });
  assert.ok(elite.some((d) => d.kind === 'crystal'), 'elite crystal guaranteed');
  assert.ok(elite.some((d) => d.kind === 'health'));
  const boss = rollDrops(bossStats(DUNGEON_DEFS[4]), seq([0.5]), { boss: true });
  assert.ok(boss.filter((d) => d.kind === 'coins').length >= 2);
  assert.ok(boss.some((d) => d.kind === 'crystal' && d.amount >= 2));
  assert.ok(boss.some((d) => d.kind === 'health' && d.amount >= 40));
  for (let i = 0; i < 200; i++) {
    for (const d of rollDrops(DUNGEON_MONSTERS.thornwolf, Math.random)) {
      assert.ok(['coins', 'crystal', 'health'].includes(d.kind));
      assert.ok(d.amount > 0);
    }
  }
});

test('objectives track monsters, elite, boss, chest and next step', () => {
  const def = DUNGEON_DEFS[0];
  const fresh = dungeonObjectives(def, {
    puzzleProgress: 1, solved: false, monstersDefeated: 2, monstersTotal: 10,
    elitesDefeated: 0, elitesTotal: 1, bossDefeated: false, mainChestOpened: false,
  });
  assert.equal(fresh.lines.length, 5);
  assert.equal(fresh.next.id, 'monsters');
  assert.equal(fresh.complete, false);
  const done = dungeonObjectives(def, {
    puzzleProgress: 3, solved: true, monstersDefeated: 10, monstersTotal: 10,
    elitesDefeated: 1, elitesTotal: 1, bossDefeated: true, mainChestOpened: true,
  });
  assert.equal(done.complete, true);
  assert.equal(done.next.id, 'exit');
  assert.ok(done.lines.slice(0, 4).every((l) => l.done));
});

// -------------------------------------------------------------------- save
test('save: old dungeon entries keep exact shape; V9 fields preserved and filtered', () => {
  const old = defaultWorldState();
  old.dungeons = { 'mossy-hollow': { completed: true, solved: true, chestOpened: true } };
  const cleanOld = sanitizeWorldState(old);
  assert.deepEqual(cleanOld.dungeons['mossy-hollow'],
    { completed: true, solved: true, chestOpened: true });
  assert.deepEqual(sanitizeWorldState(cleanOld), cleanOld, 'idempotent');

  const v9 = defaultWorldState();
  v9.dungeons = {
    'ember-forge': {
      completed: false, solved: true, chestOpened: false, entered: true,
      bossDefeated: false, sideChests: ['west', 'elite', 'bogus', 'west'], clears: 2,
    },
  };
  const clean = sanitizeWorldState(v9);
  assert.equal(clean.dungeons['ember-forge'].entered, true);
  assert.deepEqual(clean.dungeons['ember-forge'].sideChests, ['west', 'elite']);
  assert.equal(clean.dungeons['ember-forge'].clears, 2);
  assert.deepEqual(sanitizeWorldState(clean), clean, 'idempotent with V9 fields');

  const legacy = defaultWorldState();
  legacy.dungeons = { 'sky-temple': { completed: true, solved: true, chest: true } };
  assert.equal(sanitizeWorldState(legacy).dungeons['sky-temple'].chestOpened, true);
});

// ------------------------------------------------------------------ wiring
test('wiring: main creates/updates dungeons, combat enforces dungeon LOS, no outdoor rune circles', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /createDungeons\(scene/);
  assert.match(main, /safe\('Dungeons',\(\)=>dungeons\.update/);
  assert.match(main, /combat,adventure,dungeons/);
  const combat = readFileSync(new URL('../src/combat/combat.js', import.meta.url), 'utf8');
  assert.match(combat, /enemyVisibleFrom/);
  assert.match(combat, /no sword through walls/);
  assert.match(combat, /updateDungeonEnemy/);
  assert.match(combat, /registerEnemy:spawnEnemy/);
  assert.match(combat, /setDeathHandler/);
  const adventure = readFileSync(new URL('../src/adventure/adventure.js', import.meta.url), 'utf8');
  assert.ok(!/runeStone|spawnDungeonRunes/.test(adventure),
    'outdoor dungeon rune circles removed');
  const runtime = readFileSync(new URL('../src/dungeon/dungeons.js', import.meta.url), 'utf8');
  assert.match(runtime, /KeyG/);
  assert.match(runtime, /dungeontracker/);
  assert.match(runtime, /setIndoor\(true\)/);
  // Segment colliders must use the collision registry shape (seg:true +
  // midpoint); a kind:'segment' collider NaNs every actor position.
  assert.ok(!/kind: 'segment'/.test(runtime), 'no malformed segment colliders');
  assert.match(runtime, /seg: true/);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /#dungeontracker/);
  assert.match(css, /#dungeonprompt/);
  assert.match(css, /#dungeonfade/);
});
