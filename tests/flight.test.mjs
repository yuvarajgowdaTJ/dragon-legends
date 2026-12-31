import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLIGHT, createFlight, canDismount, stepFlight } from '../src/dragon/flight.js';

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

test('FLIGHT constants match the spec', () => {
  assert.deepEqual(FLIGHT, {
    maxStamina: 100, cruiseSpeed: 22, boostSpeed: 34, glideSpeed: 11,
    minSpeed: 6, diveSpeed: 40, turnRate: 0.95, ascendRate: 9,
    descendRate: 9, ceiling: 95, drainPowered: 4.5, drainBoost: 8.5,
    drainGlide: 0.6, drainAscend: 2.2, regenGround: 18, takeoffTime: 0.9,
    lowStamina: 25, jerk: 24, maxAccel: 8.5, maxDecel: 9,
    hoverSpeed: 8, flareHeight: 4,
  });
});

test('createFlight starts mounted, rested and still', () => {
  const s = createFlight();
  assert.equal(s.mode, 'mounted');
  assert.equal(s.speed, 0);
  assert.equal(s.vy, 0);
  assert.equal(s.yaw, 0);
  assert.equal(s.pitch, 0);
  assert.equal(s.roll, 0);
  assert.equal(s.accel, 0);
  assert.equal(s.turn, 0);
  assert.equal(s.stamina, 100);
  assert.equal(s.lowStamina, false);
  assert.equal(s.exhausted, false);
  assert.equal(s.gliding, false);
  assert.equal(s.flapRate, 0);
  assert.equal(s.flapPhase, 0);
  assert.ok(s.wingOpen <= 0.1, `wings folded while mounted, got ${s.wingOpen}`);
  assert.equal(s.flapAmp, 0);
  assert.equal(s.airborne, false);
  assert.equal(s.takeoffT, 0);
  assert.equal(s.landImpact, 0);
});

test('takeoff triggers on forward, then transitions to flying', () => {
  const s = createFlight();
  stepFlight(s, { forward: true }, DT, { clearance: 0 });
  assert.equal(s.mode, 'takeoff');
  assert.deepEqual(s.events, ['takeoff']);
  assert.equal(s.airborne, true);
  assert.ok(s.vy > 0, `vy should be climbing, got ${s.vy}`);
  assert.ok(s.speed > 0);
  assert.ok(s.flapRate > 0 && s.flapRate < 2.2, 'flap rate ramps up, no snap');
  assert.ok(s.wingOpen > 0.1 && s.flapAmp > 0, 'wings opening for takeoff');

  const staminaAfterLaunch = s.stamina;
  run(s, { forward: true }, 1.0, { clearance: 10 });
  assert.equal(s.mode, 'flying');
  assert.ok(s.speed > 8, `speed should build toward 14+, got ${s.speed}`);
  assert.ok(s.stamina < staminaAfterLaunch, 'takeoff drains stamina');
});

test('ascend also triggers takeoff; low stamina blocks it', () => {
  const s = createFlight();
  stepFlight(s, { ascend: true }, DT, { clearance: 0 });
  assert.equal(s.mode, 'takeoff');
  assert.deepEqual(s.events, ['takeoff']);

  const tired = createFlight();
  tired.stamina = 4; // even after one step of grounded regen, still <= 5
  stepFlight(tired, { forward: true }, DT, { clearance: 0 });
  assert.equal(tired.mode, 'mounted');
  assert.deepEqual(tired.events, []);
});

test('forward flight accelerates toward cruise speed', () => {
  const s = flying();
  let prev = s.speed;
  for (let i = 0; i < 40; i++) { // 2 s
    stepFlight(s, { forward: true }, DT, { clearance: 20 });
    assert.ok(s.speed >= prev, 'speed should not drop while accelerating');
    prev = s.speed;
  }
  assert.ok(s.speed > 20 && s.speed <= FLIGHT.cruiseSpeed, `got ${s.speed}`);
  assert.equal(s.gliding, false);
});

test('boost is faster than cruise', () => {
  const cruise = flying();
  const boosted = flying();
  run(cruise, { forward: true }, 2);
  run(boosted, { forward: true, boost: true }, 2);
  assert.ok(boosted.speed > cruise.speed);
  assert.ok(boosted.speed > FLIGHT.cruiseSpeed);
  run(boosted, { forward: true, boost: true }, 3);
  assert.ok(boosted.speed <= FLIGHT.boostSpeed && boosted.speed > 32);
  // Boost also drains stamina faster.
  assert.ok(boosted.stamina < cruise.stamina);
});

test('turning yaws and banks into the turn with correct signs', () => {
  const left = flying();
  run(left, { forward: true, left: true }, 0.5);
  assert.ok(left.yaw > 0, `left turn should increase yaw, got ${left.yaw}`);
  assert.ok(left.roll < -0.4, `left turn banks left (negative roll), got ${left.roll}`);

  const right = flying();
  run(right, { forward: true, right: true }, 0.5);
  assert.ok(right.yaw < 0, `right turn should decrease yaw, got ${right.yaw}`);
  assert.ok(right.roll > 0.4, `right turn banks right (positive roll), got ${right.roll}`);

  // Roll eases back to level when the turn input is released.
  run(right, { forward: true }, 1);
  assert.ok(Math.abs(right.roll) < 0.05);
});

test('ascend climbs, descend dives, pitch follows', () => {
  const up = flying();
  run(up, { forward: true, ascend: true }, 1);
  assert.ok(up.vy > 8, `vy should approach +9, got ${up.vy}`);
  assert.ok(up.pitch > 0.2, `nose up while climbing, got ${up.pitch}`);

  const down = flying();
  run(down, { forward: true, descend: true }, 1);
  assert.ok(down.vy < -8, `vy should approach -9, got ${down.vy}`);
  assert.ok(down.pitch < -0.2, `nose down while diving, got ${down.pitch}`);
});

test('ceiling blocks further climbing', () => {
  const s = flying();
  run(s, { forward: true, ascend: true }, 1, { clearance: FLIGHT.ceiling });
  assert.ok(s.vy <= 0, `vy at ceiling should not be positive, got ${s.vy}`);
});

test('gliding sinks gently and drains far less stamina than powered flight', () => {
  const glide = flying({ speed: FLIGHT.cruiseSpeed });
  run(glide, {}, 1);
  assert.equal(glide.gliding, true);
  // Natural glide: at speed the sink is shallower than the -2.2 it settles
  // to near glideSpeed, and vy is damped rather than snapped.
  assert.ok(glide.vy < -1.5 && glide.vy > -2.2, `glide sink, got ${glide.vy}`);
  assert.ok(glide.speed < FLIGHT.cruiseSpeed, 'glide bleeds speed toward glideSpeed');
  assert.ok(Math.abs(glide.flapRate - 0.25) < 0.01, `glide flapRate ${glide.flapRate}`);
  assert.ok(glide.wingOpen > 0.9 && glide.flapAmp < 0.25, 'glide wings spread, low amp');

  const powered = flying({ speed: FLIGHT.cruiseSpeed });
  run(powered, { forward: true }, 1);

  const glideDrain = 100 - glide.stamina;
  const poweredDrain = 100 - powered.stamina;
  assert.ok(Math.abs(glideDrain - FLIGHT.drainGlide) < 0.01, `glide drain ${glideDrain}`);
  assert.ok(Math.abs(poweredDrain - FLIGHT.drainPowered) < 0.01, `powered drain ${poweredDrain}`);
  assert.ok(glideDrain < poweredDrain);
});

test('climbing costs extra stamina', () => {
  const level = flying();
  const climbing = flying();
  run(level, { forward: true }, 1);
  run(climbing, { forward: true, ascend: true }, 1);
  assert.ok(climbing.stamina < level.stamina - 1.8,
    `climb extra drain ~${FLIGHT.drainAscend}/s, diff ${level.stamina - climbing.stamina}`);
});

test('stamina exhaustion forces a glide and emits exhausted once', () => {
  const s = flying({ speed: FLIGHT.cruiseSpeed, stamina: 30 });
  const events = run(s, { forward: true }, 7); // crosses low, then exhausts
  assert.equal(s.stamina, 0);
  assert.equal(s.exhausted, true);
  assert.equal(s.lowStamina, true);
  assert.equal(events.filter((e) => e === 'exhausted').length, 1);
  assert.equal(events.filter((e) => e === 'lowStamina').length, 1);

  // Forward/boost/ascend are now dead inputs: a cinematic glide that
  // preserves momentum, easing toward glideSpeed rather than snapping.
  const more = run(s, { forward: true, boost: true, ascend: true }, 3);
  assert.equal(s.gliding, true);
  assert.ok(s.speed < FLIGHT.cruiseSpeed, `momentum bleeding, got ${s.speed}`);
  assert.ok(s.speed > FLIGHT.glideSpeed + 2, `momentum preserved, got ${s.speed}`);
  assert.ok(s.vy < -1 && s.vy > -2, `gentle exhausted sink, got vy ${s.vy}`);
  assert.ok(s.wingOpen > 0.98, `wings spread, got ${s.wingOpen}`);
  assert.ok(Math.abs(s.flapRate - 0.12) < 0.02, `flapRate ${s.flapRate}`);
  assert.ok(s.flapAmp < 0.2, `flapAmp ${s.flapAmp}`);
  assert.equal(more.filter((e) => e === 'exhausted').length, 0, 'no repeat event');
  assert.equal(s.stamina, 0, 'stamina stays clamped at 0');

  // Given time it settles near glideSpeed for a safe landing.
  run(s, {}, 6);
  assert.ok(Math.abs(s.speed - FLIGHT.glideSpeed) < 1, `settled speed ${s.speed}`);
});

test('landing on low clearance reports impact and returns to mounted', () => {
  const s = flying({ speed: 20, vy: -7, wingOpen: 0.95, flapAmp: 0.9, flapRate: 1.7 });
  stepFlight(s, { forward: true }, DT, { clearance: 0.1 });
  assert.equal(s.mode, 'landing');
  assert.deepEqual(s.events, ['landed']);
  assert.ok(Math.abs(s.landImpact - 0.5) < 1e-9, `impact ${s.landImpact}`);
  assert.equal(s.vy, 0);
  assert.equal(s.airborne, false);
  // Braking wings stay out at speed, then fold as the roll-out slows.
  assert.ok(s.wingOpen > 0.8, `wings still spread, got ${s.wingOpen}`);
  assert.ok(s.flapRate > 0 && s.flapRate < 1.7, `flapRate easing down ${s.flapRate}`);

  run(s, {}, 3, { clearance: 0 });
  assert.equal(s.mode, 'mounted');
  assert.ok(s.speed < 1.5);
  assert.ok(s.wingOpen <= 0.1, `wings folded once mounted, got ${s.wingOpen}`);
  assert.ok(s.flapAmp < 0.05 && s.flapRate < 0.05);
});

test('gentle touchdown has zero impact; descend at low speed also lands', () => {
  const gentle = flying({ speed: 10, vy: -1 });
  stepFlight(gentle, {}, DT, { clearance: 0 });
  assert.equal(gentle.mode, 'landing');
  assert.equal(gentle.landImpact, 0);

  // Even while still moving upward slightly, holding descend low & slow lands.
  const pressed = flying({ speed: 8, vy: 2 });
  stepFlight(pressed, { descend: true }, DT, { clearance: 0.1 });
  assert.equal(pressed.mode, 'landing');
  assert.deepEqual(pressed.events, ['landed']);

  // But fast flight just above the ground does not land.
  const fast = flying({ speed: 22, vy: 3 });
  stepFlight(fast, { forward: true }, DT, { clearance: 0.1 });
  assert.equal(fast.mode, 'flying');
});

test('stamina regenerates on the ground and exhaustion clears past 25', () => {
  const s = createFlight();
  s.stamina = 50;
  run(s, {}, 1, { clearance: 0 });
  assert.ok(Math.abs(s.stamina - 68) < 0.01, `regen 18/s, got ${s.stamina}`);

  const tired = createFlight();
  tired.stamina = 20;
  tired.exhausted = true;
  // Still exhausted: forward cannot launch it yet.
  stepFlight(tired, { forward: true }, DT, { clearance: 0 });
  assert.equal(tired.mode, 'mounted');
  assert.equal(tired.exhausted, true);
  run(tired, {}, 1, { clearance: 0 });
  assert.ok(tired.stamina > 25);
  assert.equal(tired.exhausted, false);

  // Recovered dragon can take off again.
  stepFlight(tired, { forward: true }, DT, { clearance: 0 });
  assert.equal(tired.mode, 'takeoff');
});

test('regen is capped at max stamina', () => {
  const s = createFlight();
  s.stamina = 99;
  run(s, {}, 2, { clearance: 0 });
  assert.equal(s.stamina, FLIGHT.maxStamina);
});

test('canDismount cases', () => {
  const mounted = createFlight();
  assert.equal(canDismount(mounted, 0), true);
  assert.equal(canDismount(mounted, 50), true, 'mounted always allows dismount');

  const lowSlow = flying({ speed: 7.9 });
  assert.equal(canDismount(lowSlow, 1.19), true);

  const lowFast = flying({ speed: 8 });
  assert.equal(canDismount(lowFast, 0.5), false, 'too fast');

  const highSlow = flying({ speed: 5 });
  assert.equal(canDismount(highSlow, 1.2), false, 'too high');
  assert.equal(canDismount(highSlow, 30), false);

  const landing = flying({ speed: 3 });
  landing.mode = 'landing';
  assert.equal(canDismount(landing, 0), true);
});

test('stall at low speed adds sink and emits stall once on crossing', () => {
  // Holding back keeps speed near minSpeed (6 < 7): a sustained stall.
  const s = flying({ speed: 5 });
  const events = run(s, { back: true }, 1);
  assert.ok(s.speed < 7);
  assert.ok(s.vy < -2.7, `stall sink beyond glide sink, got vy ${s.vy}`);
  assert.equal(events.filter((e) => e === 'stall').length, 1);

  // Recovering speed clears the stall; crossing again re-emits.
  run(s, { forward: true }, 1);
  assert.ok(s.speed >= 7);
  const again = run(s, { back: true }, 2);
  assert.equal(again.filter((e) => e === 'stall').length, 1);
});

test('no stall event while deliberately descending slowly', () => {
  const s = flying({ speed: 5 });
  const events = run(s, { descend: true }, 0.5);
  assert.equal(events.filter((e) => e === 'stall').length, 0);
  assert.ok(s.vy < -4, 'descend dive dominates');
});

test('flap rate reflects effort and phase accumulates', () => {
  const glide = flying({ speed: 11 });
  run(glide, {}, 1);
  assert.ok(Math.abs(glide.flapRate - 0.25) < 0.01, `glide flapRate ${glide.flapRate}`);
  assert.ok(glide.flapPhase > 0.15 && glide.flapPhase < 0.25,
    `phase accumulates through the ramp, got ${glide.flapPhase}`);

  const powered = flying({ speed: 22 });
  run(powered, { forward: true }, 1);
  assert.ok(powered.flapRate > 1.1 && powered.flapRate < 2);
  assert.ok(powered.flapPhase > glide.flapPhase);
  assert.ok(powered.wingOpen > glide.wingOpen - 0.15 && powered.flapAmp > glide.flapAmp);

  const climbing = flying({ speed: 22 });
  run(climbing, { forward: true, ascend: true }, 1);
  assert.ok(climbing.flapRate > powered.flapRate, 'climbing flaps harder');
  assert.ok(climbing.flapAmp > powered.flapAmp, 'climbing strokes deeper');
});
