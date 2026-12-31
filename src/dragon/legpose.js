// Airborne leg pose enforcement.
//
// Flight clips tuck Zephyra's legs (see flightLegs in anims.js), but the
// V6 ability clips (breath / wingblast / shield / roar) leave every leg
// bone at its standing rest pose (rotation 0) — correct on the ground,
// wrong in the air: straight dangling legs that swing/spin around as she
// banks through turns. This overlay blends the leg bones from whatever
// the current clip produced toward the tucked flight pose, so legs stay
// streamlined in flight no matter which clip owns the body, and only
// reach down (reach -> 1) on final approach / hover.
//
// blend: 0 = leave clip pose, 1 = full flight pose. Callers use ~0.65 so
// clip transitions stay smooth while the tuck always wins.
export function applyFlightLegs(bones, reach = 0, sway = 0, blend = 0.65) {
  const r = Math.max(0, Math.min(1, reach));
  const target = {
    fu: 0.72 - 1.25 * r + sway,
    fl: 0.95 + 0.15 * r,
    ff: 0.35 - 0.85 * r,
    hu: 0.82 - 1.35 * r + sway * 0.8,
    hl: 0.32 + 0.65 * r,
    hf: 0.55 - 1.05 * r,
  };
  for (const n of ['L', 'R']) {
    for (const k of ['fu', 'fl', 'ff', 'hu', 'hl', 'hf']) {
      const bone = bones[k + n];
      if (!bone) continue;
      const x = bone.rotation.x + (target[k] - bone.rotation.x) * blend;
      bone.rotation.set(x, 0, 0); // no yaw/roll on leg joints in flight
    }
  }
  return target;
}
