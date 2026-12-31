// V9 Stages 6-9: dragon-assisted combat, elemental abilities, unique
// dungeon bosses, rewards/inventory. Run: node --test tests/v9-stages6-9.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DRAGON_COMMANDS, ASSIST_TUNING, createDragonAssist, elementalProfile,
  applyElementalStatus, tickElementalStatuses, statusModifiers,
  mountedSpace, dungeonSpaceAt, steerAround,
} from '../src/combat/dragon-core.js';
import { LEGENDARIES, ZEPHYRA_ABILITIES } from '../src/dragon/legendary.js';
import { DUNGEON_DEFS, buildLayout, bossStats } from '../src/dungeon/core.js';
import { BOSS_DESIGNS, bossDesignFor, bossPhaseFor, createBossBrain }
  from '../src/dungeon/boss-core.js';
import {
  ITEMS, MATERIALS, RARE_EGGS, DUNGEON_LOOT, REPLAY_RATE,
  defaultInventory, sanitizeInventory, equipmentStats, equipItem,
  upgradeItem, dungeonReward, claimReward, rewardSummary,
} from '../src/combat/rewards-core.js';
import { createSave, defaultState } from '../src/dragon/save.js';
import { sanitizeWorldState, defaultWorldState } from '../src/adventure/core.js';

const enemy = (id, x, z, o = {}) => ({ id, x, z, alive: true, visible: true, ...o });
const ctx = (enemies, o = {}) => ({
  dragon: { x: 0, z: 0 }, player: { x: 4, z: 0 }, enemies,
  element: 'Wind', ...o,
});

// ------------------------------------------------------------- Stage 6
test('commands: Follow/Attack/Stay/Return with keys and UI hints', () => {
  assert.deepEqual(Object.keys(DRAGON_COMMANDS),
    ['follow', 'attack', 'stay', 'return']);
  for (const c of Object.values(DRAGON_COMMANDS))
    assert.ok(c.label && c.icon && c.key && c.hint);
  const combat = readFileSync(new URL('../src/combat/combat.js', import.meta.url), 'utf8');
  assert.match(combat, /commandbar/);
  assert.match(combat, /KeyF:'follow'/);
  assert.match(combat, /KeyX:'attack'/);
  assert.match(combat, /KeyZ:'stay'/);
  assert.match(combat, /KeyV:'return'/);
  assert.match(combat, /setDragonCommand/);
});

test('assist follow: guards the rider, ignores distant/non-threats', () => {
  const a = createDragonAssist();
  // Distant calm enemy: no engagement, dragon stays with rider.
  let r = a.update(0.1, ctx([enemy('far', 40, 0)]));
  assert.equal(r.targetId, null);
  assert.equal(r.action, null);
  // Enemy threatening the rider: engage + protect priority.
  r = a.update(0.1, ctx([
    enemy('calm', 12, 6),
    enemy('threat', 7, 0, { threatening: true, targetKind: 'player' }),
  ]));
  assert.equal(r.targetId, 'threat');
  assert.equal(r.mode, 'engage');
  assert.ok(r.move, 'moves to intercept');
});

test('assist: never detects through walls (visible flag), leash respected', () => {
  const a = createDragonAssist();
  const r = a.update(0.1, ctx([
    enemy('hidden', 6, 0, { visible: false, threatening: true }),
  ]));
  assert.equal(r.targetId, null);
  assert.equal(r.action, null);
  const b = createDragonAssist();
  b.setCommand('follow');
  const r2 = b.update(0.1, ctx([enemy('leashed', 90, 0, { threatening: true })]));
  assert.equal(r2.targetId, null, 'beyond leash from rider');
});

test('assist attacks on cooldowns, not continuously: bite/breath/wing', () => {
  const a = createDragonAssist();
  a.setCommand('attack');
  // Breath at range, then no repeat until cooldown expires.
  let r = a.update(0.1, ctx([enemy('e1', 12, 0)]));
  assert.equal(r.action?.kind, 'breath');
  r = a.update(0.1, ctx([enemy('e1', 12, 0)]));
  assert.equal(r.action, null, 'breath on cooldown');
  assert.ok(r.cooldowns.breath > 6);
  // Bite up close on its own cooldown.
  const b = createDragonAssist(); b.setCommand('attack');
  r = b.update(0.1, ctx([enemy('e1', 4, 0)]));
  assert.equal(r.action?.kind, 'bite');
  r = b.update(0.5, ctx([enemy('e1', 4, 0)]));
  assert.equal(r.action, null, 'bite not continuous');
  // Wing burst into a cluster.
  const c = createDragonAssist(); c.setCommand('attack');
  r = c.update(0.1, ctx([enemy('a', 5, 0), enemy('b', 6, 1), enemy('c', 5, -2)]));
  assert.equal(r.action?.kind, 'wing');
  assert.ok(ASSIST_TUNING.biteCooldown > 1.5 && ASSIST_TUNING.breathCooldown > 5);
});

test('assist commands: attack hunts, stay holds, return comes back then follows', () => {
  const a = createDragonAssist();
  a.setCommand('attack');
  let r = a.update(0.1, ctx([enemy('prey', 24, 0)]));
  assert.equal(r.targetId, 'prey');
  assert.ok(r.move.speed > 8);
  // Target dies: attack mode falls back toward the rider.
  r = a.update(0.6, ctx([]));
  assert.equal(r.targetId, null);

  const s = createDragonAssist();
  s.setCommand('stay', { dragon: { x: 0, z: 0 } });
  r = s.update(0.1, ctx([enemy('far', 30, 0, { threatening: true })],
    { player: { x: 30, z: 0 } }));
  assert.equal(r.targetId, null, 'stay does not chase across the map');
  r = s.update(0.1, ctx([enemy('close', 5, 0)]));
  assert.equal(r.targetId, 'close', 'stay strikes what comes close');

  const back = createDragonAssist();
  back.setCommand('return');
  r = back.update(0.1, ctx([enemy('e', 6, 0, { threatening: true })],
    { player: { x: 25, z: 0 } }));
  assert.equal(r.mode, 'returning');
  assert.equal(r.action, null, 'return breaks off combat');
  r = back.update(0.1, ctx([], { player: { x: 3, z: 0 } }));
  assert.equal(r.command, 'follow', 'arrived: back to follow');
  assert.ok(r.events.includes('returned'));
});

test('mounted geometry: V10.2 massive corridors/chambers/sky allow flight', () => {
  assert.equal(mountedSpace({ width: 9, depth: 30, ceiling: 12 }).canFly, false);
  assert.equal(mountedSpace({ width: 30, depth: 27, ceiling: 12 }).canFly, true);
  assert.equal(mountedSpace({ width: 40, depth: 40, ceiling: 7 }).canFly, false);
  assert.equal(mountedSpace({}).canFly, true, 'open world');
  for (const def of DUNGEON_DEFS) {
    const layout = buildLayout(def);
    const corr = dungeonSpaceAt(layout,
      { x: layout.entry.x, z: layout.entry.z + 18 }); // entry corridor
    assert.equal(mountedSpace(corr).canFly, true, `${def.id} massive corridor flyable`);
    const arena = dungeonSpaceAt(layout, layout.bossArena);
    assert.equal(mountedSpace(arena).canFly, true, `${def.id} boss arena flyable`);
  }
  const riding = readFileSync(new URL('../src/dragon/riding.js', import.meta.url), 'utf8');
  assert.match(riding, /groundSpeed/);
  assert.match(riding, /Too narrow to fly/);
  assert.match(riding, /KeyQ/);
  assert.match(riding, /dodgeT/);
});

test('steerAround avoids obstacles instead of walking through them', () => {
  const goal = { x: 20, z: 0 };
  const clear = steerAround({ x: 0, z: 0 }, goal, [], 1.2, 0);
  assert.equal(clear.avoiding, false);
  const blocked = steerAround({ x: 0, z: 0 }, goal,
    [{ x: 6, z: 0.4, r: 1.6, top: 8 }], 1.2, 0);
  assert.equal(blocked.avoiding, true);
  assert.ok(Math.abs(blocked.z) > 2, 'tangent point clears the obstacle');
  const wall = steerAround({ x: 0, z: 0 }, goal,
    [{ seg: true, x1: 6, z1: -4, x2: 6, z2: 4, r: 0.55, top: 12 }], 1.2, 0);
  assert.equal(wall.avoiding, true);
});

// ------------------------------------------------------------- Stage 7
test('elemental profiles cover fire/ice/lightning/nature/shadow/wind', () => {
  assert.equal(elementalProfile('Fire').status, 'burn');
  assert.equal(elementalProfile('Ice').status, 'freeze');
  assert.equal(elementalProfile('Lightning').status, 'stun');
  assert.equal(elementalProfile('Nature').heal, true);
  assert.equal(elementalProfile('Shadow').teleport, true);
  assert.equal(elementalProfile('Wind').knockback > 0, true);
  assert.equal(elementalProfile('Sky').element, 'Wind', 'Zephyra is Wind');
  assert.equal(elementalProfile('weaken').element, 'Shadow');
});

test('statuses: burn DoT, freeze slow, root/stun stop, weaken, disrupt', () => {
  const st = {};
  assert.equal(applyElementalStatus(st, 'burn', { damage: 40 }), 'burn');
  const tick = tickElementalStatuses(st, 1);
  assert.ok(tick.burnDamage > 5, 'burn ticks damage');
  applyElementalStatus(st, 'freeze', { duration: 3 });
  assert.ok(statusModifiers(st).speedMul <= 0.1, 'fresh freeze near-stops');
  tickElementalStatuses(st, 1.2);
  assert.equal(statusModifiers(st).speedMul, 0.35, 'then deep slow');
  const st2 = {};
  applyElementalStatus(st2, 'root', {});
  assert.equal(statusModifiers(st2).speedMul, 0);
  assert.equal(statusModifiers(st2).attackSuppressed, true);
  const st3 = {};
  applyElementalStatus(st3, 'weaken', {});
  assert.ok(statusModifiers(st3).damageDealtMul < 0.75);
  assert.ok(statusModifiers(st3).damageTakenMul > 1.1);
  const st4 = {};
  assert.equal(applyElementalStatus(st4, 'wind', {}), 'disrupt');
  assert.equal(statusModifiers(st4).disrupted, true);
  // Bosses resist hard control, refuse fear, still burn/weaken.
  const boss = {};
  assert.equal(applyElementalStatus(boss, 'fear', { boss: true }), null);
  applyElementalStatus(boss, 'stun', { boss: true, duration: 2 });
  assert.ok(boss.stun.t <= 1, 'boss stun halved');
  assert.equal(applyElementalStatus(boss, 'weaken', { boss: true }), 'weaken');
});

test('every dragon ability carries its element (legendaries + Zephyra wind)', () => {
  const byElement = { Fire: 'burn', Ice: 'freeze', Lightning: null,
    Nature: null, Shadow: null };
  for (const d of LEGENDARIES) {
    for (const a of d.abilities) {
      const profile = elementalProfile(a.elementEffect || a.effect);
      assert.equal(profile.element, d.element,
        `${d.name} ${a.name} is ${d.element}`);
    }
    assert.ok(byElement[d.element] === null ||
      d.abilities[0].effect === byElement[d.element]);
  }
  assert.deepEqual(ZEPHYRA_ABILITIES.map((a) => a.effect),
    ['wind', 'wind', 'fear', 'shield']);
  assert.equal(ZEPHYRA_ABILITIES[2].elementEffect, 'wind');
  // Shield slots are real shields with an elemental burst.
  for (const d of LEGENDARIES.filter((x) => x.id !== 'verdant'))
    assert.equal(d.abilities[3].effect, 'shield', d.name);
});

// ------------------------------------------------------------- Stage 8
test('boss designs: five unique encounters with intros and pattern tables', () => {
  assert.equal(Object.keys(BOSS_DESIGNS).length, 5);
  const patternIds = new Set();
  for (const def of DUNGEON_DEFS) {
    const design = bossDesignFor(def);
    assert.ok(design, def.id);
    assert.ok(design.title && design.intro.length >= 2 && design.deathLine);
    assert.ok(design.patterns.length >= 6, `${def.id} pattern variety`);
    const kinds = new Set(design.patterns.map((p) => p.kind));
    assert.ok(kinds.size >= 4, `${def.id} distinct pattern kinds`);
    for (const p of design.patterns) {
      assert.ok(!patternIds.has(p.id), `unique pattern ${p.id}`);
      patternIds.add(p.id);
      assert.ok(p.telegraph >= 0.75, `${p.id} telegraphed (fair)`);
      assert.ok(p.cooldown >= 5, `${p.id} cooldown`);
      assert.ok(p.phase >= 1 && p.phase <= 3);
    }
    // Each phase unlocks something new.
    for (const phase of [1, 2, 3])
      assert.ok(design.patterns.some((p) => p.phase === phase),
        `${def.id} phase ${phase} unlock`);
    const stats = bossStats(def);
    assert.ok(stats.scale >= 2.1, `${def.id} boss is large`);
  }
  const elements = new Set(Object.values(BOSS_DESIGNS).map((d) => d.element));
  assert.deepEqual([...elements].sort(),
    ['Fire', 'Ice', 'Lightning', 'Nature', 'Shadow']);
});

test('boss brain: intro once, phases unlock patterns, telegraph then execute', () => {
  const design = bossDesignFor('ember-forge');
  const brain = createBossBrain(design, { rng: () => 0, firstPatternDelay: 0.1 });
  let out = brain.update(0.2, { hpFrac: 1, dist: 10, los: true, engaged: true });
  assert.ok(out.events.some((e) => e.type === 'intro'));
  out = brain.update(0.2, { hpFrac: 1, dist: 10, los: true, engaged: true });
  assert.ok(!out.events.some((e) => e.type === 'intro'), 'intro only once');
  // Walk the brain until a pattern executes; it must telegraph first.
  let sawTelegraph = !!out.telegraphing, executed = null;
  for (let i = 0; i < 200 && !executed; i++) {
    out = brain.update(0.1, { hpFrac: 1, dist: 10, los: true, engaged: true });
    if (out.events.some((e) => e.type === 'telegraph')) sawTelegraph = true;
    executed = out.events.find((e) => e.type === 'execute')?.pattern ?? null;
  }
  assert.ok(sawTelegraph && executed, 'telegraph precedes execute');
  assert.equal(executed.phase, 1, 'phase 1 pattern only');
  // Phase transitions at 66% / 33%, enrage at 35%.
  assert.equal(bossPhaseFor(0.9), 1);
  assert.equal(bossPhaseFor(0.5), 2);
  assert.equal(bossPhaseFor(0.2), 3);
  out = brain.update(0.1, { hpFrac: 0.6, dist: 10, los: true, engaged: true });
  assert.ok(out.events.some((e) => e.type === 'phase' && e.phase === 2));
  assert.ok(brain.patternsForPhase().length >
    design.patterns.filter((p) => p.phase === 1).length);
  out = brain.update(0.1, { hpFrac: 0.3, dist: 10, los: true, engaged: true });
  assert.ok(out.events.some((e) => e.type === 'phase' && e.phase === 3));
  assert.ok(out.events.some((e) => e.type === 'enrage'));
  assert.equal(brain.patternsForPhase().length, design.patterns.length);
});

test('boss brain: no patterns without LOS/engagement, damage interrupts', () => {
  const design = bossDesignFor('sky-temple');
  const brain = createBossBrain(design, { rng: () => 0, firstPatternDelay: 0 });
  let out = brain.update(1, { hpFrac: 1, dist: 10, los: false, engaged: true });
  assert.equal(out.telegraphing, null, 'no attack through walls');
  out = brain.update(0.1, { hpFrac: 1, dist: 10, los: true, engaged: false });
  assert.equal(out.telegraphing, null);
  // Engage, get a telegraph, then stagger-interrupt it with heavy damage.
  let tele = null;
  for (let i = 0; i < 100 && !tele; i++) {
    out = brain.update(0.1, { hpFrac: 1, dist: 9, los: true, engaged: true });
    tele = out.telegraphing;
  }
  assert.ok(tele);
  const react = brain.onDamage(200, { heavy: true, source: 'dragon' });
  assert.equal(react.staggered, true);
  assert.equal(react.interrupted, true);
  assert.equal(brain.telegraphing, null);
  assert.equal(brain.damageBySource.dragon, 200, 'player+dragon damage tracked');
  brain.markDefeated();
  out = brain.update(1, { hpFrac: 0, dist: 5, los: true, engaged: true });
  assert.deepEqual(out.events, []);
});

// ------------------------------------------------------------- Stage 9
test('rewards scale by difficulty; first clear full, replay reduced', () => {
  const firsts = DUNGEON_DEFS.map((def) =>
    dungeonReward(def, { source: 'mainChest', firstClear: true, rng: () => 0 }));
  for (let i = 1; i < firsts.length; i++) {
    assert.ok(firsts[i].coins > firsts[i - 1].coins, 'gold scales');
    assert.ok(firsts[i].xp > firsts[i - 1].xp, 'XP scales');
    assert.ok(firsts[i].dragonXp > firsts[i - 1].dragonXp, 'dragon XP scales');
    assert.ok(firsts[i].crystals >= firsts[i - 1].crystals, 'crystals scale');
  }
  for (const [i, def] of DUNGEON_DEFS.entries()) {
    const first = firsts[i];
    assert.ok(first.items.length >= 2, `${def.id} equipment on first clear`);
    assert.ok(Object.keys(first.eggs).length === 1, `${def.id} rare egg`);
    assert.ok(Object.keys(first.materials).length === 1, `${def.id} legendary material`);
    const replay = dungeonReward(def,
      { source: 'mainChest', firstClear: false, rng: () => 0.99 });
    assert.ok(replay.coins <= first.coins * REPLAY_RATE + 1, 'replay gold reduced');
    assert.ok(replay.xp < first.xp, 'replay XP reduced');
    assert.deepEqual(replay.items, [], 'replay never duplicates uniques');
    const bossFirst = dungeonReward(def, { source: 'boss', firstClear: true });
    assert.deepEqual(bossFirst.items, [DUNGEON_LOOT[def.id].bossItem]);
    assert.equal(ITEMS[bossFirst.items[0]].slot, 'dragon');
  }
});

test('claimReward anti-dupe: same key never pays twice, uniques convert', () => {
  const progress = { inventory: defaultInventory(), crystals: 0 };
  const def = DUNGEON_DEFS[0];
  const reward = dungeonReward(def, { source: 'mainChest', firstClear: true });
  const applied = claimReward(progress, 'mossy-hollow:main:first', reward);
  assert.ok(applied && applied.items.length >= 2);
  assert.equal(claimReward(progress, 'mossy-hollow:main:first', reward), null,
    'second claim refused');
  assert.equal(Object.keys(progress.inventory.items).length, applied.items.length);
  // A different key carrying an already-owned unique converts to crystals.
  const again = claimReward(progress, 'other:key',
    { items: [applied.items[0]], crystals: 1 });
  assert.deepEqual(again.items, []);
  assert.ok(again.crystals >= 4);
  assert.ok(rewardSummary(applied).includes('XP'));
});

test('inventory sanitize + equipment effects are functional numbers', () => {
  const inv = sanitizeInventory({
    items: { 'tempest-edge': 1, bogus: 5, 'stormweave-aegis': 1 },
    equipment: { weapon: 'tempest-edge', armor: 'tempest-edge', dragon: 'nope' },
    materials: { 'tempest-heart': 3 }, eggs: { 'lightning-egg': 1 },
    upgrades: { 'tempest-edge': 2 }, claimed: { 'a:b': true, bad: 'yes' },
  });
  assert.deepEqual(Object.keys(inv.items).sort(),
    ['stormweave-aegis', 'tempest-edge']);
  assert.equal(inv.equipment.weapon, 'tempest-edge');
  assert.equal(inv.equipment.armor, null, 'wrong slot rejected');
  const stats = equipmentStats(inv);
  assert.ok(stats.swordDamageMul > 1.45, 'upgrade scales effect');
  assert.ok(stats.abilityCooldownMul < 1);
  // Equip/unequip toggling.
  const r = equipItem(inv, 'stormweave-aegis');
  assert.equal(r.equipped, true);
  assert.ok(equipmentStats(r.inventory).maxHp >= 65);
  assert.ok(equipmentStats(r.inventory).damageTakenMul < 0.85);
  // Forge upgrade consumes materials + crystals.
  const progress = { inventory: r.inventory, crystals: 5 };
  const up = upgradeItem(progress, 'stormweave-aegis');
  assert.equal(up.ok, true);
  assert.equal(progress.crystals, 3);
  assert.equal(Object.values(progress.inventory.materials)
    .reduce((s, n) => s + n, 0), 1);
  assert.equal(upgradeItem({ inventory: defaultInventory(), crystals: 9 },
    'tempest-edge').ok, false);
});

test('save compatibility: old saves gain inventory; dungeon claim flags persist', () => {
  const old = defaultState();
  delete old.combat.inventory;
  old.world.dungeons = { 'mossy-hollow': { completed: true, solved: true, chestOpened: true } };
  const storage = { data: JSON.stringify(old),
    getItem() { return this.data; }, setItem(k, v) { this.data = v; } };
  const loaded = createSave(storage).load();
  assert.deepEqual(loaded.combat.inventory, defaultInventory());
  assert.equal(loaded.world.dungeons['mossy-hollow'].completed, true);
  // Claim flags sanitize + roundtrip.
  const w = defaultWorldState();
  w.dungeons = { 'ember-forge': { completed: true, solved: true, chestOpened: true,
    firstClearClaimed: true, bossRewardClaimed: true, clears: 3, lastRun: 42 } };
  const clean = sanitizeWorldState(w);
  assert.equal(clean.dungeons['ember-forge'].firstClearClaimed, true);
  assert.equal(clean.dungeons['ember-forge'].bossRewardClaimed, true);
  assert.deepEqual(sanitizeWorldState(clean), clean, 'idempotent');
  // Every catalogue entry is well-formed.
  for (const it of Object.values(ITEMS))
    assert.ok(it.name && it.icon && it.slot && Object.keys(it.effects).length);
  for (const m of Object.values(MATERIALS)) assert.ok(m.name && m.element);
  for (const e of Object.values(RARE_EGGS)) assert.ok(e.name && e.element && e.rarity);
});

test('wiring: combat/dungeons/riding carry stages 6-9', () => {
  const combat = readFileSync(new URL('../src/combat/combat.js', import.meta.url), 'utf8');
  for (const needle of ['createDragonAssist', 'updateAssist', 'executeBossPattern',
    'showBossIntro', 'claimDungeonReward', 'renderInventory', 'bossintro',
    'equipmentStats', 'targetRing'])
    assert.match(combat, new RegExp(needle), needle);
  const dungeons = readFileSync(new URL('../src/dungeon/dungeons.js', import.meta.url), 'utf8');
  for (const needle of ['createBossBrain', 'bossDesignFor', 'claimDungeonReward',
    'firstClearClaimed', 'bossRewardClaimed', 'summonMinions', 'applyBossStatus'])
    assert.match(dungeons, new RegExp(needle), needle);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /#commandbar/);
  assert.match(css, /#bossintro/);
});
