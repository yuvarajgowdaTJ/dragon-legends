// Dragon Legends V9 Stages 6+7 — dragon-assisted combat + elemental
// status rules (pure, testable; no THREE/DOM).
//
// Stage 6: the unmounted companion is a real combat partner. It follows,
// detects visible threats, prioritises whatever is threatening the rider,
// attacks on cooldowns (bite / elemental breath / wing burst — never a
// continuous damage hose), returns when its target dies or the rider calls
// it, and obeys Follow / Attack / Stay / Return commands. The caller owns
// movement collision/pathfinding; this module decides where to go and when
// an attack may fire, so dungeon line-of-sight rules stay in one place.
//
// Stage 7: one elemental vocabulary shared by every dragon:
//   Fire burn + AoE splash · Ice freeze/slow · Lightning chain + stun ·
//   Nature root + heal · Shadow weaken + teleport · Wind knockback +
//   disruption (interrupts windups). Zephyra is the Wind dragon.

import { CELL, worldToCell } from '../dungeon/core.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, f = 0) => (Number.isFinite(v) ? v : f);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ------------------------------------------------------------ elementals
export const ELEMENT_PROFILES = Object.freeze({
  fire:      { element: 'Fire',      effect: 'burn',       color: '#ff8a3d', icon: '🔥', aoe: true,  status: 'burn' },
  ice:       { element: 'Ice',       effect: 'freeze',     color: '#8fe8ff', icon: '❄️', aoe: true,  status: 'freeze' },
  lightning: { element: 'Lightning', effect: 'chain',      color: '#ffe14d', icon: '⚡', chain: 4,   status: 'stun' },
  nature:    { element: 'Nature',    effect: 'root',       color: '#7dd87d', icon: '🌿', heal: true, status: 'root' },
  shadow:    { element: 'Shadow',    effect: 'weaken',     color: '#b45cff', icon: '🌑', teleport: true, status: 'weaken' },
  wind:      { element: 'Wind',      effect: 'wind',       color: '#a8e8ff', icon: '💨', knockback: 5, status: 'disrupt' },
});
const EFFECT_TO_ELEMENT = {
  burn: 'fire', freeze: 'ice', slow: 'ice', chain: 'lightning',
  stun: 'lightning', dash: 'lightning', root: 'nature', heal: 'nature',
  void: 'shadow', weaken: 'shadow', shadowstep: 'shadow',
  wind: 'wind', fear: 'wind', shield: 'wind', none: 'wind',
};
/** Profile for an element name ('Fire'), an effect ('burn') or a dragon. */
export function elementalProfile(key) {
  const k = String(key?.element ?? key?.effect ?? key ?? 'wind').toLowerCase();
  if (ELEMENT_PROFILES[k]) return ELEMENT_PROFILES[k];
  if (k === 'sky') return ELEMENT_PROFILES.wind; // Zephyra, the Wind dragon
  return ELEMENT_PROFILES[EFFECT_TO_ELEMENT[k] ?? 'wind'];
}

export const STATUS_DEFAULTS = Object.freeze({
  burn: 3.5, freeze: 3, stun: 1.6, root: 2.5, fear: 2.5,
  weaken: 5, disrupt: 1.2, slow: 3,
});
/**
 * Apply an elemental effect to a status bag {name:{t,total,dps,color}}.
 * Bosses resist hard control (stun/root/fear/disrupt durations halved,
 * fear refused) but always take burn/weaken/slow. Returns the status
 * name applied, or null.
 */
export function applyElementalStatus(status, effect, opts = {}) {
  if (!status || typeof status !== 'object') return null;
  const profile = elementalProfile(effect);
  let name = STATUS_DEFAULTS[effect] !== undefined ? effect : profile.status;
  if (effect === 'void' || effect === 'shadowstep') name = 'weaken';
  if (effect === 'chain' || effect === 'dash') name = 'stun';
  if (effect === 'heal' || effect === 'shield' || effect === 'none') return null;
  if (name === 'fear' && opts.boss) return null;
  let duration = Math.max(0.1, finite(opts.duration, STATUS_DEFAULTS[name] ?? 2));
  if (opts.boss && ['stun', 'root', 'disrupt', 'freeze'].includes(name))
    duration *= 0.5;
  const prev = status[name];
  status[name] = {
    t: Math.max(prev?.t ?? 0, duration),
    total: Math.max(prev?.total ?? 0, duration),
    dps: name === 'burn'
      ? Math.max(prev?.dps ?? 0, Math.max(1.5, finite(opts.damage) * 0.28))
      : 0,
    color: opts.color || profile.color,
  };
  return name;
}

/** Advance statuses; returns { burnDamage, expired:[names] }. */
export function tickElementalStatuses(status, dt) {
  const out = { burnDamage: 0, expired: [] };
  if (!status || !(dt > 0)) return out;
  for (const [name, s] of Object.entries(status)) {
    if (!s || s.t <= 0) continue;
    if (name === 'burn' && s.dps > 0) out.burnDamage += s.dps * dt;
    s.t -= dt;
    if (s.t <= 0) { delete status[name]; out.expired.push(name); }
  }
  return out;
}

/**
 * Combat modifiers from a status bag. Freeze is a deep slow (near-stop
 * while fresh), root/stun stop movement and attacks, weaken cuts damage
 * dealt and raises damage taken, disrupt interrupts a windup.
 */
export function statusModifiers(status = {}) {
  const has = (n) => (status[n]?.t ?? 0) > 0;
  let speedMul = 1;
  if (has('freeze')) {
    const fresh = status.freeze.t > (status.freeze.total ?? 3) - 0.8;
    speedMul = Math.min(speedMul, fresh ? 0.08 : 0.35);
  }
  if (has('slow')) speedMul = Math.min(speedMul, 0.55);
  if (has('root') || has('stun')) speedMul = 0;
  return {
    speedMul,
    damageDealtMul: has('weaken') ? 0.68 : 1,
    damageTakenMul: has('weaken') ? 1.18 : 1,
    attackSuppressed: has('stun') || has('root') || has('disrupt'),
    disrupted: has('disrupt'),
    rooted: has('root'), stunned: has('stun'), weakened: has('weaken'),
    burning: has('burn'), frozen: has('freeze'),
  };
}

// ------------------------------------------------------------- commands
export const DRAGON_COMMANDS = Object.freeze({
  follow: { id: 'follow', label: 'Follow', icon: '🐉', key: 'F / 5',
    hint: 'Stay with me and guard me' },
  attack: { id: 'attack', label: 'Attack', icon: '⚔️', key: 'X / 6',
    hint: 'Hunt the nearest visible enemy' },
  stay:   { id: 'stay',   label: 'Stay',   icon: '🛑', key: 'Z / 7',
    hint: 'Hold this spot; strike what comes close' },
  return: { id: 'return', label: 'Return', icon: '↩️', key: 'V / 8',
    hint: 'Break off and come back to me' },
});
export const ASSIST_TUNING = Object.freeze({
  detectRange: 30,        // auto-engage radius around rider/dragon
  guardRange: 17,         // follow mode only engages threats this close
  leashFromPlayer: 46,    // never chase farther than this from the rider
  biteRange: 5.2, biteCooldown: 2.3, biteDamage: 17,
  breathRange: 17, breathCooldown: 7.5, breathDamage: 24, breathRadius: 5.5,
  wingRange: 7.5, wingCooldown: 9.5, wingDamage: 13, wingRadius: 7,
  followGap: 6.5, returnGap: 5,
});

/**
 * Companion combat brain.
 * update(dt, ctx) ctx: { dragon:{x,z}, player:{x,z}, playerAlive,
 *   enemies:[{id,x,z,alive,visible,boss,threatening,distToPlayer,
 *             distToDragon}], element }
 * `visible` must already include line-of-sight + same-area checks, so the
 * dragon can never detect or strike through a wall.
 * Returns { command, mode, targetId, move:{x,z,speed,mode}|null,
 *           faceYaw, action:{kind,targetId,damage,radius,element}|null,
 *           events:[], cooldowns:{bite,breath,wing} }
 */
export function createDragonAssist(opts = {}) {
  const T = { ...ASSIST_TUNING, ...opts };
  let command = 'follow';
  let targetId = null;
  let stayPos = null;
  const cds = { bite: 0, breath: 0, wing: 0 };
  let retargetT = 0;

  const api = {
    get command() { return command; },
    get targetId() { return targetId; },
    get cooldowns() { return { ...cds }; },
    setCommand(next, ctx = {}) {
      if (!DRAGON_COMMANDS[next]) return command;
      command = next;
      if (next === 'stay' && ctx.dragon) stayPos = { x: ctx.dragon.x, z: ctx.dragon.z };
      if (next === 'follow' || next === 'return') targetId = null;
      if (next === 'attack' && ctx.targetId !== undefined) targetId = ctx.targetId;
      retargetT = 0;
      return command;
    },
    reset() { command = 'follow'; targetId = null; stayPos = null;
      cds.bite = cds.breath = cds.wing = 0; },

    update(dt, ctx = {}) {
      const step = Math.max(0, finite(dt));
      const events = [];
      for (const k of Object.keys(cds)) cds[k] = Math.max(0, cds[k] - step);
      retargetT -= step;
      const dragon = ctx.dragon ?? { x: 0, z: 0 };
      const player = ctx.player ?? dragon;
      const enemies = (Array.isArray(ctx.enemies) ? ctx.enemies : [])
        .filter((e) => e && e.alive !== false && e.visible !== false);
      const byId = new Map(enemies.map((e) => [e.id, e]));
      const dP = (e) => finite(e.distToPlayer, dist(e, player));
      const dD = (e) => finite(e.distToDragon, dist(e, dragon));

      // ---- target selection: protect the rider first ------------------
      const score = (e) => {
        let s = dP(e) * 0.62 + dD(e) * 0.38;
        if (e.threatening) s -= 14;          // winding up on the rider
        if (e.targetKind === 'player') s -= 6;
        if (e.boss) s -= 4;
        if (e.id === targetId) s -= 5;       // stickiness
        return s;
      };
      const candidates = enemies.filter((e) => {
        if (dP(e) > T.leashFromPlayer && command !== 'attack') return false;
        if (command === 'attack') return dD(e) <= T.detectRange + 14;
        if (command === 'stay')
          return stayPos && dist(e, stayPos) <= 13;
        if (command === 'return') return false;
        // follow: guard duty — only real threats near rider or dragon
        return e.threatening || dP(e) <= T.guardRange || dD(e) <= 10;
      });
      let target = targetId !== null ? byId.get(targetId) ?? null : null;
      if (target && !candidates.includes(target)) target = null;
      if (retargetT <= 0 || !target) {
        retargetT = 0.45;
        const best = candidates.sort((a, b) => score(a) - score(b))[0] ?? null;
        if (best && best.id !== targetId) {
          targetId = best.id;
          events.push('target-acquired');
        }
        target = best ?? target;
        if (!best && command !== 'attack') targetId = null;
        if (!best && command === 'attack') targetId = null;
      }
      if (target && target.alive === false) { target = null; targetId = null; }

      // ---- movement + attacks -----------------------------------------
      let move = null, faceYaw = null, action = null, mode = command;
      const element = elementalProfile(ctx.element).element;
      const nearPlayer = dist(dragon, player);

      if (command === 'return') {
        if (nearPlayer <= T.returnGap) {
          command = 'follow'; mode = 'follow';
          events.push('returned');
        } else {
          move = { x: player.x, z: player.z, speed: 13.5, mode: 'return' };
          faceYaw = Math.atan2(player.x - dragon.x, player.z - dragon.z);
          mode = 'returning';
        }
      }
      if (!move && target) {
        mode = 'engage';
        const td = dD(target);
        faceYaw = Math.atan2(target.x - dragon.x, target.z - dragon.z);
        const cluster = enemies.filter((e) => dist(e, target) <= T.wingRadius).length;
        // Wing burst into a crowd, breath at range, bite up close — each
        // on its own cooldown, so damage arrives in beats, not a hose.
        if (cluster >= 3 && td <= T.wingRange && cds.wing <= 0) {
          cds.wing = T.wingCooldown;
          action = { kind: 'wing', targetId: target.id, damage: T.wingDamage,
            radius: T.wingRadius, element, knockback: 4.5 };
        } else if (td > T.biteRange && td <= T.breathRange && cds.breath <= 0) {
          cds.breath = T.breathCooldown;
          action = { kind: 'breath', targetId: target.id, damage: T.breathDamage,
            radius: T.breathRadius, element, knockback: element === 'Wind' ? 5 : 0 };
        } else if (td <= T.biteRange && cds.bite <= 0) {
          cds.bite = T.biteCooldown;
          action = { kind: 'bite', targetId: target.id, damage: T.biteDamage,
            radius: 0, element };
        }
        if (action) events.push('attack-' + action.kind);
        if (td > T.biteRange * 0.82) {
          // Approach to bite range, stopping short of the enemy body.
          const ux = (target.x - dragon.x) / (td || 1);
          const uz = (target.z - dragon.z) / (td || 1);
          move = { x: target.x - ux * 3.6, z: target.z - uz * 3.6,
            speed: td > 18 ? 14.5 : 10.5, mode: 'engage' };
        } else if (command === 'stay' && stayPos && dist(dragon, stayPos) > 6) {
          move = { x: stayPos.x, z: stayPos.z, speed: 9, mode: 'stay' };
        }
      }
      if (!move && !target) {
        if (command === 'stay' && stayPos) {
          mode = 'stay';
          if (dist(dragon, stayPos) > 1.6) {
            move = { x: stayPos.x, z: stayPos.z, speed: 9, mode: 'stay' };
            faceYaw = Math.atan2(stayPos.x - dragon.x, stayPos.z - dragon.z);
          } else faceYaw = Math.atan2(player.x - dragon.x, player.z - dragon.z);
        } else if (command === 'follow' || command === 'attack') {
          mode = command === 'attack' ? 'seek' : 'follow';
          if (nearPlayer > T.followGap) {
            move = { x: player.x, z: player.z,
              speed: nearPlayer > 22 ? 15 : 11, mode: 'follow' };
            faceYaw = Math.atan2(player.x - dragon.x, player.z - dragon.z);
          }
        }
      }
      return { command, mode, targetId: target?.id ?? null, move, faceYaw,
        action, events, cooldowns: { ...cds } };
    },
  };
  return api;
}

// ------------------------------------------------------- mounted geometry
/**
 * Can a ridden dragon fly in this space? Flight needs wing room and
 * headroom; a narrow corridor (or a low ceiling) means grounded
 * mounted movement instead — never flight through walls/ceilings.
 */
export function mountedSpace({ width = Infinity, depth = Infinity,
  ceiling = Infinity } = {}) {
  const span = Math.min(width, depth);
  const canFly = span >= 13 && ceiling >= 9.5;
  return {
    canFly,
    mode: canFly ? 'flying' : 'ground',
    reason: canFly ? 'open sky / vaulted chamber'
      : ceiling < 9.5 ? 'ceiling too low to fly'
      : 'too narrow to spread wings — ride on the ground',
    span, ceiling,
  };
}

/** Local open span of a dungeon layout at a world point (contiguous floor). */
export function dungeonSpaceAt(layout, pos) {
  const { col, row } = worldToCell(layout.def, pos.x, pos.z);
  const floor = (c, r) => layout.grid[r]?.[c] === 1;
  if (!floor(col, row)) return { width: 0, depth: 0, ceiling: layout.ceilingY - layout.floorY, room: 'wall' };
  let c1 = col, c2 = col, r1 = row, r2 = row;
  while (floor(c1 - 1, row)) c1--;
  while (floor(c2 + 1, row)) c2++;
  while (floor(col, r1 - 1)) r1--;
  while (floor(col, r2 + 1)) r2++;
  return {
    width: (c2 - c1 + 1) * CELL,
    depth: (r2 - r1 + 1) * CELL,
    ceiling: layout.ceilingY - layout.floorY,
    room: layout.roomOf(col, row),
  };
}

/**
 * Obstacle-avoiding steering goal: if a collider blocks the straight line
 * to `goal`, aim at a tangent point around it instead. Colliders use the
 * shared registry shape (circle {x,z,r,top} / segment {seg,x1..z2,r,top}).
 */
export function steerAround(pos, goal, colliders = [], radius = 1.2, y = 0) {
  const dx = goal.x - pos.x, dz = goal.z - pos.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return { x: goal.x, z: goal.z, avoiding: false };
  const ux = dx / len, uz = dz / len;
  let worst = null, worstScore = 0;
  for (const c of colliders) {
    if (!c || c.enabled === false || c.own) continue;
    if (Number.isFinite(c.top) && y >= c.top - 0.35) continue;
    let cx, cz;
    if (c.seg) {
      const sx = c.x2 - c.x1, sz = c.z2 - c.z1, l2 = sx * sx + sz * sz || 1;
      const t = clamp(((pos.x - c.x1) * sx + (pos.z - c.z1) * sz) / l2, 0, 1);
      cx = c.x1 + sx * t; cz = c.z1 + sz * t;
    } else { cx = c.x; cz = c.z; }
    const rx = cx - pos.x, rz = cz - pos.z;
    const ahead = rx * ux + rz * uz;
    if (ahead < 0.5 || ahead > len) continue;
    const side = Math.abs(rx * uz - rz * ux);
    const clear = (c.r ?? 0.6) + radius + 0.7;
    if (side < clear && ahead < 9) {
      const s = (clear - side) * (9 - ahead);
      if (s > worstScore) { worstScore = s; worst = { cx, cz, clear, rx, rz }; }
    }
  }
  if (!worst) return { x: goal.x, z: goal.z, avoiding: false };
  // Tangent point on the side the dragon is already passing.
  const cross = worst.rx * uz - worst.rz * ux;
  const sgn = cross >= 0 ? -1 : 1;
  return {
    x: worst.cx + (-uz * sgn) * worst.clear + ux * 1.5,
    z: worst.cz + (ux * sgn) * worst.clear + uz * 1.5,
    avoiding: true,
  };
}
