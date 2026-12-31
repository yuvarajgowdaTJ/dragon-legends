// Dragon Legends V9 Stage 5 — dungeon monster AI (pure, testable).
//
// Decision-only state machine in the spirit of combat/core.js
// createEnemyAI, extended for dungeons:
//   idle <-> patrol -> chase -> windup -> attack -> chase ...
//   defend (guard stance, damage reduced, no move/attack)
//   stagger (interrupted by heavy damage, brief vulnerability)
//   return (leashed / lost target -> walk home, heal) -> idle
//   defeated
//
// Targets: the player AND the dragon. Each update receives both with
// distance + line-of-sight flags computed by the caller (layout LOS), so
// a monster can never detect or strike through a wall: detection needs
// LOS (or point-blank hearing range), and the attack strike re-checks
// LOS + range at the moment it lands — stepping behind a pillar or out
// of reach during the windup dodges it.
//
// Target choice scores distance against per-type bias (wolves harry the
// dragon, goblins/skeletons hunt the rider, guardians take the nearest)
// with stickiness so targets don't flicker. Taking damage aggros the
// attacker. Ranged types keep a preferred distance and retreat if
// crowded. Elites/bosses defend more and stagger less (see core.js).

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, f = 0) => (Number.isFinite(v) ? v : f);
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export const AI_STATES = Object.freeze([
  'idle', 'patrol', 'chase', 'windup', 'attack', 'defend', 'stagger',
  'return', 'defeated',
]);

const LOSE_GRACE = 3; // seconds without LOS/range before giving up
const HEARING = 4.2; // point-blank detection even without LOS
const SWITCH_COOLDOWN = 1.6; // min seconds between target switches

/**
 * stats: a DUNGEON_MONSTERS entry (possibly elite/boss-wrapped).
 * home: {x,z} spawn. opts: { rng, patrolPoints: [{x,z}] }
 */
export function createDungeonAI(stats, home, opts = {}) {
  if (!stats || !Number.isFinite(stats.hp)) {
    throw new RangeError('createDungeonAI: stats with hp required');
  }
  let rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const roll = () => clamp(finite(rng(), 0), 0, 1);
  const homePos = { x: finite(home?.x), z: finite(home?.z) };
  const patrolPoints = Array.isArray(opts.patrolPoints) && opts.patrolPoints.length
    ? opts.patrolPoints.map((p) => ({ x: p.x, z: p.z }))
    : [homePos];

  let state = 'idle';
  let hp = stats.hp;
  let stateTimer = 1.5 + roll() * 2.5;
  let cooldownTimer = 0; // attack cooldown
  let defendCooldown = 2 + roll() * 3;
  let loseTimer = 0;
  let switchTimer = 0;
  let staggerMeter = 0;
  let patrolIndex = Math.floor(roll() * patrolPoints.length) % patrolPoints.length;
  let targetKind = null; // 'player' | 'dragon'
  let lastKnown = null; // {x,z} last seen target position
  let attackTarget = null; // snapshot kind for the strike
  const pending = [];

  const bias = (kind) => stats.targetBias?.[kind] ?? 1;
  const score = (t) => {
    if (!t || t.alive === false || !t.present) return Infinity;
    if (!t.los && t.dist > HEARING) return Infinity; // cannot sense it
    if (t.dist > stats.detect && t.dist > HEARING) return Infinity;
    return t.dist / bias(t.kind);
  };

  function pickTarget(targets, force = false) {
    let best = null, bestScore = Infinity;
    for (const t of targets) {
      const s = score(t);
      if (s < bestScore) { bestScore = s; best = t; }
    }
    if (!best) return null;
    if (!force && targetKind && best.kind !== targetKind) {
      const current = targets.find((t) => t.kind === targetKind);
      const curScore = current ? score(current) : Infinity;
      // Stickiness: only switch for a clearly better target, and not
      // more often than SWITCH_COOLDOWN.
      if (switchTimer > 0 || bestScore > curScore * 0.72) {
        return current && curScore < Infinity ? current : best;
      }
    }
    if (best.kind !== targetKind) {
      if (targetKind) pending.push('target-switch');
      targetKind = best.kind;
      switchTimer = SWITCH_COOLDOWN;
    }
    return best;
  }

  const api = {
    stats,
    get state() { return state; },
    get hp() { return hp; },
    get maxHp() { return stats.hp; },
    get defeated() { return state === 'defeated'; },
    get home() { return { ...homePos }; },
    get targetKind() { return targetKind; },
    get attackTarget() { return attackTarget; },
    get attackCooldownRemaining() { return Math.max(0, cooldownTimer); },
    get windupRemaining() { return state === 'windup' ? Math.max(0, stateTimer) : 0; },
    get defending() { return state === 'defend'; },
    get staggered() { return state === 'stagger'; },

    forceState(next) {
      if (AI_STATES.includes(next) && state !== 'defeated') {
        state = next;
        stateTimer = next === 'idle' ? 2 + roll() * 2 : 3 + roll() * 2;
        loseTimer = 0;
      }
      return state;
    },

    /**
     * ctx: { pos:{x,z}, targets:[{kind,x,z,dist,los,alive,present}],
     *        playerAlive }
     * Returns { events, move:{x,z,speedMul,mode}|null, faceYaw|null,
     *           targetKind }
     */
    update(dt, ctx = {}) {
      const events = pending.splice(0);
      const step = finite(dt);
      const pos = ctx.pos ?? homePos;
      const targets = Array.isArray(ctx.targets) ? ctx.targets : [];
      let move = null, faceYaw = null;
      if (state === 'defeated' || step <= 0) return { events, move, faceYaw, targetKind };

      cooldownTimer = Math.max(0, cooldownTimer - step);
      defendCooldown = Math.max(0, defendCooldown - step);
      switchTimer = Math.max(0, switchTimer - step);
      staggerMeter = Math.max(0, staggerMeter - step * 14);
      const distHome = dist2(pos, homePos);
      const leashed = distHome > (stats.leash ?? 34);

      const sensed = pickTarget(targets);
      if (sensed && sensed.los) lastKnown = { x: sensed.x, z: sensed.z };

      switch (state) {
        case 'idle':
        case 'patrol': {
          if (sensed) {
            state = 'chase'; loseTimer = 0; events.push('detected');
            break;
          }
          stateTimer -= step;
          if (state === 'patrol') {
            const p = patrolPoints[patrolIndex];
            if (dist2(pos, p) > 1.2) {
              move = { x: p.x, z: p.z, speedMul: 0.34, mode: 'patrol' };
              faceYaw = Math.atan2(p.x - pos.x, p.z - pos.z);
            }
          }
          if (stateTimer <= 0) {
            if (state === 'idle') {
              state = 'patrol';
              patrolIndex = (patrolIndex + 1) % patrolPoints.length;
              stateTimer = 3.5 + roll() * 3;
            } else { state = 'idle'; stateTimer = 2 + roll() * 2.5; }
          }
          break;
        }
        case 'chase': {
          if (leashed || (!sensed && loseTimer >= LOSE_GRACE)) {
            state = 'return'; events.push('lost'); targetKind = null;
            break;
          }
          if (!sensed) {
            loseTimer += step;
            // Investigate the last seen spot; never path through walls
            // (the caller pathfinds), never attack what it cannot see.
            if (lastKnown && dist2(pos, lastKnown) > 1.4) {
              move = { x: lastKnown.x, z: lastKnown.z, speedMul: 0.85, mode: 'investigate' };
              faceYaw = Math.atan2(lastKnown.x - pos.x, lastKnown.z - pos.z);
            }
            break;
          }
          loseTimer = 0;
          faceYaw = Math.atan2(sensed.x - pos.x, sensed.z - pos.z);
          const preferred = stats.preferredRange ?? 0;
          const inRange = sensed.los && sensed.dist <= stats.range;
          if (inRange && cooldownTimer <= 0 &&
              (!stats.ranged || sensed.dist >= preferred * 0.55)) {
            state = 'windup';
            stateTimer = Math.max(0.05, stats.windup ?? 0.5);
            attackTarget = sensed.kind;
            events.push('windup');
            break;
          }
          // Defend: tanky types raise a guard when the target is close
          // and their guard is ready (never while a strike is ready).
          if (defendCooldown <= 0 && sensed.dist < 5.5 && cooldownTimer > 0.4 &&
              roll() < (stats.defendChance ?? 0.15) * step * 2.2) {
            state = 'defend';
            stateTimer = 0.9 + roll() * 0.7;
            events.push('defend-start');
            break;
          }
          if (stats.ranged && sensed.dist < preferred * 0.55 && sensed.los) {
            // Too close for a ranged type: back away, keep facing target.
            const away = Math.atan2(pos.x - sensed.x, pos.z - sensed.z);
            move = {
              x: pos.x + Math.sin(away) * 6, z: pos.z + Math.cos(away) * 6,
              speedMul: 0.8, mode: 'retreat',
            };
          } else if (!inRange || cooldownTimer > 0) {
            const goal = sensed.los ? sensed : (lastKnown ?? sensed);
            move = { x: goal.x, z: goal.z, speedMul: 1, mode: 'chase' };
          }
          break;
        }
        case 'windup': {
          const t = targets.find((o) => o.kind === attackTarget);
          if (t) faceYaw = Math.atan2(t.x - pos.x, t.z - pos.z);
          stateTimer -= step;
          if (stateTimer <= 0) {
            cooldownTimer = Math.max(0.2, stats.attackCooldown ?? 1.5);
            state = 'attack';
            stateTimer = 0.28;
            // Strike only lands with LOS + range at this instant.
            if (t && t.present && t.alive !== false && t.los &&
                t.dist <= stats.range + 0.6) {
              events.push('attack');
            } else {
              events.push('attack-missed');
            }
          }
          break;
        }
        case 'attack': {
          stateTimer -= step;
          if (stateTimer <= 0) state = sensed ? 'chase' : 'return';
          if (state === 'return') { events.push('lost'); targetKind = null; }
          break;
        }
        case 'defend': {
          if (sensed) faceYaw = Math.atan2(sensed.x - pos.x, sensed.z - pos.z);
          stateTimer -= step;
          if (stateTimer <= 0) {
            defendCooldown = 2.4 + roll() * 2.6;
            state = sensed ? 'chase' : 'idle';
            events.push('defend-end');
          }
          break;
        }
        case 'stagger': {
          stateTimer -= step;
          if (stateTimer <= 0) {
            state = sensed ? 'chase' : 'idle';
            events.push('stagger-end');
          }
          break;
        }
        case 'return': {
          if (distHome <= Math.max(1, stats.radius ?? 0.6)) {
            state = 'idle';
            stateTimer = 2 + roll() * 2;
            hp = stats.hp; // heal only once safely home
            cooldownTimer = 0; loseTimer = 0; lastKnown = null;
            events.push('returned');
          } else {
            move = { x: homePos.x, z: homePos.z, speedMul: 0.85, mode: 'return' };
            faceYaw = Math.atan2(homePos.x - pos.x, homePos.z - pos.z);
          }
          break;
        }
        default: break;
      }
      return { events, move, faceYaw, targetKind };
    },

    /**
     * Apply damage. opts: { heavy, source:'player'|'dragon' }.
     * Defending cuts damage to 30%. Enough accumulated damage staggers
     * (interrupting a windup). Returns { hp, defeated, actual, blocked,
     * staggered }.
     */
    takeDamage(amount, opts = {}) {
      if (state === 'defeated') return { hp: 0, defeated: true, actual: 0, blocked: false, staggered: false };
      let dmg = Math.max(0, finite(amount));
      const blocked = state === 'defend' && dmg > 0;
      if (blocked) dmg *= 0.3;
      let staggered = false;
      if (dmg > 0) {
        hp = Math.max(0, hp - dmg);
        if (opts.source === 'player' || opts.source === 'dragon') {
          if (targetKind !== opts.source) { targetKind = opts.source; switchTimer = SWITCH_COOLDOWN; }
        }
        if (hp <= 0) {
          state = 'defeated';
          pending.length = 0;
          return { hp, defeated: true, actual: dmg, blocked, staggered: false };
        }
        staggerMeter += dmg * (opts.heavy ? 1.7 : 1);
        const threshold = stats.staggerThreshold ?? 30;
        if (staggerMeter >= threshold && state !== 'stagger') {
          staggerMeter = 0;
          state = 'stagger';
          stateTimer = stats.boss ? 0.55 : 0.95;
          cooldownTimer = Math.max(cooldownTimer, 0.7);
          staggered = true;
          pending.push('stagger-start');
        } else if (state === 'idle' || state === 'patrol' || state === 'return') {
          state = 'chase';
          loseTimer = 0;
          pending.push('detected');
        }
      }
      return { hp, defeated: false, actual: dmg, blocked, staggered };
    },

    reset() {
      state = 'idle';
      hp = stats.hp;
      stateTimer = 1.5 + roll() * 2.5;
      cooldownTimer = 0; defendCooldown = 2 + roll() * 3;
      loseTimer = 0; switchTimer = 0; staggerMeter = 0;
      targetKind = null; lastKnown = null; attackTarget = null;
      pending.length = 0;
      return api;
    },
  };
  return api;
}
