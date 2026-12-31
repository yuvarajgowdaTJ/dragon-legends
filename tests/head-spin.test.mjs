import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desiredHeadYaw, stepHeadYaw, distributeHeadYaw, HEAD_LIMITS, wrapAngle }
  from '../src/dragon/headpose.js';

// V8.2 head-spin fix (user video): mounted flight near a boss, Zephyra's
// head twisted round tracking a threat behind her. Desired yaw must cap
// per context, fade out behind, and motion must be rate-limited with no
// accumulation however the bearing moves.
test('desired yaw capped per context and fades behind', () => {
  for (const [ctx, limit] of Object.entries(HEAD_LIMITS)) {
    for (let a = -Math.PI; a <= Math.PI; a += 0.05)
      assert.ok(Math.abs(desiredHeadYaw(a, ctx)) <= limit + 1e-9, `${ctx} ${a}`);
    assert.ok(Math.abs(desiredHeadYaw(Math.PI, ctx)) < 0.01, `${ctx} behind = 0`);
    assert.ok(Math.abs(desiredHeadYaw(-Math.PI, ctx)) < 0.01, `${ctx} behind- = 0`);
  }
  assert.ok(desiredHeadYaw(0.5, 'idle') > 0.4, 'front-side target tracked');
  assert.ok(Math.abs(desiredHeadYaw(2.6, 'threat')) < 0.2, 'rear target mostly ignored');
});

test('no spin: bearing circling the dragon for 60s stays bounded and smooth', () => {
  for (const ctx of Object.keys(HEAD_LIMITS)) {
    let yaw = 0, prev = 0, travel = 0;
    for (let i = 0; i < 3600; i++) {
      const bearing = wrapAngle(i / 60 * 1.2); // target circles her
      yaw = stepHeadYaw(yaw, desiredHeadYaw(bearing, ctx), 1 / 60, ctx);
      assert.ok(Math.abs(yaw) <= HEAD_LIMITS[ctx] + 0.02, `${ctx} bounded ${yaw}`);
      assert.ok(Math.abs(yaw - prev) <= 1.5 / 60 + 1e-9, `${ctx} rate limited`);
      travel += Math.abs(yaw - prev); prev = yaw;
    }
    assert.ok(travel < 40, `${ctx} no continuous rotation, travel=${travel.toFixed(1)}`);
  }
});

test('sign flip behind does not snap across', () => {
  let yaw = 0.7;
  for (let i = 0; i < 120; i++) {
    const next = stepHeadYaw(yaw, desiredHeadYaw(Math.PI - i * 0.001, 'idle'), 1 / 60, 'idle');
    assert.ok(Math.abs(next - yaw) <= 1.5 / 60 + 1e-9);
    yaw = next;
  }
  assert.ok(Math.abs(yaw) < 0.1, `settles forward, got ${yaw}`);
});

test('neck distribution sums to total, each joint small', () => {
  const d = distributeHeadYaw(0.8);
  assert.ok(Math.abs(d.neck1 + d.neck2 + d.look - 0.8) < 1e-9);
  assert.ok(Math.max(d.neck1, d.neck2, d.look) < 0.5);
});
