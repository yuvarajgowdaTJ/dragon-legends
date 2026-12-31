// Pure flight physics / state machine for the dragon.
// No three.js, no DOM — plain numbers in, plain numbers out, so this
// module can be unit-tested under node and driven by any renderer.
//
// Conventions:
//   yaw      — heading in radians; positive turn = turning left.
//   pitch    — positive = nose up.
//   roll     — positive = banked right.
//   vy       — vertical velocity, units/sec, positive = climbing.
//   speed    — forward airspeed, units/sec.
//   accel    — current forward acceleration, units/sec^2. It is
//              jerk-limited, so speed (and therefore momentum) changes
//              smoothly instead of snapping to a target.
//   turn     — smoothed turn input in [-1, 1]; positive = left. Yaw and
//              banking both follow this, so turns ease in and out.
//   wingOpen — 0 = folded, 1 = fully spread.
//   flapAmp  — wingbeat amplitude; ~0.1-0.2 for a glide, ~1 powered,
//              > 1 for the powerful takeoff stroke.
//
// The caller owns position integration: each frame it should advance the
// dragon by speed along its heading and by vy vertically, then feed the
// resulting height above ground back in as env.clearance. Optional env:
//   landable    — default true; false (water, lava, a steep roof, ...)
//                 blocks touchdown and gently pushes the dragon back up.
//   groundPitch — pitch of the surface being landed on / standing on.
//   groundRoll  — roll of that surface. Landing and mounted align to it.
//   ceiling     — overrides FLIGHT.ceiling for this step.
//
// Events (state.events, reset every step): 'takeoff', 'landed',
// 'exhausted', 'stall', 'lowStamina' (once per downward crossing of
// FLIGHT.lowStamina), 'blockedLanding' (once per approach to a
// non-landable surface).

export const FLIGHT = {
  maxStamina: 100,
  cruiseSpeed: 22,
  boostSpeed: 34,
  glideSpeed: 11,
  minSpeed: 6,
  diveSpeed: 40, // a controlled dive trades height for speed, up to here
  turnRate: 0.95,
  ascendRate: 9,
  descendRate: 9,
  ceiling: 95,
  // V5.1 stamina rebalance: flight should feel generous. Roughly 22 s of
  // powered flight, ~12 s of boost, minutes of gliding, fast recovery.
  drainPowered: 4.5,
  drainBoost: 8.5,
  drainGlide: 0.6,
  drainAscend: 2.2, // extra, on top of powered/boost, while actually climbing
  regenGround: 18,
  takeoffTime: 0.9,
  lowStamina: 25, // at/below this, state.lowStamina and a warning event
  jerk: 24, // max rate of change of accel, units/sec^3
  maxAccel: 8.5,
  maxDecel: 9,
  hoverSpeed: 8, // ascend at/below this (or with back) hovers in place
  flareHeight: 4, // below this clearance a landing flare begins
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finiteOr = (v, fallback) => (Number.isFinite(v) ? v : fallback);

// Move `v` toward `target` by at most `maxDelta`.
function moveToward(v, target, maxDelta) {
  if (v < target) return Math.min(target, v + maxDelta);
  if (v > target) return Math.max(target, v - maxDelta);
  return v;
}

// Frame-rate independent exponential easing toward a target.
function damp(v, target, rate, dt) {
  return v + (target - v) * (1 - Math.exp(-rate * dt));
}

// Crossing trackers kept in WeakMaps so the public state object stays
// exactly the documented shape: 'stall' fires only on entering a stall,
// 'blockedLanding' only once per approach.
const wasStalling = new WeakMap();
const blockedApproach = new WeakMap();

export function createFlight() {
  return {
    mode: 'mounted', // 'mounted' | 'takeoff' | 'flying' | 'landing'
    speed: 0,
    vy: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    accel: 0,
    turn: 0,
    stamina: FLIGHT.maxStamina,
    lowStamina: false,
    exhausted: false,
    gliding: false,
    flapRate: 0, // wingbeat cycles per second
    flapPhase: 0, // accumulated wingbeat cycles
    wingOpen: 0.05, // folded while mounted
    flapAmp: 0,
    airborne: false,
    takeoffT: 0,
    landImpact: 0, // 0 = feather-soft, 1 = hard slam
    events: [],
  };
}

// The rider may get off when grounded, or when skimming low and slow
// enough that stepping off is safe.
export function canDismount(state, clearance) {
  return state.mode === 'mounted' || (clearance < 1.2 && state.speed < 8);
}

export function stepFlight(state, input = {}, dt = 0, env = {}) {
  normalizeState(state);
  const e = {
    clearance: finiteOr(env.clearance, 0),
    ceiling: finiteOr(env.ceiling, FLIGHT.ceiling),
    landable: env.landable !== false,
    groundPitch: clamp(finiteOr(env.groundPitch, 0), -0.65, 0.65),
    groundRoll: clamp(finiteOr(env.groundRoll, 0), -0.8, 0.8),
  };
  dt = Math.max(0, dt || 0);
  state.events = [];
  // Sync the low-stamina flag with the stamina we start the step with,
  // silently: the 'lowStamina' event is for crossing the threshold during
  // a step, not for already being below it (hand-set or restored state).
  state.lowStamina = state.stamina <= FLIGHT.lowStamina;

  // While exhausted the dragon cannot power itself: forward, boost and
  // ascend inputs are ignored (a steerable cinematic glide) until it has
  // landed and recovered stamina past 25. Steering, braking and a gentle
  // controlled descent still work.
  const powered = !state.exhausted;
  const inp = {
    forward: powered && !!input.forward,
    boost: powered && !!input.boost,
    ascend: powered && !!input.ascend,
    back: !!input.back,
    left: !!input.left,
    right: !!input.right,
    descend: !!input.descend,
  };

  switch (state.mode) {
    case 'mounted': {
      blockedApproach.delete(state);
      regen(state, dt);
      if ((inp.forward || inp.ascend) && state.stamina > 5) {
        state.mode = 'takeoff';
        state.takeoffT = 0;
        state.events.push('takeoff');
        stepTakeoff(state, dt);
      } else {
        stepMounted(state, dt, e);
      }
      break;
    }

    case 'takeoff': {
      blockedApproach.delete(state);
      stepTakeoff(state, dt);
      break;
    }

    case 'flying': {
      // A fresh approach (climbed away, or the surface became landable)
      // re-arms the blocked-landing warning.
      if (e.clearance > 3.5 || e.landable) blockedApproach.delete(state);
      // Touchdown check uses the incoming velocity, before this step's
      // easing, so landImpact reflects how hard the dragon actually hit.
      const touchingDown =
        e.clearance <= 0.12 &&
        (state.vy < 0.5 || (inp.descend && state.speed < 9));
      if (touchingDown && e.landable) {
        beginLanding(state);
        stepLanding(state, dt, e);
        break;
      }
      // Low over a surface that cannot be landed on: never touch down.
      const blocked =
        !e.landable &&
        e.clearance <= 1.2 &&
        !inp.ascend &&
        (state.vy < 1 || inp.descend);
      stepFlying(state, inp, dt, e, blocked);
      break;
    }

    case 'landing': {
      blockedApproach.delete(state);
      stepLanding(state, dt, e);
      break;
    }

    default: {
      // Unknown mode (hand-set by a caller): settle back to mounted.
      state.mode = 'mounted';
      stepMounted(state, dt, e);
      break;
    }
  }

  state.stamina = clamp(state.stamina, 0, FLIGHT.maxStamina);
  state.speed = Math.max(0, state.speed);
  state.turn = clamp(state.turn, -1, 1);
  state.wingOpen = clamp(state.wingOpen, 0, 1);
  state.flapAmp = clamp(state.flapAmp, 0, 1.6);
  updateLowStamina(state);
  state.flapPhase += state.flapRate * dt;
  return state;
}

// Tolerate states built by older code or hand-set by callers (the riding
// module, for instance, forces mode/speed/vy for a gentle auto-land):
// fill any missing V5.1 field with a sane default instead of NaN-ing.
function normalizeState(state) {
  const defaults = {
    speed: 0, vy: 0, yaw: 0, pitch: 0, roll: 0, accel: 0, turn: 0,
    stamina: FLIGHT.maxStamina, flapRate: 0, flapPhase: 0,
    wingOpen: 0.05, flapAmp: 0, takeoffT: 0, landImpact: 0,
  };
  for (const [key, fallback] of Object.entries(defaults)) {
    state[key] = finiteOr(state[key], fallback);
  }
  state.lowStamina = !!state.lowStamina;
  state.exhausted = !!state.exhausted;
  state.gliding = !!state.gliding;
  state.airborne = !!state.airborne;
  if (!Array.isArray(state.events)) state.events = [];
}

// Jerk-limited speed control: accel itself eases toward the desired
// acceleration, so both speeding up and slowing down carry momentum and
// never snap. Speed is governed at the target (no overshoot past cruise /
// boost / dive speed), while accel decays smoothly underneath.
function updateSpeed(state, targetSpeed, dt, opts = {}) {
  const gain = opts.gain ?? 1;
  const maxAccel = opts.maxAccel ?? FLIGHT.maxAccel;
  const maxDecel = opts.maxDecel ?? FLIGHT.maxDecel;
  let desired = opts.desiredAccel ??
    clamp((targetSpeed - state.speed) * gain, -maxDecel, maxAccel);
  desired = clamp(desired, -20, 20);
  state.accel = moveToward(state.accel, desired, FLIGHT.jerk * dt);
  const before = state.speed;
  let next = before + state.accel * dt;
  if ((before < targetSpeed && next > targetSpeed) ||
      (before > targetSpeed && next < targetSpeed)) {
    next = targetSpeed;
  }
  state.speed = Math.max(0, next);
}

// Ease the wing state toward a pose. Every mode calls this, so wingOpen /
// flapAmp / flapRate are always live for the renderer.
function updateWings(state, dt, { open, amp, rate }, rates = {}) {
  state.wingOpen = damp(state.wingOpen, open, rates.open ?? 3.5, dt);
  state.flapAmp = damp(state.flapAmp, amp, rates.amp ?? 7, dt);
  state.flapRate = damp(state.flapRate, rate, rates.rate ?? 7, dt);
}

function regen(state, dt) {
  state.stamina = clamp(
    state.stamina + FLIGHT.regenGround * dt,
    0,
    FLIGHT.maxStamina,
  );
  if (state.exhausted && state.stamina > 25) state.exhausted = false;
}

function drain(state, amount) {
  state.stamina -= amount;
  // Warn on the way down, before the exhausted event if one long step
  // crosses both thresholds.
  if (state.stamina <= FLIGHT.lowStamina && !state.lowStamina) {
    state.lowStamina = true;
    state.events.push('lowStamina');
  }
  if (state.stamina <= 0) {
    state.stamina = 0;
    if (!state.exhausted) {
      state.exhausted = true;
      state.events.push('exhausted');
    }
  }
}

// Keeps state.lowStamina honest for paths that do not drain (grounded
// regen, a hand-set stamina) and re-arms the warning once stamina has
// recovered back above the threshold.
function updateLowStamina(state) {
  if (state.stamina <= FLIGHT.lowStamina) {
    if (!state.lowStamina) {
      state.lowStamina = true;
      state.events.push('lowStamina');
    }
  } else {
    state.lowStamina = false;
  }
}

function stepMounted(state, dt, env) {
  state.airborne = false;
  state.gliding = false;
  state.vy = 0;
  state.turn = damp(state.turn, 0, 6, dt);
  // Scrub any leftover roll-out speed, then rest at a standstill.
  updateSpeed(state, 0, dt, {
    desiredAccel: state.speed > 0.01
      ? clamp(-(8 + state.speed), -14, -3)
      : 0,
  });
  // Stand aligned with the surface underfoot.
  state.pitch = damp(state.pitch, env.groundPitch, 5, dt);
  state.roll = damp(state.roll, env.groundRoll, 5, dt);
  updateWings(state, dt, { open: 0.05, amp: 0, rate: 0 },
    { open: 4, amp: 8, rate: 8 });
}

function stepTakeoff(state, dt) {
  state.airborne = true;
  state.gliding = false;
  state.takeoffT += dt;
  state.turn = damp(state.turn, 0, 6, dt);
  updateSpeed(state, 14, dt, { gain: 1.5, maxAccel: 16, maxDecel: 8 });
  const t = Math.min(state.takeoffT / FLIGHT.takeoffTime, 1);
  const targetVy = 7 * Math.sin((t * Math.PI) / 2) + 2;
  state.vy = damp(state.vy, targetVy, 6, dt);
  state.pitch = damp(state.pitch, 0.35, 5, dt);
  state.roll = damp(state.roll, 0, 5, dt);
  // Wings thrown fully open, deep powerful strokes.
  updateWings(state, dt, { open: 1, amp: 1.35, rate: 2.2 },
    { open: 5, amp: 10, rate: 7 });
  drain(state, FLIGHT.drainPowered * dt);
  if (state.takeoffT >= FLIGHT.takeoffTime) state.mode = 'flying';
}

function stepFlying(state, input, dt, env, blocked) {
  const { forward, back, left, right, ascend, descend, boost } = input;
  const { clearance, ceiling } = env;
  state.airborne = true;

  // --- flight regime ---
  // Hover: ascend while braking, or ascend already slow — hold height in
  // place with a subtle flap instead of climbing away or stalling.
  const hover = ascend && !forward && (back || state.speed <= FLIGHT.hoverSpeed);
  const climb = ascend && !hover;
  // Controlled dive: descend without braking trades height for speed.
  const dive = descend && !ascend && !back && !state.exhausted;
  state.gliding = state.exhausted || (!forward && !ascend);

  // Landing flare: low and coming down (or pressing descend), the dragon
  // spreads its wings, pitches up, softens the sink and bleeds speed.
  const flare = !blocked && clearance < FLIGHT.flareHeight && !ascend &&
    (descend || state.vy < 1);

  if (blocked && !blockedApproach.get(state)) {
    blockedApproach.set(state, true);
    state.events.push('blockedLanding');
  }

  // --- airspeed, vertical speed, stamina, wings per regime ---
  let targetSpeed;
  let speedOpts;
  let targetVy;
  let vyRate = 3;
  let drainRate;
  let wings;
  const speedFrac = clamp(state.speed / FLIGHT.boostSpeed, 0, 1);
  // Natural glide sink: faster flight carries more lift, so it sinks less;
  // as speed bleeds toward glideSpeed the sink settles at -2.2.
  const glideSink = -2.2 + clamp((state.speed - FLIGHT.glideSpeed) * 0.025, 0, 0.65);

  if (state.exhausted) {
    // Cinematic glide: wings spread wide, barely a flap, momentum carried
    // a long way while speed eases toward glideSpeed, gentle sink. A
    // deliberate descend sinks a little faster, still under control.
    targetSpeed = FLIGHT.glideSpeed;
    speedOpts = { gain: 0.45, maxAccel: 2.2, maxDecel: 2.6 };
    targetVy = descend
      ? -3.6
      : -1.5 + clamp((state.speed - FLIGHT.glideSpeed) * 0.02, 0, 0.45);
    vyRate = 2.4;
    drainRate = FLIGHT.drainGlide;
    wings = { open: 1, amp: 0.12, rate: 0.12 };
  } else if (hover) {
    targetSpeed = FLIGHT.minSpeed;
    speedOpts = { gain: 1.4, maxAccel: 3, maxDecel: 8 };
    targetVy = 0;
    vyRate = 3.6;
    drainRate = FLIGHT.drainPowered;
    wings = { open: 0.92, amp: 0.42, rate: 0.7 };
  } else if (dive) {
    targetSpeed = FLIGHT.diveSpeed;
    speedOpts = { gain: 0.85, maxAccel: FLIGHT.maxAccel, maxDecel: 6 };
    targetVy = -FLIGHT.descendRate;
    vyRate = 3.4;
    drainRate = boost && forward ? FLIGHT.drainBoost
      : forward ? FLIGHT.drainPowered
      : FLIGHT.drainGlide;
    // Wings partly tucked against the rush of air.
    wings = { open: 0.84, amp: 0.28, rate: 0.4 };
  } else if (climb) {
    // Climbing bleeds speed: the faster the cruise, the more it costs.
    targetSpeed = boost && forward ? 25 : forward ? 13 : 10;
    speedOpts = { gain: 0.9, maxAccel: 4.5, maxDecel: 5.5 };
    targetVy = FLIGHT.ascendRate;
    vyRate = 3.4;
    drainRate = boost && forward ? FLIGHT.drainBoost : FLIGHT.drainPowered;
    wings = {
      open: 0.78 + 0.22 * speedFrac,
      amp: Math.min(1.25, 0.9 + 0.35 * speedFrac),
      rate: 1.6 + 0.9 * speedFrac,
    };
  } else if (boost && forward) {
    targetSpeed = FLIGHT.boostSpeed;
    speedOpts = { gain: 1, maxAccel: 9, maxDecel: 7 };
    targetVy = descend ? -FLIGHT.descendRate : 0;
    vyRate = 3.4;
    drainRate = FLIGHT.drainBoost;
    wings = { open: 0.74 + 0.26 * speedFrac, amp: 0.72 + 0.38 * speedFrac, rate: 1.1 + 0.9 * speedFrac };
  } else if (forward) {
    targetSpeed = FLIGHT.cruiseSpeed;
    speedOpts = { gain: 1.35, maxAccel: 8, maxDecel: 7 };
    targetVy = descend ? -FLIGHT.descendRate : 0;
    vyRate = 3.4;
    drainRate = FLIGHT.drainPowered;
    wings = { open: 0.74 + 0.26 * speedFrac, amp: 0.72 + 0.38 * speedFrac, rate: 1.1 + 0.9 * speedFrac };
  } else if (back) {
    // Air-braking: wings cupped, speed scrubbed toward minSpeed.
    targetSpeed = FLIGHT.minSpeed;
    speedOpts = { gain: 1.6, maxAccel: 3, maxDecel: 11 };
    targetVy = descend ? -FLIGHT.descendRate : glideSink;
    vyRate = descend ? 3.4 : 2.6;
    drainRate = FLIGHT.drainGlide;
    wings = { open: 0.95, amp: 0.35, rate: 0.45 };
  } else {
    // Natural glide: long momentum, slow bleed toward glideSpeed.
    targetSpeed = FLIGHT.glideSpeed;
    speedOpts = { gain: 0.55, maxAccel: 3, maxDecel: 3.4 };
    targetVy = descend ? -FLIGHT.descendRate : glideSink;
    vyRate = descend ? 3.4 : 2.6;
    drainRate = FLIGHT.drainGlide;
    wings = { open: 0.97, amp: 0.18, rate: 0.25 };
  }

  // Stall: too slow to hold altitude (unless deliberately diving, hovering,
  // flaring, being pushed up from a blocked landing, or gliding exhausted).
  const stalling = state.speed < 7 && !descend && !hover && !flare &&
    !blocked && !state.exhausted;
  if (stalling) {
    targetVy -= (7 - state.speed) * 0.8;
    if (!wasStalling.get(state)) state.events.push('stall');
  }
  wasStalling.set(state, stalling);

  if (flare || blocked) {
    // Bleed speed toward an approach pace; never accelerate into the flare.
    const approachSpeed = blocked ? 10 : 11;
    targetSpeed = Math.min(targetSpeed, approachSpeed);
    speedOpts = {
      desiredAccel: clamp((approachSpeed - state.speed) * 0.85, -6, 0),
    };
    if (blocked) {
      // Gentle push back up and away from the unlandable surface.
      targetVy = 2.4;
      vyRate = 4.2;
      // An exhausted dragon keeps its spread, barely-flapping glide pose.
      if (!state.exhausted) wings = { open: 0.98, amp: 0.55, rate: 0.9 };
    } else {
      // Soften the sink as the ground nears: -2.7 at flare height,
      // easing to -0.9 right at touchdown.
      targetVy = Math.max(targetVy, -(0.9 + clearance * 0.45));
      vyRate = 3.8;
      if (!state.exhausted) wings = { open: 0.98, amp: 0.5, rate: 0.8 };
    }
  }

  updateSpeed(state, targetSpeed, dt, speedOpts);

  // --- vertical velocity (damped, never snapped) ---
  if (clearance >= ceiling) targetVy = Math.min(targetVy, 0);
  state.vy = damp(state.vy, targetVy, vyRate, dt);
  if (clearance >= ceiling && state.vy > 0) state.vy = 0;

  // --- heading & banking from the smoothed turn input ---
  const targetTurn = (left ? 1 : 0) - (right ? 1 : 0);
  state.turn = damp(state.turn, targetTurn, 6, dt);
  let turnScale = clamp(state.speed / 14, 0.4, 1.15);
  if (hover) turnScale = Math.max(turnScale, 0.55); // can pivot in a hover
  if (state.exhausted) turnScale *= 0.88; // slower, but still steerable
  state.yaw += state.turn * FLIGHT.turnRate * dt * turnScale;
  const bank = 0.65 * clamp(state.speed / 16, 0.55, 1) *
    (hover ? 0.7 : state.exhausted ? 0.85 : 1);
  state.roll = damp(state.roll, -state.turn * bank, 7, dt);

  // --- pitch follows climb rate, regime and the flare ---
  let targetPitch = clamp(
    state.vy * 0.045 + (forward ? 0.06 : 0) - (back ? 0.1 : 0) +
      (climb ? 0.08 : 0) - (dive ? 0.16 : 0),
    -0.55,
    0.5,
  );
  if (hover) targetPitch = 0.04;
  if (state.exhausted) {
    targetPitch = clamp(state.vy * 0.035 - 0.02, -0.18, 0.12);
  }
  if (flare) {
    targetPitch = Math.max(
      targetPitch,
      0.2 + 0.18 * (1 - clearance / FLIGHT.flareHeight),
    );
  }
  if (blocked) targetPitch = Math.max(targetPitch, 0.24);
  state.pitch = damp(state.pitch, targetPitch, flare || blocked ? 6 : 5, dt);

  updateWings(state, dt, wings);

  // --- stamina ---
  if (ascend && state.vy > 0.25) drainRate += FLIGHT.drainAscend;
  drain(state, drainRate * dt);
}

function beginLanding(state) {
  state.mode = 'landing';
  state.landImpact = clamp((-state.vy - 2) / 10, 0, 1);
  state.vy = 0;
  state.airborne = false;
  state.gliding = false;
  state.events.push('landed');
  wasStalling.set(state, false);
  blockedApproach.delete(state);
}

function stepLanding(state, dt, env) {
  state.airborne = false;
  state.gliding = false;
  state.vy = 0;
  state.turn = damp(state.turn, 0, 6, dt);
  // Scrub speed fast: proportional drag plus a constant brake, still
  // jerk-limited so the roll-out carries a little momentum.
  updateSpeed(state, 0, dt, {
    desiredAccel: state.speed > 0.01
      ? clamp(-(10 + state.speed * 1.2), -18, -4)
      : 0,
  });
  // Settle onto the slope of the landing surface.
  state.pitch = damp(state.pitch, env.groundPitch, 5, dt);
  state.roll = damp(state.roll, env.groundRoll, 5, dt);
  // Braking wings fold away as speed drops.
  const speedFrac = clamp(state.speed / 18, 0, 1);
  updateWings(state, dt, {
    open: Math.max(0.05, 0.9 * speedFrac),
    amp: 0.7 * speedFrac,
    rate: 0.9 * speedFrac,
  }, { open: 3, amp: 6, rate: 6 });
  regen(state, dt);
  if (state.speed < 1.5) state.mode = 'mounted';
}
