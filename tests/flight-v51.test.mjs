import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLIGHT, createFlight, stepFlight } from '../src/dragon/flight.js';

const DT = 0.05;

// Step for `seconds` at a fixed dt, collecting every emitted event.
function run(state, input, seconds, env = { clearance: 20 }) {
  const events = [];
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    stepFlight(state, input, DT, env);
    events.push(...state.events);
  }
  return events;
}

// A dragon already airborne at cruise-ish speed, well above the ground.
function flying(overrides = {}) {
  const s = createFlight();
  s.mode = 'flying';
  s.airborne = true;
  s.speed = 14;
  s.takeoffT = FLIGHT.takeoffTime;
  Object.assign(s, overrides);
  return s;
}

const count = (events, name) => events.filter((e) => e === name).length;

test('acceleration is jerk-limited: no snapping up or down', () => {
  const s = flying();
  let prevAccel = s.accel;
  let prevSpeed = s.speed;
  for (let i = 0; i < 40; i++) { // 2 s toward cruise
    stepFlight(s, { forward: true }, DT, { clearance: 20 });
    assert.ok(Math.abs(s.accel - prevAccel) <= FLIGHT.jerk * DT + 1e-9,
      `accel jumped ${prevAccel} -> ${s.accel}`);
    assert.ok(s.speed - prevSpeed <= FLIGHT.maxAccel * DT + 1e-9,
      'speed gain per step is bounded by accel');
    prevAccel = s.accel;
    prevSpeed = s.speed;
  }
  assert.ok(s.speed > 20 && s.speed <= FLIGHT.cruiseSpeed);

  // Releasing the throttle at boost: momentum carries speed up briefly
  // while accel swings smoothly through zero, then the glide bleeds it.
  const b = flying({ speed: 20 });
  run(b, { forward: true, boost: true }, 1);
  assert.ok(b.accel > 3, `boosting accel ${b.accel}`);
  const speedAtRelease = b.speed;
  let lastAccel = b.accel;
  for (let i = 0; i < 4; i++) {
    stepFlight(b, {}, DT, { clearance: 20 });
    assert.ok(Math.abs(b.accel - lastAccel) <= FLIGHT.jerk * DT + 1e-9);
    lastAccel = b.accel;
  }
  assert.ok(b.speed > speedAtRelease, 'momentum: still gaining just after release');
  run(b, {}, 2);
  assert.ok(b.accel < 0 && b.speed < speedAtRelease, 'then the glide bleeds speed');
});

test('turn input is smoothed and banking follows it', () => {
  const s = flying();
  stepFlight(s, { forward: true, left: true }, DT, { clearance: 20 });
  assert.ok(s.turn > 0 && s.turn < 0.35, `turn eases in, got ${s.turn}`);
  assert.ok(Math.abs(s.yaw) < 0.02, `yaw barely moves on step one, got ${s.yaw}`);
  assert.ok(s.roll < 0 && s.roll > -0.15, `bank eases in, got ${s.roll}`);

  run(s, { forward: true, left: true }, 0.5);
  assert.ok(s.turn > 0.9, `turn saturates, got ${s.turn}`);
  assert.ok(s.yaw > 0.25, `left turn yaws left, got ${s.yaw}`);
  assert.ok(s.roll < -0.4, `banked into the turn, got ${s.roll}`);

  // Releasing: turn decays smoothly, yaw coasts a little, wings level.
  const yawAtRelease = s.yaw;
  run(s, { forward: true }, 0.2);
  assert.ok(s.turn > 0 && s.turn < 0.5, `turn decaying, got ${s.turn}`);
  assert.ok(s.yaw > yawAtRelease, 'yaw coasts on the smoothed turn');
  run(s, { forward: true }, 1);
  assert.ok(Math.abs(s.turn) < 0.05 && Math.abs(s.roll) < 0.05);

  const r = flying();
  run(r, { forward: true, right: true }, 0.5);
  assert.ok(r.turn < -0.9 && r.yaw < 0 && r.roll > 0.4, 'right turn mirrors left');
});

test('controlled dive gains speed up to diveSpeed and no further', () => {
  const s = flying({ speed: FLIGHT.cruiseSpeed });
  stepFlight(s, { descend: true }, DT, { clearance: 40 });
  assert.ok(s.vy < 0 && s.vy > -2, `vy damped into the dive, got ${s.vy}`);
  assert.ok(s.accel > 0, 'dive starts building speed');

  let prev = s.speed;
  for (let i = 0; i < 120; i++) { // 6 s of dive
    stepFlight(s, { descend: true }, DT, { clearance: 40 });
    assert.ok(s.speed >= prev - 1e-9, 'dive speed never drops');
    assert.ok(s.speed <= FLIGHT.diveSpeed, `capped at diveSpeed, got ${s.speed}`);
    prev = s.speed;
  }
  assert.ok(s.speed > FLIGHT.boostSpeed, `dive beats boost, got ${s.speed}`);
  assert.ok(s.speed > FLIGHT.diveSpeed - 1, `near diveSpeed, got ${s.speed}`);
  assert.ok(s.vy < -8 && s.pitch < -0.3, 'steep nose-down dive');

  // Braking while descending is not a dive: speed scrubs instead.
  const braked = flying({ speed: FLIGHT.cruiseSpeed });
  run(braked, { descend: true, back: true }, 1, { clearance: 40 });
  assert.ok(braked.speed < FLIGHT.cruiseSpeed - 4, `braked dive speed ${braked.speed}`);
});

test('climbing bleeds speed', () => {
  const cruise = flying({ speed: FLIGHT.cruiseSpeed });
  run(cruise, { forward: true, ascend: true }, 1);
  assert.ok(cruise.vy > 8, `climbing, vy ${cruise.vy}`);
  assert.ok(cruise.speed < FLIGHT.cruiseSpeed - 2,
    `climb bled speed to ${cruise.speed}`);

  const boosted = flying({ speed: FLIGHT.boostSpeed });
  run(boosted, { forward: true, boost: true, ascend: true }, 1);
  assert.ok(boosted.speed < FLIGHT.boostSpeed - 2, `boost climb speed ${boosted.speed}`);

  const unpowered = flying({ speed: 14 });
  run(unpowered, { ascend: true }, 1);
  assert.ok(unpowered.vy > 8 && unpowered.speed < 14,
    `ascend-only climb: vy ${unpowered.vy}, speed ${unpowered.speed}`);
});

test('ascend and descend ease vy without overshoot', () => {
  const up = flying();
  stepFlight(up, { forward: true, ascend: true }, DT, { clearance: 20 });
  assert.ok(up.vy > 0 && up.vy < 2.5, `vy eases up, got ${up.vy}`);
  let prev = up.vy;
  for (let i = 0; i < 40; i++) {
    stepFlight(up, { forward: true, ascend: true }, DT, { clearance: 20 });
    assert.ok(up.vy >= prev - 1e-9 && up.vy <= FLIGHT.ascendRate);
    prev = up.vy;
  }
  assert.ok(up.vy > 8.5);

  const down = flying();
  stepFlight(down, { forward: true, descend: true }, DT, { clearance: 20 });
  assert.ok(down.vy < 0 && down.vy > -2.5, `vy eases down, got ${down.vy}`);
  run(down, { forward: true, descend: true }, 2);
  assert.ok(down.vy < -8.5 && down.vy >= -FLIGHT.descendRate);
});

test('natural glide carries momentum and settles to a gentle sink', () => {
  const s = flying({ speed: FLIGHT.boostSpeed });
  run(s, {}, 1);
  assert.equal(s.gliding, true);
  assert.ok(s.speed > 28, `glide momentum, speed ${s.speed} after 1 s`);
  assert.ok(s.vy > -2.2, `fast glide sinks shallowly, vy ${s.vy}`);
  assert.ok(s.wingOpen > 0.9 && s.flapAmp < 0.25, 'wings spread, barely flapping');

  run(s, {}, 7);
  assert.ok(Math.abs(s.speed - FLIGHT.glideSpeed) < 1.5, `settled speed ${s.speed}`);
  assert.ok(Math.abs(s.vy - -2.2) < 0.25, `settled sink ${s.vy}`);
});

test('stamina rebalance: exact drain and regen rates', () => {
  const powered = flying({ speed: FLIGHT.cruiseSpeed });
  run(powered, { forward: true }, 2);
  assert.ok(Math.abs(100 - powered.stamina - 2 * FLIGHT.drainPowered) < 0.01);

  const boosted = flying({ speed: FLIGHT.boostSpeed });
  run(boosted, { forward: true, boost: true }, 2);
  assert.ok(Math.abs(100 - boosted.stamina - 2 * FLIGHT.drainBoost) < 0.01);

  const glide = flying({ speed: FLIGHT.glideSpeed });
  run(glide, {}, 2);
  assert.ok(Math.abs(100 - glide.stamina - 2 * FLIGHT.drainGlide) < 0.01);

  const climbing = flying({ speed: FLIGHT.cruiseSpeed });
  run(climbing, { forward: true, ascend: true }, 2);
  const climbDrain = 100 - climbing.stamina;
  assert.ok(Math.abs(climbDrain - 2 * (FLIGHT.drainPowered + FLIGHT.drainAscend)) < 0.05,
    `climb drain ${climbDrain}`);

  const grounded = createFlight();
  grounded.stamina = 10;
  run(grounded, {}, 2, { clearance: 0 });
  assert.ok(Math.abs(grounded.stamina - (10 + 2 * FLIGHT.regenGround)) < 0.01);
});

test('lowStamina warns once per downward crossing', () => {
  const s = flying({ speed: FLIGHT.cruiseSpeed, stamina: FLIGHT.lowStamina + 2 });
  assert.equal(s.lowStamina, false);
  const events = run(s, { forward: true }, 2);
  assert.equal(count(events, 'lowStamina'), 1, 'one warning on crossing');
  assert.equal(s.lowStamina, true);
  assert.ok(s.stamina < FLIGHT.lowStamina);

  const more = run(s, { forward: true }, 2);
  assert.equal(count(more, 'lowStamina'), 0, 'no repeat while still low');

  // Recovering above the threshold re-arms the warning.
  s.mode = 'mounted';
  s.speed = 0;
  run(s, {}, 1, { clearance: 0 });
  assert.ok(s.stamina > FLIGHT.lowStamina);
  assert.equal(s.lowStamina, false);

  s.mode = 'flying';
  s.speed = FLIGHT.cruiseSpeed;
  s.stamina = FLIGHT.lowStamina + 1;
  const again = run(s, { forward: true }, 1);
  assert.equal(count(again, 'lowStamina'), 1, 'warns again on the next crossing');

  // Already below the threshold at step start: flag set, but no event —
  // there was no crossing.
  const already = flying({ speed: FLIGHT.cruiseSpeed, stamina: 10 });
  const quiet = run(already, { forward: true }, 0.5);
  assert.equal(already.lowStamina, true);
  assert.equal(count(quiet, 'lowStamina'), 0);

  // One long step crossing both thresholds warns before exhausting.
  const plunge = flying({ speed: FLIGHT.cruiseSpeed, stamina: FLIGHT.lowStamina + 1 });
  stepFlight(plunge, { forward: true }, 10, { clearance: 20 });
  assert.deepEqual(plunge.events, ['lowStamina', 'exhausted']);
});

test('exhausted cinematic glide: spread wings, steerable, momentum kept', () => {
  const s = flying({
    speed: FLIGHT.boostSpeed, stamina: 0, exhausted: true, lowStamina: true,
  });
  const events = run(s, { forward: true, boost: true, ascend: true, left: true }, 2);
  assert.equal(count(events, 'exhausted'), 0, 'already exhausted, no repeat');
  assert.equal(s.gliding, true);
  assert.ok(s.wingOpen > 0.98, `wings fully spread, got ${s.wingOpen}`);
  assert.ok(Math.abs(s.flapRate - 0.12) < 0.02, `flapRate ${s.flapRate}`);
  assert.ok(s.flapAmp < 0.2, `flapAmp ${s.flapAmp}`);
  assert.ok(s.speed > 25, `momentum preserved, speed ${s.speed} after 2 s`);
  assert.ok(s.vy < 0 && s.vy > -1.8, `gentle sink, vy ${s.vy}`);
  assert.ok(s.turn > 0.9 && s.yaw > 0.5 && s.roll < -0.3,
    `still steerable: turn ${s.turn}, yaw ${s.yaw}, roll ${s.roll}`);

  // A deliberate descend sinks a little faster, still controlled.
  const diving = flying({ speed: 16, stamina: 0, exhausted: true, lowStamina: true });
  run(diving, { descend: true }, 1);
  assert.ok(diving.vy < -2.5 && diving.vy > -4, `exhausted descend vy ${diving.vy}`);
  assert.ok(diving.wingOpen > 0.95);

  // Even pushed up from an unlandable surface, the exhausted pose holds:
  // wings spread, flapRate/flapAmp low.
  const pushed = flying({
    speed: 16, vy: -2, stamina: 0, exhausted: true, lowStamina: true,
    wingOpen: 0.99, flapAmp: 0.12, flapRate: 0.12,
  });
  const pushedEvents = run(pushed, { descend: true }, 1,
    { clearance: 0, landable: false });
  assert.equal(pushed.mode, 'flying');
  assert.equal(count(pushedEvents, 'blockedLanding'), 1);
  assert.ok(pushed.vy > 1, `pushed up, vy ${pushed.vy}`);
  assert.ok(pushed.wingOpen > 0.98 && pushed.flapAmp < 0.2);
  assert.ok(Math.abs(pushed.flapRate - 0.12) < 0.02);

  // Safe landing out of the exhausted glide, then recovery clears it.
  const landing = flying({
    speed: 12, vy: -1.5, stamina: 0, exhausted: true, lowStamina: true,
    wingOpen: 1, flapAmp: 0.12, flapRate: 0.12,
  });
  stepFlight(landing, {}, DT, { clearance: 0 });
  assert.equal(landing.mode, 'landing');
  assert.deepEqual(landing.events, ['landed']);
  assert.equal(landing.landImpact, 0, 'feather-soft exhausted touchdown');
  run(landing, {}, 3, { clearance: 0 });
  assert.equal(landing.mode, 'mounted');
  assert.ok(landing.stamina > 25, `recovered stamina ${landing.stamina}`);
  assert.equal(landing.exhausted, false);
  assert.equal(landing.lowStamina, false);
});

test('wing state is live in every mode', () => {
  // Mounted: folded.
  const mounted = createFlight();
  mounted.wingOpen = 0.9;
  mounted.flapAmp = 0.8;
  run(mounted, {}, 1, { clearance: 0 });
  assert.ok(mounted.wingOpen <= 0.1 && mounted.flapAmp < 0.05 && mounted.flapRate < 0.05);

  // Takeoff: fully open, powerful strokes.
  const takeoff = createFlight();
  run(takeoff, { forward: true }, 0.25, { clearance: 2 });
  assert.equal(takeoff.mode, 'takeoff');
  assert.ok(takeoff.wingOpen > 0.65, `takeoff wingOpen ${takeoff.wingOpen}`);
  assert.ok(takeoff.flapAmp > 1, `takeoff flapAmp ${takeoff.flapAmp}`);
  assert.ok(takeoff.flapRate > 1.5, `takeoff flapRate ${takeoff.flapRate}`);
  run(takeoff, { forward: true }, 0.65, { clearance: 6 });
  assert.ok(takeoff.wingOpen > 0.9, `wings full by liftoff, got ${takeoff.wingOpen}`);

  // Powered: faster flight opens the wings wider and strokes deeper.
  const slow = flying({ speed: 10 });
  run(slow, { forward: true }, 1);
  const fast = flying({ speed: 30 });
  run(fast, { forward: true, boost: true }, 1);
  assert.ok(fast.wingOpen > slow.wingOpen,
    `wingOpen speed-dependent: ${slow.wingOpen} vs ${fast.wingOpen}`);
  assert.ok(fast.flapAmp > slow.flapAmp,
    `flapAmp speed-dependent: ${slow.flapAmp} vs ${fast.flapAmp}`);
  assert.ok(slow.flapAmp > 0.5, 'powered strokes are substantial');

  // Landing: braking wings fold as speed drops.
  const landing = flying({ speed: 20, vy: -3, wingOpen: 0.95, flapAmp: 0.9, flapRate: 1.6 });
  stepFlight(landing, {}, DT, { clearance: 0 });
  assert.equal(landing.mode, 'landing');
  const openAtTouchdown = landing.wingOpen;
  run(landing, {}, 0.5, { clearance: 0 });
  assert.ok(landing.wingOpen < openAtTouchdown, 'wings folding during roll-out');
  run(landing, {}, 3, { clearance: 0 });
  assert.equal(landing.mode, 'mounted');
  assert.ok(landing.wingOpen <= 0.1 && landing.flapAmp < 0.05);
});

test('hover: ascend with back, or ascend while slow, holds height', () => {
  const s = flying({ speed: 14, vy: -2 });
  const events = run(s, { ascend: true, back: true }, 1);
  assert.ok(Math.abs(s.vy) < 0.2, `hover vy near zero, got ${s.vy}`);
  assert.ok(s.speed < 14 && s.speed > FLIGHT.minSpeed, `braking to hover, speed ${s.speed}`);
  assert.ok(s.wingOpen > 0.85, `hover wingOpen ${s.wingOpen}`);
  assert.ok(s.flapAmp > 0.25 && s.flapAmp < 0.6, `subtle hover flapAmp ${s.flapAmp}`);
  assert.ok(s.flapRate > 0.4 && s.flapRate < 1, `subtle hover flapRate ${s.flapRate}`);
  assert.equal(count(events, 'stall'), 0, 'hovering is not stalling');
  run(s, { ascend: true, back: true }, 1);
  assert.ok(Math.abs(s.vy) < 0.1 && s.speed < 8, 'settles into the hover');

  // Ascend already slow hovers instead of stalling or climbing away.
  const slow = flying({ speed: 6, vy: -2 });
  const slowEvents = run(slow, { ascend: true }, 1);
  assert.ok(Math.abs(slow.vy) < 0.2, `slow-ascend hover vy ${slow.vy}`);
  assert.equal(count(slowEvents, 'stall'), 0);

  // A hover can still pivot.
  const pivot = flying({ speed: 6 });
  run(pivot, { ascend: true, back: true, left: true }, 1);
  assert.ok(pivot.yaw > 0.3, `hover pivot yaw ${pivot.yaw}`);
  assert.ok(Math.abs(pivot.vy) < 0.2);

  // But ascend at cruise with forward held is a climb, not a hover.
  const climb = flying({ speed: FLIGHT.cruiseSpeed });
  run(climb, { forward: true, ascend: true }, 1);
  assert.ok(climb.vy > 8, 'forward ascend climbs');
});

test('non-landable surface blocks landing once per approach', () => {
  const s = flying({ speed: 20, vy: -5 });
  const events = run(s, { descend: true }, 1, { clearance: 0, landable: false });
  assert.equal(s.mode, 'flying', 'never touches down');
  assert.equal(count(events, 'blockedLanding'), 1);
  assert.equal(count(events, 'landed'), 0);
  assert.ok(s.vy > 1.5, `pushed gently back up, vy ${s.vy}`);
  assert.ok(s.speed < 17, `speed bled, got ${s.speed}`);
  assert.ok(s.pitch > 0.15, `nose up away from the surface, pitch ${s.pitch}`);

  // Staying low over it does not re-warn; speed keeps bleeding to approach pace.
  const more = run(s, { descend: true }, 2, { clearance: 0, landable: false });
  assert.equal(count(more, 'blockedLanding'), 0, 'once per approach');
  assert.equal(s.mode, 'flying');
  assert.ok(s.speed <= 11 && s.vy > 2, `held off: speed ${s.speed}, vy ${s.vy}`);

  // Climbing away re-arms the warning for the next approach.
  run(s, { forward: true, ascend: true }, 0.5, { clearance: 10, landable: false });
  s.vy = -3;
  const again = run(s, { descend: true }, 0.2, { clearance: 0, landable: false });
  assert.equal(count(again, 'blockedLanding'), 1, 'warns again on a new approach');

  // Skimming level and low over it is blocked too.
  const skim = flying({ speed: 16, vy: 0 });
  const skimEvents = run(skim, { forward: true }, 0.5, { clearance: 1, landable: false });
  assert.equal(count(skimEvents, 'blockedLanding'), 1);
  assert.ok(skim.vy > 0.5, `lifted away, vy ${skim.vy}`);

  // Climbing away under power is not a blocked landing.
  const climbing = flying({ speed: 16, vy: 3 });
  const climbEvents = run(climbing, { forward: true, ascend: true }, 0.5,
    { clearance: 0.5, landable: false });
  assert.equal(count(climbEvents, 'blockedLanding'), 0);

  // The same approach lands fine when the surface is landable (the default).
  const ok = flying({ speed: 12, vy: -2 });
  stepFlight(ok, {}, DT, { clearance: 0 });
  assert.equal(ok.mode, 'landing');
  assert.deepEqual(ok.events, ['landed']);
});

test('landing flare softens sink, pitches up and bleeds speed', () => {
  const s = flying({ speed: 20, vy: -8, pitch: -0.5 });
  stepFlight(s, { descend: true }, DT, { clearance: 2 });
  assert.ok(s.vy > -8, `sink softening, vy ${s.vy}`);
  assert.ok(s.pitch > -0.5, `pitching up, pitch ${s.pitch}`);
  assert.ok(s.speed < 20 && s.accel < 0, `bleeding speed, speed ${s.speed}`);

  run(s, { descend: true }, 0.5, { clearance: 2 });
  assert.ok(s.vy > -3, `flare sink, vy ${s.vy}`);
  assert.ok(s.pitch > 0.2, `flare pitch ${s.pitch}`);
  assert.ok(s.speed < 18, `flare speed ${s.speed}`);
  assert.ok(s.wingOpen > 0.8 && s.flapAmp > 0.35, 'flare wings spread to brake');

  // No flare high up: the same input is a dive that gains speed.
  const high = flying({ speed: 20, vy: -8, pitch: -0.5 });
  run(high, { descend: true }, 0.5, { clearance: 20 });
  assert.ok(high.vy < -8 && high.speed > 20 && high.pitch < -0.3);

  // End to end: a fast, steep approach flares into a soft touchdown.
  const approach = flying({ speed: 16, vy: -6 });
  let clearance = 3.5;
  let landed = false;
  for (let i = 0; i < 200 && !landed; i++) {
    stepFlight(approach, { descend: true }, DT, { clearance });
    clearance = Math.max(0, clearance + approach.vy * DT);
    landed = approach.events.includes('landed');
  }
  assert.ok(landed, 'approach eventually lands');
  assert.ok(approach.landImpact < 0.2, `soft impact ${approach.landImpact}`);
});

test('landing and mounted align to ground pitch and roll', () => {
  const env = { clearance: 0, groundPitch: 0.18, groundRoll: -0.12 };
  const s = flying({ speed: 10, vy: -2, pitch: -0.4, roll: 0.4 });
  stepFlight(s, {}, DT, env);
  assert.equal(s.mode, 'landing');
  run(s, {}, 2, env);
  assert.ok(Math.abs(s.pitch - 0.18) < 0.02, `pitch aligned, got ${s.pitch}`);
  assert.ok(Math.abs(s.roll - -0.12) < 0.02, `roll aligned, got ${s.roll}`);

  const mounted = createFlight();
  mounted.pitch = 0.5;
  mounted.roll = -0.5;
  run(mounted, {}, 1, env);
  assert.ok(Math.abs(mounted.pitch - 0.18) < 0.02);
  assert.ok(Math.abs(mounted.roll - -0.12) < 0.02);

  // Defaults keep the old level-ground behaviour.
  const level = createFlight();
  level.pitch = 0.4;
  level.roll = 0.4;
  run(level, {}, 1, { clearance: 0 });
  assert.ok(Math.abs(level.pitch) < 0.02 && Math.abs(level.roll) < 0.02);
});

test('hand-set or legacy states gain the V5.1 fields safely', () => {
  // The riding module forces a gentle auto-land by hand-setting these.
  const s = createFlight();
  delete s.accel;
  delete s.turn;
  delete s.wingOpen;
  delete s.flapAmp;
  delete s.lowStamina;
  s.mode = 'landing';
  s.speed = 5;
  s.vy = -2;
  stepFlight(s, {}, DT, { clearance: 0 });
  for (const key of ['accel', 'turn', 'wingOpen', 'flapAmp', 'speed', 'vy']) {
    assert.ok(Number.isFinite(s[key]), `${key} finite, got ${s[key]}`);
  }
  assert.equal(typeof s.lowStamina, 'boolean');

  const f = flying();
  delete f.accel;
  delete f.turn;
  delete f.wingOpen;
  delete f.flapAmp;
  run(f, { forward: true, left: true }, 0.5);
  assert.ok(f.speed > 14 && f.yaw > 0 && f.wingOpen > 0.5 && f.flapAmp > 0.5);
});
