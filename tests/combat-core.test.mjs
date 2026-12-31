// Run: node --test tests/combat-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ENEMY_TYPES, ABILITIES, ATTACKS,
  xpForLevel, applyRewards, inArc, createCooldowns,
  createEnemyAI, bossPhase, bossAttackForPhase,
  damageAfterShield, SHIELD_DAMAGE_MULTIPLIER,
} from '../src/combat/core.js';

const EPS = 1e-9;
const near = (a, b) => Math.abs(a - b) <= 1e-6;

/** Advance an AI in small steps, collecting every event. */
function run(ai, seconds, dist, opts = {}, step = 0.05) {
  const events = [];
  for (let t = 0; t < seconds - EPS; t += step) {
    events.push(...ai.update(Math.min(step, seconds - t), dist, opts));
  }
  return events;
}

// ---------------------------------------------------------------- tables

test('ENEMY_TYPES has exactly the five types with complete stat blocks', () => {
  assert.deepEqual(Object.keys(ENEMY_TYPES).sort(),
    ['boss', 'goblin', 'guardian', 'shade', 'wolf']);
  const fields = ['name', 'hp', 'speed', 'damage', 'range', 'detect', 'leash',
    'attackCooldown', 'windup', 'xp', 'coins', 'crystals', 'respawn',
    'radius', 'height'];
  for (const [id, e] of Object.entries(ENEMY_TYPES)) {
    for (const f of fields) assert.ok(f in e, `${id} missing ${f}`);
    assert.equal(typeof e.name, 'string');
    assert.ok(e.name.length > 0);
    for (const f of fields.slice(1)) {
      assert.ok(Number.isFinite(e[f]) && e[f] >= 0, `${id}.${f} = ${e[f]}`);
    }
    // Sane relationships the AI relies on.
    assert.ok(e.hp > 0 && e.speed > 0 && e.damage > 0, id);
    assert.ok(e.detect > e.range, `${id}: detect must exceed attack range`);
    assert.ok(e.leash > e.detect, `${id}: leash must exceed detect`);
    assert.ok(e.windup > 0, `${id}: attacks must be telegraphed`);
    assert.ok(e.attackCooldown > e.windup, `${id}: cooldown pacing`);
    assert.ok(e.radius > 0 && e.height > 0, id);
  }
});

test('enemy tuning: boss is the apex, only boss never respawns', () => {
  const { wolf, goblin, guardian, shade, boss } = ENEMY_TYPES;
  assert.equal(boss.respawn, 0);
  for (const e of [wolf, goblin, guardian, shade]) assert.ok(e.respawn > 0);
  for (const e of [wolf, goblin, guardian, shade]) {
    assert.ok(boss.hp > e.hp && boss.damage > e.damage && boss.xp > e.xp);
    assert.ok(boss.radius > e.radius && boss.height > e.height);
  }
  assert.ok(guardian.hp > shade.hp && shade.hp > wolf.hp && wolf.hp > goblin.hp);
  assert.ok(shade.speed > wolf.speed && guardian.speed < goblin.speed);
  // Forgiving: no single non-boss hit takes a quarter of 100 player HP.
  for (const e of [wolf, goblin, guardian, shade]) assert.ok(e.damage < 25);
});

test('ABILITIES: breath/wing/roar/shield with cooldown+stamina, optional fields only where meaningful', () => {
  assert.deepEqual(Object.keys(ABILITIES).sort(), ['breath', 'roar', 'shield', 'wing']);
  for (const [id, a] of Object.entries(ABILITIES)) {
    assert.equal(typeof a.name, 'string', id);
    assert.ok(a.cooldown > 0 && a.stamina > 0, id);
  }
  assert.ok(ABILITIES.breath.damage > ABILITIES.wing.damage);
  assert.ok(ABILITIES.breath.radius > 0 && ABILITIES.wing.radius > 0);
  assert.ok(ABILITIES.roar.radius > ABILITIES.breath.radius);
  assert.ok(ABILITIES.roar.duration > 0);
  assert.equal(ABILITIES.roar.damage, undefined);
  assert.ok(ABILITIES.shield.duration > 0);
  assert.equal(ABILITIES.shield.damage, undefined);
  assert.equal(ABILITIES.shield.radius, undefined);
  assert.ok(ABILITIES.shield.cooldown > ABILITIES.shield.duration);
});

test('ATTACKS: heavy hits harder/wider/slower than basic', () => {
  assert.deepEqual(Object.keys(ATTACKS).sort(), ['basic', 'heavy']);
  for (const a of Object.values(ATTACKS)) {
    assert.ok(a.damage > 0 && a.range > 0 && a.cooldown > 0 && a.windup >= 0);
    assert.ok(a.arc > 0 && a.arc <= Math.PI * 2);
  }
  assert.ok(ATTACKS.heavy.damage > ATTACKS.basic.damage);
  assert.ok(ATTACKS.heavy.arc > ATTACKS.basic.arc);
  assert.ok(ATTACKS.heavy.cooldown > ATTACKS.basic.cooldown);
  assert.ok(ATTACKS.heavy.windup > ATTACKS.basic.windup);
});

test('tables are frozen against accidental mutation', () => {
  assert.ok(Object.isFrozen(ENEMY_TYPES) && Object.isFrozen(ENEMY_TYPES.wolf));
  assert.ok(Object.isFrozen(ABILITIES) && Object.isFrozen(ABILITIES.breath));
  assert.ok(Object.isFrozen(ATTACKS) && Object.isFrozen(ATTACKS.basic));
});

// ---------------------------------------------------------------- XP

test('xpForLevel curve starts at 100 and grows monotonically', () => {
  assert.equal(xpForLevel(1), 100);
  assert.equal(xpForLevel(2), 150);
  assert.equal(xpForLevel(3), 200);
  assert.equal(xpForLevel(10), 550);
  for (let lv = 1; lv < 50; lv++) assert.ok(xpForLevel(lv + 1) > xpForLevel(lv));
  // Junk levels degrade to level 1 instead of NaN.
  assert.equal(xpForLevel(0), 100);
  assert.equal(xpForLevel(-3), 100);
  assert.equal(xpForLevel(NaN), 100);
  assert.equal(xpForLevel(2.9), 150);
});

test('applyRewards adds currency without levelling', () => {
  const p = { level: 1, xp: 10, coins: 5, crystals: 1 };
  assert.deepEqual(applyRewards(p, { xp: 30, coins: 12, crystals: 2 }),
    { levelsGained: 0 });
  assert.deepEqual(p, { level: 1, xp: 40, coins: 17, crystals: 3 });
});

test('applyRewards: exact threshold levels up with 0 xp left', () => {
  const p = { level: 1, xp: 99, coins: 0, crystals: 0 };
  assert.deepEqual(applyRewards(p, { xp: 1 }), { levelsGained: 1 });
  assert.equal(p.level, 2);
  assert.equal(p.xp, 0);
});

test('applyRewards handles multi-level gains with carry-over', () => {
  const p = { level: 1, xp: 90, coins: 0, crystals: 0 };
  // 90+260=350; -100 (L2) =250; -150 (L3) =100 left toward 200.
  assert.deepEqual(applyRewards(p, { xp: 260 }), { levelsGained: 2 });
  assert.equal(p.level, 3);
  assert.equal(p.xp, 100);
  assert.ok(p.xp < xpForLevel(p.level));
});

test('applyRewards repairs missing fields and clamps negative rewards', () => {
  const p = {};
  applyRewards(p, { xp: 30, coins: 5 });
  assert.deepEqual(p, { level: 1, xp: 30, coins: 5, crystals: 0 });
  assert.ok(!('rareRewards' in p), 'rareRewards not invented');

  const q = { level: 2, xp: 10, coins: 10, crystals: 10 };
  applyRewards(q, { xp: -50, coins: -5, crystals: NaN });
  assert.deepEqual(q, { level: 2, xp: 10, coins: 10, crystals: 10 });

  const r = { level: 0, xp: -20, coins: 'x', crystals: undefined };
  applyRewards(r, {});
  assert.deepEqual(r, { level: 1, xp: 0, coins: 0, crystals: 0 });
  assert.throws(() => applyRewards(null, { xp: 1 }), TypeError);
});

test('applyRewards: rareRewards tracked only when present/granted, +1 per level', () => {
  const p = { level: 1, xp: 90, coins: 0, crystals: 0, rareRewards: 2 };
  applyRewards(p, { xp: 260 }); // two levels
  assert.equal(p.rareRewards, 4);

  const q = { level: 1, xp: 0, coins: 0, crystals: 0 };
  applyRewards(q, { rareRewards: 1 }); // granted, no level
  assert.equal(q.rareRewards, 1);
});

test('enemy kill rewards feed applyRewards end to end', () => {
  const p = { level: 1, xp: 0, coins: 0, crystals: 0 };
  const boss = ENEMY_TYPES.boss;
  const { levelsGained } = applyRewards(p,
    { xp: boss.xp, coins: boss.coins, crystals: boss.crystals });
  assert.ok(levelsGained >= 2);
  assert.equal(p.coins, 250);
  assert.equal(p.crystals, 5);
});

// ---------------------------------------------------------------- inArc

test('inArc yaw convention: forward = (sin yaw, cos yaw)', () => {
  const o = { x: 0, z: 0 };
  // yaw 0 faces +z
  assert.ok(inArc(o, 0, { x: 0, z: 5 }, 6, 1));
  assert.ok(!inArc(o, 0, { x: 0, z: -5 }, 6, 1));
  assert.ok(!inArc(o, 0, { x: 5, z: 0 }, 6, 1));
  // yaw +PI/2 faces +x
  assert.ok(inArc(o, Math.PI / 2, { x: 5, z: 0 }, 6, 1));
  assert.ok(!inArc(o, Math.PI / 2, { x: -5, z: 0 }, 6, 1));
  // yaw PI faces -z, yaw -PI/2 faces -x
  assert.ok(inArc(o, Math.PI, { x: 0, z: -5 }, 6, 1));
  assert.ok(inArc(o, -Math.PI / 2, { x: -5, z: 0 }, 6, 1));
  // wrapped yaw behaves the same
  assert.ok(inArc(o, Math.PI * 2, { x: 0, z: 5 }, 6, 1));
});

test('inArc range and arc edges are inclusive', () => {
  const o = { x: 0, z: 0 };
  assert.ok(inArc(o, 0, { x: 0, z: 6 }, 6, 1), 'exactly at range');
  assert.ok(!inArc(o, 0, { x: 0, z: 6.01 }, 6, 1), 'just out of range');
  // Target exactly 45 degrees off facing, arc PI/2 (half-angle 45 deg).
  const d = 5 / Math.SQRT2;
  assert.ok(inArc(o, 0, { x: d, z: d }, 6, Math.PI / 2));
  assert.ok(inArc(o, 0, { x: -d, z: d }, 6, Math.PI / 2), 'symmetric');
  const a = Math.PI / 4 + 0.05;
  assert.ok(!inArc(o, 0, { x: Math.sin(a) * 5, z: Math.cos(a) * 5 }, 6, Math.PI / 2));
  // Behind is outside any sane melee arc, inside a full circle.
  assert.ok(!inArc(o, 0, { x: 0, z: -3 }, 6, ATTACKS.heavy.arc));
  assert.ok(inArc(o, 0, { x: 0, z: -3 }, 6, Math.PI * 2));
});

test('inArc handles offset attacker, point blank, arrays, junk', () => {
  assert.ok(inArc({ x: 10, z: 10 }, 0, { x: 10, z: 12 }, 3, 1));
  assert.ok(!inArc({ x: 10, z: 10 }, 0, { x: 10, z: 8 }, 3, 1));
  assert.ok(inArc({ x: 1, z: 1 }, 2.3, { x: 1, z: 1 }, 0.5, 0.1), 'point blank');
  assert.ok(inArc([0, 0], 0, [0, 4], 5, 1), 'array positions');
  assert.ok(inArc({ x: 0, y: 0 }, 0, { x: 0, y: 4 }, 5, 1), '{x,y} positions');
  assert.ok(!inArc(null, 0, { x: 0, z: 1 }, 5, 1));
  assert.ok(!inArc({ x: 0, z: 0 }, NaN, { x: 0, z: 1 }, 5, 1));
  assert.ok(!inArc({ x: 0, z: 0 }, 0, { x: 0, z: 1 }, -5, 1));
  assert.ok(!inArc({ x: 0, z: 0 }, 0, { x: 0, z: 1 }, 5, -1));
});

test('inArc with ATTACKS data: basic cone vs heavy cone', () => {
  const o = { x: 0, z: 0 };
  const side = { x: 2, z: 0.5 }; // well off-axis, in both ranges
  assert.ok(!inArc(o, 0, side, ATTACKS.basic.range, ATTACKS.basic.arc));
  assert.ok(inArc(o, 0, { x: 0, z: ATTACKS.basic.range },
    ATTACKS.basic.range, ATTACKS.basic.arc));
});

// ---------------------------------------------------------------- cooldowns

test('cooldowns: trigger, remaining, fraction, ready', () => {
  const cd = createCooldowns();
  assert.ok(cd.ready('breath', 0), 'unknown name is ready');
  assert.equal(cd.remaining('breath', 0), 0);
  assert.equal(cd.fraction('breath', 0), 0);

  assert.equal(cd.trigger('breath', 10, 6), 16, 'returns ready-at time');
  assert.ok(!cd.ready('breath', 10));
  assert.ok(!cd.ready('breath', 15.99));
  assert.ok(cd.ready('breath', 16));
  assert.ok(cd.ready('breath', 100));
  assert.equal(cd.remaining('breath', 10), 6);
  assert.equal(cd.remaining('breath', 13), 3);
  assert.equal(cd.remaining('breath', 16), 0);
  assert.equal(cd.remaining('breath', 99), 0, 'never negative');
  // fraction = fraction REMAINING: 1 at trigger -> 0 when ready.
  assert.equal(cd.fraction('breath', 10, 6), 1);
  assert.equal(cd.fraction('breath', 13, 6), 0.5);
  assert.equal(cd.fraction('breath', 16, 6), 0);
  assert.equal(cd.fraction('breath', 13), 0.5, 'cd defaults to triggered duration');
  assert.equal(cd.fraction('breath', 13, 12), 0.25, 'explicit cd is denominator');
});

test('cooldowns are independent and retriggering restarts them', () => {
  const cd = createCooldowns();
  cd.trigger('breath', 0, ABILITIES.breath.cooldown);
  cd.trigger('shield', 0, ABILITIES.shield.cooldown);
  assert.ok(cd.ready('breath', ABILITIES.breath.cooldown));
  assert.ok(!cd.ready('shield', ABILITIES.breath.cooldown));

  cd.trigger('breath', 5, 6);
  assert.ok(!cd.ready('breath', 6), 'restarted, not stacked');
  assert.ok(cd.ready('breath', 11));

  cd.trigger('instant', 3, 0);
  assert.ok(cd.ready('instant', 3), 'zero cooldown is immediately ready');
  cd.trigger('negative', 3, -5);
  assert.ok(cd.ready('negative', 3));
  assert.equal(cd.fraction('instant', 3, 0), 0);
});

// ---------------------------------------------------------------- enemy AI

test('AI starts idle at full hp, patrols after timer, returns to idle', () => {
  const ai = createEnemyAI('wolf', { x: 3, z: -2 }, { rng: () => 0 });
  assert.equal(ai.state, 'idle');
  assert.equal(ai.hp, ENEMY_TYPES.wolf.hp);
  assert.equal(ai.maxHp, ENEMY_TYPES.wolf.hp);
  assert.equal(ai.type, 'wolf');
  assert.deepEqual(ai.home, { x: 3, z: -2 });

  // rng 0 => idle 2.5s, patrol 3s. Player far away throughout.
  assert.deepEqual(run(ai, 2.4, 100), []);
  assert.equal(ai.state, 'idle');
  run(ai, 0.2, 100);
  assert.equal(ai.state, 'patrol');
  run(ai, 2.8, 100);
  assert.equal(ai.state, 'patrol');
  run(ai, 0.4, 100);
  assert.equal(ai.state, 'idle');
});

test('AI idle/patrol timing is deterministic with a seeded rng', () => {
  const seeded = (seed) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const trace = () => {
    const ai = createEnemyAI('goblin', { x: 0, z: 0 }, { rng: seeded(42) });
    const states = [];
    for (let i = 0; i < 200; i++) { ai.update(0.1, 100); states.push(ai.state); }
    return states.join(',');
  };
  assert.equal(trace(), trace());
  assert.ok(trace().includes('patrol') && trace().includes('idle'));
});

test('AI detects player at detect radius from idle and patrol', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  assert.deepEqual(ai.update(0.1, wolf.detect + 0.01), []);
  assert.equal(ai.state, 'idle');
  assert.deepEqual(ai.update(0.1, wolf.detect), ['detected'], 'edge inclusive');
  assert.equal(ai.state, 'chase');

  const ai2 = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  run(ai2, 2.6, 100);
  assert.equal(ai2.state, 'patrol');
  assert.deepEqual(ai2.update(0.1, wolf.detect - 1), ['detected']);
  assert.equal(ai2.state, 'chase');
});

test('AI chase -> windup in range -> attack event -> attack state -> chase', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, 10); // detected
  assert.equal(ai.state, 'chase');
  assert.deepEqual(run(ai, 1, wolf.range + 1), [], 'no windup out of range');
  assert.equal(ai.state, 'chase');

  assert.deepEqual(ai.update(0.05, wolf.range), ['windup'], 'range edge inclusive');
  assert.equal(ai.state, 'windup');
  assert.ok(near(ai.windupRemaining, wolf.windup));

  assert.deepEqual(run(ai, wolf.windup - 0.05, wolf.range), [],
    'no attack before windup elapses');
  assert.equal(ai.state, 'windup');
  assert.deepEqual(ai.update(0.1, wolf.range), ['attack']);
  assert.equal(ai.state, 'attack');
  assert.ok(ai.attackCooldownRemaining > 0);

  run(ai, 0.2, wolf.range);
  assert.equal(ai.state, 'attack', 'brief strike/recover state');
  run(ai, 0.1, wolf.range);
  assert.equal(ai.state, 'chase', 'back to chase during cooldown');
});

test('AI attack cooldown paces repeated attacks (not overly aggressive)', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, wolf.range); // detected (chase, no windup yet this tick)
  const events = run(ai, 10, wolf.range);
  const attacks = events.filter((e) => e === 'attack').length;
  const windups = events.filter((e) => e === 'windup').length;
  assert.ok(attacks === windups || attacks === windups - 1,
    'every windup becomes exactly one attack (last may still be pending)');
  // Cycle = windup + attack state + remaining cooldown ~= attackCooldown
  // + windup + strike, so ~4-5 attacks in 10s, never a burst.
  assert.ok(attacks >= 4 && attacks <= 6, `attacks=${attacks}`);
});

test('AI windup is not cancelled by dodging out; attack still fires', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, wolf.range);
  ai.update(0.05, wolf.range); // windup
  assert.equal(ai.state, 'windup');
  // Player sprints far away: strike happens (caller range-checks the hit),
  // then the enemy gives up instead of chasing forever.
  const events = run(ai, wolf.windup + 0.1, wolf.detect * 3);
  assert.ok(events.includes('attack'));
  const after = run(ai, 0.4, wolf.detect * 3);
  assert.equal(ai.state, 'return');
  assert.ok(after.includes('lost'));
});

test('AI leashes: distFromHome beyond leash -> return, ignores player, heals at home', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, 10, { distFromHome: 0 });
  ai.takeDamage(20);
  assert.equal(ai.hp, wolf.hp - 20);

  // Exactly at leash: still chasing. Beyond: lost + return.
  assert.deepEqual(ai.update(0.1, 5, { distFromHome: wolf.leash }), []);
  assert.equal(ai.state, 'chase');
  assert.deepEqual(ai.update(0.1, 5, { distFromHome: wolf.leash + 0.1 }), ['lost']);
  assert.equal(ai.state, 'return');
  assert.equal(ai.hp, wolf.hp - 20, 'no heal until home');

  // Player standing right next to it does not re-aggro while returning.
  assert.deepEqual(run(ai, 1, 1, { distFromHome: 10 }), []);
  assert.equal(ai.state, 'return');

  assert.deepEqual(ai.update(0.1, 1, { distFromHome: 0.5 }), ['returned']);
  assert.equal(ai.state, 'idle');
  assert.equal(ai.hp, wolf.hp, 'fully healed at home');
  assert.equal(ai.attackCooldownRemaining, 0);
});

test('AI loses player only after a grace period beyond detect*1.6', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, 10, { distFromHome: 0 });

  // Between detect and detect*1.6: hysteresis, keeps chasing indefinitely.
  assert.deepEqual(run(ai, 5, wolf.detect * 1.5, { distFromHome: 5 }), []);
  assert.equal(ai.state, 'chase');

  // Beyond: grace period first, not instant.
  const far = wolf.detect * 1.6 + 1;
  assert.deepEqual(run(ai, 2.4, far, { distFromHome: 5 }), []);
  assert.equal(ai.state, 'chase');
  // Coming back inside resets the grace timer.
  ai.update(0.1, 10, { distFromHome: 5 });
  assert.deepEqual(run(ai, 2.4, far, { distFromHome: 5 }), []);
  assert.equal(ai.state, 'chase');
  assert.deepEqual(run(ai, 0.3, far, { distFromHome: 5 }), ['lost']);
  assert.equal(ai.state, 'return');
});

test('AI return completes on fallback timer when distFromHome never reported', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, 10);
  run(ai, 3, wolf.detect * 3); // lose the player
  assert.equal(ai.state, 'return');
  const events = run(ai, 4.1, wolf.detect * 3);
  assert.ok(events.includes('returned'));
  assert.equal(ai.state, 'idle');
  assert.equal(ai.hp, wolf.hp);
});

test('AI gives up when the player dies', () => {
  const ai = createEnemyAI('shade', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, 5, { distFromHome: 0 });
  assert.equal(ai.state, 'chase');
  assert.deepEqual(
    ai.update(0.1, 5, { distFromHome: 0, playerAlive: false }), ['lost']);
  assert.equal(ai.state, 'return');
});

test('takeDamage aggros idle enemies, defeats at 0 hp, reset revives', () => {
  const goblin = ENEMY_TYPES.goblin;
  const ai = createEnemyAI('goblin', { x: 0, z: 0 }, { rng: () => 0 });
  assert.deepEqual(ai.takeDamage(10), { hp: goblin.hp - 10, defeated: false });
  assert.equal(ai.state, 'chase', 'damaged from afar still aggros');
  assert.deepEqual(ai.update(0.1, 8, { distFromHome: 0 }), ['detected'],
    'queued detected event flushes on next update');

  assert.deepEqual(ai.takeDamage(0), { hp: goblin.hp - 10, defeated: false });
  assert.deepEqual(ai.takeDamage(-5), { hp: goblin.hp - 10, defeated: false },
    'negative damage does not heal');
  assert.deepEqual(ai.takeDamage(NaN), { hp: goblin.hp - 10, defeated: false });

  assert.deepEqual(ai.takeDamage(9999), { hp: 0, defeated: true });
  assert.equal(ai.state, 'defeated');
  assert.ok(ai.defeated);
  assert.deepEqual(ai.update(1, 1), [], 'defeated is inert');
  assert.deepEqual(ai.takeDamage(10), { hp: 0, defeated: true });

  ai.reset();
  assert.equal(ai.state, 'idle');
  assert.equal(ai.hp, goblin.hp);
  assert.ok(!ai.defeated);
});

test('takeDamage during return does not re-aggro; during windup does not cancel', () => {
  const wolf = ENEMY_TYPES.wolf;
  const ai = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai.update(0.1, 10, { distFromHome: 0 });
  ai.update(0.1, 5, { distFromHome: wolf.leash + 1 });
  assert.equal(ai.state, 'return');
  ai.takeDamage(5);
  assert.equal(ai.state, 'return');

  const ai2 = createEnemyAI('wolf', { x: 0, z: 0 }, { rng: () => 0 });
  ai2.update(0.1, wolf.range);
  ai2.update(0.05, wolf.range);
  assert.equal(ai2.state, 'windup');
  ai2.takeDamage(5);
  assert.equal(ai2.state, 'windup');
  assert.ok(run(ai2, wolf.windup + 0.1, wolf.range).includes('attack'));
});

test('createEnemyAI validates type, accepts custom def, copies home', () => {
  assert.throws(() => createEnemyAI('dragon', { x: 0, z: 0 }), RangeError);
  assert.throws(() => createEnemyAI(null, { x: 0, z: 0 }), RangeError);

  const home = { x: 1, z: 2 };
  const ai = createEnemyAI('guardian', home, { rng: () => 0.5 });
  home.x = 999;
  assert.deepEqual(ai.home, { x: 1, z: 2 }, 'home is copied');
  ai.home.x = 999;
  assert.deepEqual(ai.home, { x: 1, z: 2 }, 'exposed home is a copy');

  const custom = createEnemyAI(
    { ...ENEMY_TYPES.wolf, id: 'direwolf', hp: 10 }, undefined, { rng: () => 0 });
  assert.equal(custom.type, 'direwolf');
  assert.equal(custom.maxHp, 10);
  assert.deepEqual(custom.home, { x: 0, z: 0 });

  // rng may also be supplied per-update.
  const ai2 = createEnemyAI('wolf', { x: 0, z: 0 });
  ai2.update(0.1, 100, { rng: () => 0 });
  assert.equal(ai2.state, 'idle');
  // Zero/negative dt is a no-op.
  assert.deepEqual(ai2.update(0, 1), []);
  assert.equal(ai2.state, 'idle');
});

test('every enemy type can run the full detect-attack cycle', () => {
  for (const id of Object.keys(ENEMY_TYPES)) {
    const def = ENEMY_TYPES[id];
    const ai = createEnemyAI(id, { x: 0, z: 0 }, { rng: () => 0 });
    assert.deepEqual(ai.update(0.1, def.range, { distFromHome: 0 }), ['detected'], id);
    const events = run(ai, def.windup + 1, def.range, { distFromHome: 0 });
    assert.ok(events.includes('windup') && events.includes('attack'), id);
  }
});

// ---------------------------------------------------------------- boss

test('bossPhase boundaries: >66% phase 1, >33% phase 2, else 3', () => {
  assert.equal(bossPhase(650, 650), 1);
  assert.equal(bossPhase(67, 100), 1);
  assert.equal(bossPhase(66, 100), 2, 'exactly 66% is phase 2');
  assert.equal(bossPhase(34, 100), 2);
  assert.equal(bossPhase(33, 100), 3, 'exactly 33% is phase 3');
  assert.equal(bossPhase(1, 100), 3);
  assert.equal(bossPhase(0, 100), 3);
  assert.equal(bossPhase(200, 100), 1, 'overheal clamps');
  assert.equal(bossPhase(10, 0), 3, 'junk maxHp');
  assert.equal(bossPhase(NaN, 100), 3);
});

test('bossAttackForPhase gates volley to phase 2+ and summon to phase 3', () => {
  const seen = (phase) => {
    const s = new Set();
    for (let r = 0; r < 1; r += 0.001) s.add(bossAttackForPhase(phase, r));
    return s;
  };
  assert.deepEqual([...seen(1)].sort(), ['charge', 'slam']);
  assert.deepEqual([...seen(2)].sort(), ['charge', 'slam', 'volley']);
  assert.deepEqual([...seen(3)].sort(), ['charge', 'slam', 'summon', 'volley']);
});

test('bossAttackForPhase roll thresholds and clamping', () => {
  // Phase 1: slam <0.6, else charge.
  assert.equal(bossAttackForPhase(1, 0), 'slam');
  assert.equal(bossAttackForPhase(1, 0.59), 'slam');
  assert.equal(bossAttackForPhase(1, 0.6), 'charge');
  assert.equal(bossAttackForPhase(1, 0.999), 'charge');
  // Phase 2: slam <0.4, charge <0.7, else volley.
  assert.equal(bossAttackForPhase(2, 0.39), 'slam');
  assert.equal(bossAttackForPhase(2, 0.4), 'charge');
  assert.equal(bossAttackForPhase(2, 0.69), 'charge');
  assert.equal(bossAttackForPhase(2, 0.7), 'volley');
  // Phase 3: slam <0.3, charge <0.55, volley <0.8, else summon.
  assert.equal(bossAttackForPhase(3, 0.29), 'slam');
  assert.equal(bossAttackForPhase(3, 0.3), 'charge');
  assert.equal(bossAttackForPhase(3, 0.54), 'charge');
  assert.equal(bossAttackForPhase(3, 0.55), 'volley');
  assert.equal(bossAttackForPhase(3, 0.79), 'volley');
  assert.equal(bossAttackForPhase(3, 0.8), 'summon');
  assert.equal(bossAttackForPhase(3, 0.999), 'summon');
  // Clamping / junk.
  assert.equal(bossAttackForPhase(3, 1), 'summon');
  assert.equal(bossAttackForPhase(1, -1), 'slam');
  assert.equal(bossAttackForPhase(0, 0.9), 'charge', 'phase clamps to 1');
  assert.equal(bossAttackForPhase(99, 0.9), 'summon', 'phase clamps to 3');
  assert.equal(bossAttackForPhase(NaN, NaN), 'slam');
});

test('boss phase + attack integrate with boss hp', () => {
  const boss = ENEMY_TYPES.boss;
  const ai = createEnemyAI('boss', { x: 0, z: 0 }, { rng: () => 0 });
  assert.equal(bossPhase(ai.hp, ai.maxHp), 1);
  ai.takeDamage(boss.hp * 0.5);
  assert.equal(bossPhase(ai.hp, ai.maxHp), 2);
  ai.takeDamage(boss.hp * 0.4);
  assert.equal(bossPhase(ai.hp, ai.maxHp), 3);
  assert.equal(bossAttackForPhase(bossPhase(ai.hp, ai.maxHp), 0.9), 'summon');
});

// ---------------------------------------------------------------- shield

test('damageAfterShield: full without shield, 25% through it', () => {
  assert.equal(SHIELD_DAMAGE_MULTIPLIER, 0.25);
  assert.equal(damageAfterShield(20, false), 20);
  assert.equal(damageAfterShield(20, undefined), 20);
  assert.equal(damageAfterShield(20, true), 5);
  assert.equal(damageAfterShield(ENEMY_TYPES.boss.damage, true), 6);
  assert.equal(damageAfterShield(0, true), 0);
  assert.equal(damageAfterShield(-10, false), 0, 'never heals');
  assert.equal(damageAfterShield(NaN, true), 0);
  assert.ok(near(damageAfterShield(7, true), 1.75), 'not rounded');
});
