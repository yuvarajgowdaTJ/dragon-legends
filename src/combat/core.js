// Dragon Legends — pure combat core.
//
// No THREE, no DOM, no imports: plain data + math + a decision-only enemy
// state machine, so it can be unit-tested with `node --test` and reused by
// whatever rendering/movement layer drives it.
//
// Conventions
// -----------
// * Distances/radii/heights are world units, times are seconds.
// * Yaw: forward = (sin yaw, cos yaw) in the (x, z) plane, so yaw 0 faces
//   +z and yaw +PI/2 faces +x (matches Math.atan2(dx, dz) heading code).
// * Positions may be { x, z } (a { x, y } pair or [x, z] array also works).
// * Tuning is deliberately forgiving: telegraphed windups, modest damage
//   against the player's 100 HP, generous leash/lose grace. Enemies should
//   feel like a challenge, not a punishment.

const freezeTable = (table) => {
  for (const entry of Object.values(table)) Object.freeze(entry);
  return Object.freeze(table);
};

const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Enemy stat blocks, keyed by type id.
 *   hp / speed (units/s) / damage (per landed hit)
 *   range: attack reach · detect: aggro radius · leash: max distance from
 *   home before giving up and returning · attackCooldown / windup: seconds
 *   xp / coins / crystals: kill rewards · respawn: seconds (0 = never,
 *   i.e. the boss stays defeated) · radius / height: body size for the
 *   renderer/collision layer.
 */
export const ENEMY_TYPES = freezeTable({
  wolf: {
    name: 'Shadow Wolf', hp: 45, speed: 4.2, damage: 8,
    range: 1.9, detect: 14, leash: 26, attackCooldown: 1.4, windup: 0.45,
    xp: 30, coins: 12, crystals: 0, respawn: 45, radius: 0.55, height: 1.1,
  },
  goblin: {
    name: 'Forest Goblin', hp: 35, speed: 3.6, damage: 6,
    range: 1.7, detect: 12, leash: 22, attackCooldown: 1.2, windup: 0.4,
    xp: 25, coins: 20, crystals: 0, respawn: 40, radius: 0.45, height: 1.2,
  },
  guardian: {
    name: 'Stone Guardian', hp: 140, speed: 2.4, damage: 16,
    range: 2.6, detect: 16, leash: 30, attackCooldown: 2.2, windup: 0.8,
    xp: 90, coins: 45, crystals: 1, respawn: 90, radius: 0.9, height: 2.6,
  },
  shade: {
    name: 'Flying Shadow Creature', hp: 70, speed: 4.8, damage: 12,
    range: 2.1, detect: 18, leash: 34, attackCooldown: 1.7, windup: 0.55,
    xp: 70, coins: 30, crystals: 1, respawn: 75, radius: 0.6, height: 1.9,
  },
  boss: {
    name: 'Ancient Shadow Guardian', hp: 650, speed: 3.0, damage: 24,
    range: 3.6, detect: 24, leash: 48, attackCooldown: 2.4, windup: 1.0,
    xp: 400, coins: 250, crystals: 5, respawn: 0, radius: 1.6, height: 4.5,
  },
});

/**
 * Player/dragon abilities. `cooldown` and `stamina` always apply;
 * `damage`/`radius`/`duration` are present only where they mean something:
 * breath/wing damage everything within `radius`, roar frightens within
 * `radius` for `duration`, shield protects for `duration`
 * (see damageAfterShield).
 */
export const ABILITIES = freezeTable({
  breath: { name: 'Dragon Breath', cooldown: 6, stamina: 30, damage: 28, radius: 6 },
  wing: { name: 'Wing Gust', cooldown: 8, stamina: 25, damage: 14, radius: 6 },
  roar: { name: 'Fearsome Roar', cooldown: 14, stamina: 20, radius: 10, duration: 2.5 },
  shield: { name: 'Aegis Shield', cooldown: 16, stamina: 20, duration: 4 },
});

/** Melee attacks. `arc` is the full cone angle in radians. */
export const ATTACKS = freezeTable({
  basic: { damage: 12, range: 2.6, arc: 1.9, cooldown: 0.45, windup: 0.12 },
  heavy: { damage: 26, range: 3.0, arc: 2.4, cooldown: 1.1, windup: 0.35 },
});

/** XP needed to go from `level` to `level + 1`. Level 1 -> 100 (HUD curve). */
export function xpForLevel(level) {
  const lv = Math.max(1, Math.floor(finite(level, 1)) || 1);
  return 100 + (lv - 1) * 50;
}

/**
 * Add rewards to a progress object, in place.
 *
 * progress: { level, xp, coins, crystals, rareRewards? } — missing/invalid
 *   numeric fields are repaired to sane defaults (level >= 1, rest >= 0).
 * rewards:  { xp?, coins?, crystals?, rareRewards? } — negative or
 *   non-finite amounts are clamped to 0 (rewards never take anything away).
 * Multi-level gains are handled: leftover XP carries into the next level.
 * If progress already tracks `rareRewards` (or the reward grants some),
 * each level gained also grants +1 rare reward; the field is not invented
 * for progress objects that don't use it.
 *
 * Returns { levelsGained }.
 */
export function applyRewards(progress, rewards = {}) {
  if (!progress || typeof progress !== 'object' || Array.isArray(progress)) {
    throw new TypeError('applyRewards: progress must be an object');
  }
  const r = rewards && typeof rewards === 'object' ? rewards : {};
  const gain = (v) => Math.max(0, finite(v, 0));

  progress.level = Math.max(1, Math.floor(finite(progress.level, 1)) || 1);
  progress.xp = Math.max(0, finite(progress.xp, 0)) + gain(r.xp);
  progress.coins = Math.max(0, finite(progress.coins, 0)) + gain(r.coins);
  progress.crystals = Math.max(0, finite(progress.crystals, 0)) + gain(r.crystals);

  let levelsGained = 0;
  while (progress.xp >= xpForLevel(progress.level)) {
    progress.xp -= xpForLevel(progress.level);
    progress.level += 1;
    levelsGained += 1;
  }

  if ('rareRewards' in progress || gain(r.rareRewards) > 0) {
    progress.rareRewards =
      Math.max(0, finite(progress.rareRewards, 0)) + gain(r.rareRewards) + levelsGained;
  }
  return { levelsGained };
}

function pos2(p) {
  if (Array.isArray(p)) return { x: finite(p[0], NaN), z: finite(p[1], NaN) };
  if (p && typeof p === 'object') {
    return { x: finite(p.x, NaN), z: finite(p.z ?? p.y, NaN) };
  }
  return { x: NaN, z: NaN };
}

/**
 * Is `targetPos` within `range` of `attackerPos` and inside the cone of
 * full angle `arc` (radians) centred on the attacker's facing?
 * Facing forward = (sin yaw, cos yaw). Range and arc edges are inclusive;
 * a target at the attacker's exact position counts as hit; arc >= 2*PI
 * hits in every direction. Invalid input returns false.
 */
export function inArc(attackerPos, yaw, targetPos, range, arc) {
  const a = pos2(attackerPos);
  const t = pos2(targetPos);
  if (![a.x, a.z, t.x, t.z, yaw, range, arc].every(Number.isFinite)) return false;
  if (range < 0 || arc < 0) return false;

  const dx = t.x - a.x;
  const dz = t.z - a.z;
  const dist = Math.hypot(dx, dz);
  if (dist > range + 1e-9) return false;
  if (dist <= 1e-9) return true; // point blank
  if (arc >= Math.PI * 2) return true;

  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const dot = (fx * dx + fz * dz) / dist;
  const cross = (fx * dz - fz * dx) / dist;
  const angle = Math.atan2(Math.abs(cross), dot); // 0..PI from facing
  return angle <= arc / 2 + 1e-9;
}

/**
 * Named cooldown tracker driven by an explicit clock (seconds, any epoch —
 * e.g. performance.now()/1000 or accumulated game time). Pure and testable:
 * time only moves when the caller says so.
 *
 *   ready(name, t)           -> boolean (unknown names are ready)
 *   trigger(name, t, cd)     -> starts/restarts; returns the ready-at time
 *   remaining(name, t)       -> seconds left, >= 0
 *   fraction(name, t, cd?)   -> fraction of cooldown REMAINING, 1 at trigger
 *                               easing to 0 when ready (for UI sweep fills
 *                               use 1 - fraction). `cd` defaults to the
 *                               duration given to trigger().
 */
export function createCooldowns() {
  const entries = new Map(); // name -> { readyAt, duration }
  return {
    ready(name, t) {
      const e = entries.get(name);
      return !e || finite(t, 0) >= e.readyAt;
    },
    trigger(name, t, cd) {
      const start = finite(t, 0);
      const duration = Math.max(0, finite(cd, 0));
      const readyAt = start + duration;
      entries.set(name, { readyAt, duration });
      return readyAt;
    },
    remaining(name, t) {
      const e = entries.get(name);
      return e ? Math.max(0, e.readyAt - finite(t, 0)) : 0;
    },
    fraction(name, t, cd) {
      const e = entries.get(name);
      if (!e) return 0;
      const duration = cd === undefined ? e.duration : Math.max(0, finite(cd, 0));
      if (duration <= 0) return 0;
      return clamp(Math.max(0, e.readyAt - finite(t, 0)) / duration, 0, 1);
    },
  };
}

// Enemy AI tuning (seconds).
const LOSE_GRACE = 2.5; // player beyond detect*1.6 this long -> give up
const LOSE_FACTOR = 1.6; // hysteresis so aggro doesn't flicker at detect edge
const ATTACK_STATE_TIME = 0.25; // strike/recover beat after the attack event
const RETURN_FALLBACK_TIME = 4; // return completes on a timer if the caller
//                                 never reports distFromHome (see update opts)

/**
 * Decision-only enemy state machine. The caller owns position/movement:
 * each frame call update(dt, distToPlayer, opts) and move the enemy
 * according to `state` (patrol around home, chase the player, walk home
 * on 'return', stand still otherwise), at `def.speed`.
 *
 * type: an ENEMY_TYPES key ('wolf' | 'goblin' | 'guardian' | 'shade' |
 *   'boss'), or a custom stat object with the same fields.
 * home: { x, z } spawn point (copied; defaults to origin).
 * opts: { rng } — () => [0,1), defaults to Math.random. Inject a seeded
 *   rng for deterministic idle/patrol timing.
 *
 * update(dt, distToPlayer, opts?) -> events array (strings, usually empty):
 *   'detected'  idle/patrol -> chase (player within detect, or damaged)
 *   'windup'    chase -> windup (in range, cooldown ready): telegraph now
 *   'attack'    windup finished: the strike lands this frame IF the player
 *               is still within def.range — the caller checks, so stepping
 *               out during the windup dodges it
 *   'lost'      chase/attack -> return (leashed, player far for a while,
 *               or player dead)
 *   'returned'  return -> idle at home, fully healed
 * opts: { distFromHome, playerAlive = true, rng } — pass distFromHome so
 *   leash and arrival-home can be judged; without it leash is skipped and
 *   'return' completes after a fallback timer instead of on arrival.
 *
 * Flow: idle <-> patrol (timers) -> chase on detect -> windup in range ->
 * attack (brief strike state) -> chase during attackCooldown -> ... ->
 * return when leashed/lost -> idle + heal at home. Player is ignored
 * while returning, so leashing is a reliable escape. takeDamage() aggros
 * an idle/patrolling enemy; reset() restores full HP and idle (respawn).
 */
export function createEnemyAI(type, home, opts = {}) {
  const def = typeof type === 'string' ? ENEMY_TYPES[type] : type;
  if (!def || typeof def !== 'object' || !Number.isFinite(def.hp)) {
    throw new RangeError(`createEnemyAI: unknown enemy type ${JSON.stringify(type)}`);
  }
  const typeId = typeof type === 'string' ? type : (def.id ?? 'custom');
  const homePos = pos2(home ?? { x: 0, z: 0 });
  if (!Number.isFinite(homePos.x)) homePos.x = 0;
  if (!Number.isFinite(homePos.z)) homePos.z = 0;

  let rng = typeof opts?.rng === 'function' ? opts.rng : Math.random;
  const roll = () => clamp(finite(rng(), 0), 0, 1);
  const idleTime = () => 2.5 + roll() * 2; // 2.5..4.5s
  const patrolTime = () => 3 + roll() * 3; // 3..6s

  let state = 'idle';
  let hp = def.hp;
  let stateTimer = idleTime(); // idle/patrol/windup/attack countdown
  let cooldownTimer = 0; // attackCooldown countdown
  let loseTimer = 0; // time player has been beyond detect*LOSE_FACTOR
  let returnTimer = 0; // time spent returning (fallback arrival)
  const pending = []; // events queued between updates (damage aggro)

  const api = {
    type: typeId,
    def,
    get state() { return state; },
    get hp() { return hp; },
    get maxHp() { return def.hp; },
    get defeated() { return state === 'defeated'; },
    get home() { return { ...homePos }; },
    /** Seconds until it may wind up again (0 = ready). */
    get attackCooldownRemaining() { return Math.max(0, cooldownTimer); },
    /** Seconds left in the current windup (0 when not winding up). */
    get windupRemaining() { return state === 'windup' ? Math.max(0, stateTimer) : 0; },

    /** Scripted state override (roar flee, boss summon, player faint). */
    forceState(next) {
      if (['idle','patrol','chase','return'].includes(next) && state !== 'defeated') {
        state = next; stateTimer = next === 'idle' ? idleTime() : patrolTime();
        loseTimer = 0; returnTimer = 0;
      }
      return state;
    },

    update(dt, distToPlayer, updateOpts = {}) {
      const events = pending.splice(0);
      if (state === 'defeated') return events;
      const step = finite(dt, 0);
      if (step <= 0) return events;
      if (typeof updateOpts?.rng === 'function') rng = updateOpts.rng;

      const dist = finite(distToPlayer, Infinity);
      const distHome = Number.isFinite(updateOpts?.distFromHome)
        ? Math.max(0, updateOpts.distFromHome)
        : null;
      const playerAlive = updateOpts?.playerAlive !== false;
      const leashed = distHome !== null && distHome > def.leash;
      const farAway = !playerAlive || dist > def.detect * LOSE_FACTOR;

      cooldownTimer = Math.max(0, cooldownTimer - step);

      switch (state) {
        case 'idle':
        case 'patrol': {
          if (playerAlive && dist <= def.detect) {
            state = 'chase';
            loseTimer = 0;
            events.push('detected');
          } else {
            stateTimer -= step;
            if (stateTimer <= 0) {
              if (state === 'idle') { state = 'patrol'; stateTimer = patrolTime(); }
              else { state = 'idle'; stateTimer = idleTime(); }
            }
          }
          break;
        }
        case 'chase': {
          if (!playerAlive || leashed) {
            state = 'return'; returnTimer = 0; events.push('lost');
            break;
          }
          if (farAway) {
            loseTimer += step;
            if (loseTimer >= LOSE_GRACE) {
              state = 'return'; returnTimer = 0; loseTimer = 0;
              events.push('lost');
              break;
            }
          } else {
            loseTimer = 0;
          }
          if (playerAlive && dist <= def.range && cooldownTimer <= 0) {
            state = 'windup';
            stateTimer = Math.max(0, finite(def.windup, 0));
            events.push('windup');
          }
          break;
        }
        case 'windup': {
          if (!playerAlive) {
            state = 'return'; returnTimer = 0; events.push('lost');
            break;
          }
          // Never cancelled by distance: the strike still happens, and the
          // caller range-checks the hit, so dodging out is rewarded.
          stateTimer -= step;
          if (stateTimer <= 0) {
            state = 'attack';
            stateTimer = ATTACK_STATE_TIME;
            cooldownTimer = Math.max(0, finite(def.attackCooldown, 0));
            events.push('attack');
          }
          break;
        }
        case 'attack': {
          stateTimer -= step;
          if (stateTimer <= 0) {
            if (leashed || farAway) {
              state = 'return'; returnTimer = 0; events.push('lost');
            } else {
              state = 'chase'; loseTimer = 0;
            }
          }
          break;
        }
        case 'return': {
          returnTimer += step;
          const homeThreshold = Math.max(1, finite(def.radius, 0));
          const arrived = distHome !== null
            ? distHome <= homeThreshold
            : returnTimer >= RETURN_FALLBACK_TIME;
          if (arrived) {
            state = 'idle';
            stateTimer = idleTime();
            hp = def.hp; // heal only once safely home
            cooldownTimer = 0;
            loseTimer = 0;
            events.push('returned');
          }
          break;
        }
        default:
          break;
      }
      return events;
    },

    /**
     * Apply damage. Negative/non-finite amounts do nothing (no healing).
     * Damaging an idle/patrolling enemy aggros it ('detected' is queued
     * for the next update); a returning enemy keeps returning.
     * Returns { hp, defeated }.
     */
    takeDamage(n) {
      if (state === 'defeated') return { hp: 0, defeated: true };
      const amount = Math.max(0, finite(n, 0));
      if (amount > 0) {
        hp = Math.max(0, hp - amount);
        if (hp <= 0) {
          state = 'defeated';
          pending.length = 0;
        } else if (state === 'idle' || state === 'patrol') {
          state = 'chase';
          loseTimer = 0;
          pending.push('detected');
        }
      }
      return { hp, defeated: state === 'defeated' };
    },

    /** Restore full HP and idle at home (respawn / encounter reset). */
    reset() {
      state = 'idle';
      hp = def.hp;
      stateTimer = idleTime();
      cooldownTimer = 0;
      loseTimer = 0;
      returnTimer = 0;
      pending.length = 0;
      return api;
    },
  };
  return api;
}

/** Boss phase from remaining HP: >66% -> 1, >33% -> 2, otherwise 3. */
export function bossPhase(hp, maxHp) {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return 3;
  const ratio = clamp(hp / maxHp, 0, 1);
  if (ratio > 0.66) return 1;
  if (ratio > 0.33) return 2;
  return 3;
}

/**
 * Pick a boss attack for a phase from a roll in [0, 1). Later phases
 * unlock more moves; earlier moves never disappear:
 *   phase 1: slam 60% · charge 40%
 *   phase 2: slam 40% · charge 30% · volley 30%
 *   phase 3: slam 30% · charge 25% · volley 25% · summon 20%
 * Out-of-range rolls/phases are clamped.
 */
export function bossAttackForPhase(phase, roll) {
  const p = clamp(Math.floor(finite(phase, 1)) || 1, 1, 3);
  const r = clamp(finite(roll, 0), 0, 1 - Number.EPSILON);
  if (p === 1) return r < 0.6 ? 'slam' : 'charge';
  if (p === 2) return r < 0.4 ? 'slam' : r < 0.7 ? 'charge' : 'volley';
  return r < 0.3 ? 'slam' : r < 0.55 ? 'charge' : r < 0.8 ? 'volley' : 'summon';
}

/** Fraction of damage that gets through an active shield (75% blocked). */
export const SHIELD_DAMAGE_MULTIPLIER = 0.25;

/**
 * Damage actually taken: full amount with no shield, 25% through an
 * active one. Negative/non-finite amounts become 0. Not rounded — the
 * caller decides how HP/display rounding works.
 */
export function damageAfterShield(amount, shieldActive) {
  const dmg = Math.max(0, finite(amount, 0));
  return shieldActive ? dmg * SHIELD_DAMAGE_MULTIPLIER : dmg;
}
