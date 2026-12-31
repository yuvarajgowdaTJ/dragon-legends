// Natural head-look limits (V8.2 spin fix).
// The head used to track threats/player with up to ~1.7 rad of combined
// neck+look yaw, and when the target passed behind the dragon the desired
// yaw flipped sign, swinging the head right round like a spinning top —
// worst in mounted flight near a boss. These helpers cap the total
// overlay yaw per context, fade tracking out when the target is behind
// (never twist round to follow it), and rate-limit the motion so the
// head can never snap or accumulate rotation.
export const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
export const HEAD_LIMITS = {
  airborne: 0.28,      // flying: head mostly into the flight direction
  mountedGround: 0.55, // gentle glance back at the rider
  idle: 0.75,          // grounded, watching the player
  threat: 0.8,         // grounded warning stare
  moving: 0.4,         // walking/running
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Desired total overlay yaw for a raw relative bearing (already wrapped
// or not). Behind the dragon (|bearing| > ~63deg) tracking fades to 0
// by the time the target is directly behind, instead of clamping at the
// limit and flipping sides.
export function desiredHeadYaw(rawBearing, context = 'idle') {
  const limit = HEAD_LIMITS[context] ?? HEAD_LIMITS.idle;
  const raw = wrapAngle(rawBearing), a = Math.abs(raw);
  const fade = a <= 1.1 ? 1 : clamp((Math.PI - a) / (Math.PI - 1.1), 0, 1);
  return clamp(raw, -limit, limit) * fade * fade;
}
// Move current yaw toward target along the shortest path, at most
// maxRate rad/s, and hard-clamp to the context limit. No accumulation:
// the result is always an absolute, bounded angle.
export function stepHeadYaw(current, target, dt, context = 'idle', maxRate = 1.5) {
  const limit = HEAD_LIMITS[context] ?? HEAD_LIMITS.idle;
  const goal = clamp(wrapAngle(target), -limit, limit);
  const delta = clamp(wrapAngle(goal - current), -maxRate * dt, maxRate * dt);
  // Absolute ceiling only: if context shrinks (takeoff), yaw eases back
  // inside the new limit at maxRate instead of snapping to it.
  return clamp(wrapAngle(current + delta), -0.85, 0.85);
}
export const clampHeadPitch = v => clamp(v, -0.35, 0.35);
export const clampHeadTilt = v => clamp(v, -0.3, 0.3);
// Distribute a total overlay yaw across neck1/neck2/look so the neck
// bends in a smooth curve instead of twisting at one joint.
export function distributeHeadYaw(total) {
  return { neck1: total * 0.22, neck2: total * 0.2, look: total * 0.58 };
}
