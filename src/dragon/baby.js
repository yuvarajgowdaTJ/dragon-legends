import * as THREE from 'three';

// Baby dragon companion: deliberately NOT a scaled-down adult.
// Oversized round head (wider than the body), huge eyes, chubby low belly,
// stubby legs, nub horns and small flutter wings. ~1.1 units tall,
// root origin on the ground under the feet, facing +Z.
//
//   const baby = createBabyDragon({ body: '#35b8a6' });
//   scene.add(baby.root);
//   baby.animate(dt, t, { speed, following, excited, lookYaw });
//   baby.setPalette({ accent: '#ff8a5c' });   // partial updates OK

const DEFAULTS = { body: '#35b8a6', belly: '#fff0c8', accent: '#ff8a5c', wing: '#b79ced' };
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

export function createBabyDragon(palette = {}) {
  const pal = { ...DEFAULTS, ...palette };

  // --- materials (kept by role so setPalette can recolor live) ---
  const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, ...opts });
  const mats = {
    body:     std(pal.body, { roughness: 0.55 }),
    bodyDark: std(pal.body, { roughness: 0.6, flatShading: true }),
    belly:    std(pal.belly, { roughness: 0.8 }),
    bellyLine: std(pal.belly, { roughness: 0.85 }),
    accent:   std(pal.accent, { roughness: 0.5, flatShading: true }),
    wing:     std(pal.wing, { roughness: 0.55, flatShading: true, side: THREE.DoubleSide, transparent: true, opacity: 0.94 }),
    wingBone: std(pal.wing, { roughness: 0.6, flatShading: true }),
    blush:    std('#ff9db4', { roughness: 0.9, emissive: '#ff7d9c', emissiveIntensity: 0.25 }),
    eyeWhite: std('#ffffff', { roughness: 0.18 }),
    iris:     std('#1d5c57', { roughness: 0.15 }),
    pupil:    std('#14101c', { roughness: 0.2 }),
    glint:    std('#ffffff', { roughness: 0.1, emissive: '#ffffff', emissiveIntensity: 0.9 }),
    fang:     std('#fffaf0', { roughness: 0.35, flatShading: true }),
    nose:     std('#274b4a', { roughness: 0.45 }),
    mouth:    std('#7a3b4f', { roughness: 0.6 }),
    tongue:   std('#ff8fab', { roughness: 0.55 }),
    lid:      std(pal.body, { roughness: 0.6 }),
  };
  function applyPalette() {
    const c = new THREE.Color();
    mats.body.color.set(pal.body);
    mats.lid.color.set(pal.body);
    mats.bodyDark.color.set(pal.body).multiplyScalar(0.78);
    mats.belly.color.set(pal.belly);
    mats.bellyLine.color.set(pal.belly).multiplyScalar(0.82);
    mats.accent.color.set(pal.accent);
    mats.wing.color.set(pal.wing);
    mats.wingBone.color.set(pal.wing).multiplyScalar(0.72);
    // Iris takes a deepened tint of the body colour so it matches any palette.
    mats.iris.color.copy(c.set(pal.body)).multiplyScalar(0.42);
  }
  applyPalette();

  // --- small build helpers ---
  function add(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }
  const ball = (parent, mat, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 24) => {
    const m = add(parent, new THREE.SphereGeometry(r, seg, Math.max(10, seg * 3 / 4 | 0)), mat, x, y, z);
    m.scale.set(sx, sy, sz);
    return m;
  };
  const cone = (parent, mat, r, h, x, y, z, seg = 10) =>
    add(parent, new THREE.ConeGeometry(r, h, seg), mat, x, y, z);
  function tube(parent, mat, pts, r, seg = 12) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    return add(parent, new THREE.TubeGeometry(curve, seg, r, 7), mat);
  }
  const group = (parent, name, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  const root = new THREE.Group();
  root.name = 'babyDragon';
  // Everything hangs off `rig` so bob/hop/squash never move the root origin.
  const rig = group(root, 'rig');

  // ================= body: chubby pear, belly hung low =================
  const body = group(rig, 'body', 0, 0.42, 0);
  const profile = [
    [0.012, -0.30], [0.17, -0.28], [0.27, -0.18], [0.305, -0.04],
    [0.29, 0.10], [0.23, 0.22], [0.14, 0.31], [0.012, 0.35],
  ].map(p => new THREE.Vector2(p[0], p[1]));
  const torso = add(body, new THREE.LatheGeometry(profile, 28), mats.body);
  torso.scale.set(1, 1, 1.12);              // a little longer than wide
  torso.receiveShadow = true;
  ball(rig, mats.body, 0.19, 0, 0.62, 0.10, 1, 0.9, 1);   // neck blob into the head

  const belly = ball(body, mats.belly, 0.24, 0, -0.05, 0.185, 0.78, 1.08, 0.62);
  belly.receiveShadow = true;
  // Soft belly ridges.
  [[0.10, 0.315, 0.125], [-0.03, 0.335, 0.145], [-0.16, 0.315, 0.13]].forEach(([y, z, r]) => {
    const ridge = add(body, new THREE.TorusGeometry(r, 0.009, 6, 24, Math.PI), mats.bellyLine, 0, y, z);
    ridge.rotation.z = Math.PI;            // lower arc, hugging the belly
    ridge.scale.set(1, 0.55, 1);
  });
  // Tiny back spikes, shrinking toward the tail.
  [[0.30, -0.10, 0.075], [0.24, -0.22, 0.065], [0.14, -0.30, 0.055]].forEach(([y, z, h]) => {
    const s = cone(body, mats.accent, h * 0.55, h * 1.7, 0, y, z, 8);
    s.rotation.x = -0.55;                  // swept back
    s.scale.z = 0.55;
  });

  // ================= head: oversized, round, wider than body =================
  const head = group(rig, 'head', 0, 0.68, 0.14);
  const skull = ball(head, mats.body, 0.32, 0, 0.09, 0, 1, 0.9, 0.95, 32);
  skull.receiveShadow = true;
  ball(head, mats.body, 0.16, 0, -0.06, 0.23, 1.18, 0.72, 0.8);        // short muzzle
  ball(head, mats.belly, 0.115, 0, -0.115, 0.25, 1.05, 0.55, 0.7);     // pale chin/jaw

  // Nostrils, smile, tiny fangs, tongue tip.
  for (const s of [1, -1]) ball(head, mats.nose, 0.016, 0.048 * s, -0.012, 0.345, 1, 0.8, 0.5, 10);
  const mouth = add(head, new THREE.TorusGeometry(0.058, 0.0085, 6, 20, Math.PI), mats.mouth, 0, -0.095, 0.352);
  mouth.rotation.z = Math.PI;              // smile arc
  mouth.scale.set(1.25, 0.8, 1);
  const tongue = ball(head, mats.tongue, 0.032, 0, -0.148, 0.335, 1.15, 0.42, 0.7, 14);
  for (const s of [1, -1]) {
    const fang = cone(head, mats.fang, 0.017, 0.06, 0.072 * s, -0.135, 0.335, 8);
    fang.rotation.x = Math.PI;             // point down
    fang.rotation.z = 0.12 * s;
  }

  // Cheek blush.
  for (const s of [1, -1]) {
    const cheek = ball(head, mats.blush, 0.062, 0.235 * s, -0.03, 0.205, 1, 0.62, 0.38, 16);
    cheek.rotation.y = 0.65 * s;
    cheek.castShadow = false;
  }

  // Nub horns (rounded lathe, barely there), ear fins, centre crest.
  const nubProfile = [[0.012, 0], [0.052, 0.01], [0.045, 0.06], [0.026, 0.105], [0.004, 0.135]]
    .map(p => new THREE.Vector2(p[0], p[1]));
  for (const s of [1, -1]) {
    const horn = add(head, new THREE.LatheGeometry(nubProfile, 12), mats.accent, 0.155 * s, 0.30, -0.05);
    horn.rotation.set(-0.38, 0, -0.34 * s);
    const ear = cone(head, mats.accent, 0.085, 0.19, 0.315 * s, 0.13, -0.03, 10);
    ear.rotation.z = -1.85 * s;            // flop out and slightly down
    ear.scale.set(1, 1, 0.42);
    ball(head, mats.wing, 0.05, 0.325 * s, 0.115, 0.005, 0.55, 1, 0.3, 12).rotation.z = -0.5 * s;
  }
  [[0.375, 0.06, 0.07], [0.36, -0.06, 0.06], [0.315, -0.17, 0.05]].forEach(([y, z, h]) => {
    const s = cone(head, mats.accent, h * 0.55, h * 1.8, 0, y, z, 8);
    s.rotation.x = -0.5;
    s.scale.z = 0.55;
  });

  // Huge eyes: white, iris, pupil, two glints, lid line for blinking.
  function makeEye(s, name) {
    const eye = group(head, name, 0.145 * s, 0.20, 0.225);
    eye.rotation.y = 0.22 * s;
    ball(eye, mats.eyeWhite, 0.098, 0, 0, 0, 0.92, 1.08, 0.55, 24);
    ball(eye, mats.iris, 0.062, 0, -0.004, 0.038, 0.95, 1.05, 0.45, 20);
    ball(eye, mats.pupil, 0.036, 0, -0.004, 0.062, 0.9, 1.1, 0.4, 16);
    const g1 = ball(eye, mats.glint, 0.021, 0.026 * s, 0.038, 0.082, 1, 1, 0.4, 10);
    const g2 = ball(eye, mats.glint, 0.011, -0.02 * s, -0.03, 0.082, 1, 1, 0.4, 10);
    g1.castShadow = g2.castShadow = false;
    // Upper lid line; slides down as the eye scales shut.
    const lid = add(eye, new THREE.TorusGeometry(0.093, 0.014, 6, 20, Math.PI), mats.lid, 0, 0.012, 0.045);
    lid.scale.set(0.95, 1.1, 1);
    eye.userData.lid = lid;
    return eye;
  }
  const eyeL = makeEye(1, 'eyeL');
  const eyeR = makeEye(-1, 'eyeR');

  // ================= stubby legs =================
  function makeLeg(name, x, z, back) {
    const leg = group(rig, name, x, 0.24, z);
    if (back) ball(leg, mats.body, 0.115, 0, -0.07, -0.02, 0.9, 1.1, 1.15, 18);  // chubby thigh
    const shin = add(leg, new THREE.CapsuleGeometry(back ? 0.078 : 0.072, 0.07, 4, 12), mats.body, 0, -0.11, 0.005);
    shin.scale.z = 1.05;
    ball(leg, mats.body, 0.085, 0, -0.188, 0.035, 1, 0.60, 1.3, 18);             // foot, sole at y=0
    for (const dx of [-0.048, 0, 0.048]) {                                       // toe beans + nub claws
      ball(leg, mats.belly, 0.026, dx, -0.205, 0.125, 1, 0.75, 1, 10);
      const claw = cone(leg, mats.fang, 0.013, 0.04, dx, -0.20, 0.155, 7);
      claw.rotation.x = Math.PI / 2 + 0.35;
    }
    return leg;
  }
  const legFL = makeLeg('legFL', 0.175, 0.17, false);
  const legFR = makeLeg('legFR', -0.175, 0.17, false);
  const legBL = makeLeg('legBL', 0.185, -0.19, true);
  const legBR = makeLeg('legBR', -0.185, -0.19, true);
  const legs = [
    { leg: legFL, phase: 0 }, { leg: legBR, phase: 0 },
    { leg: legFR, phase: Math.PI }, { leg: legBL, phase: Math.PI },
  ];

  // ================= small flutter wings (scalloped membrane) =================
  function makeWing(s, name) {
    const wing = group(rig, name, 0.19 * s, 0.60, -0.12);
    // Membrane outline in local XY (x = outward, y = up), scalloped trailing edge.
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.02);
    shape.quadraticCurveTo(0.14 * s, 0.20, 0.315 * s, 0.26);          // leading edge to tip
    shape.quadraticCurveTo(0.25 * s, 0.12, 0.30 * s, 0.045);          // scallop 1
    shape.quadraticCurveTo(0.20 * s, 0.02, 0.225 * s, -0.085);        // scallop 2
    shape.quadraticCurveTo(0.13 * s, -0.06, 0.10 * s, -0.135);        // scallop 3
    shape.quadraticCurveTo(0.03 * s, -0.07, 0, 0.02);
    add(wing, new THREE.ShapeGeometry(shape, 10), mats.wing);
    // Finger struts over the membrane.
    tube(wing, mats.wingBone, [[0, 0.02, 0.004], [0.15 * s, 0.185, 0.004], [0.315 * s, 0.26, 0.004]], 0.017);
    tube(wing, mats.wingBone, [[0, 0.01, 0.004], [0.16 * s, 0.07, 0.004], [0.30 * s, 0.045, 0.004]], 0.010);
    tube(wing, mats.wingBone, [[0, 0, 0.004], [0.12 * s, -0.03, 0.004], [0.225 * s, -0.085, 0.004]], 0.010);
    ball(wing, mats.body, 0.045, 0, 0.01, 0, 1, 1, 1, 12);            // shoulder knob
    const claw = cone(wing, mats.fang, 0.014, 0.05, 0.325 * s, 0.275, 0, 7);
    claw.rotation.z = -0.9 * s;
    wing.rotation.y = 0.5 * s;             // swept back at rest (animated in animate)
    return wing;
  }
  const wingL = makeWing(1, 'wingL');
  const wingR = makeWing(-1, 'wingR');

  // ================= short tail with tuft =================
  const tail = group(rig, 'tail', 0, 0.40, -0.28);
  [[0.105, -0.03, -0.02], [0.09, -0.05, -0.13], [0.072, -0.02, -0.23], [0.055, 0.045, -0.315]]
    .forEach(([r, y, z]) => ball(tail, mats.body, r, 0, y, z, 0.95, 0.9, 1.35, 16));
  const tuft = group(tail, 'tuft', 0, 0.085, -0.36);
  for (const [rz, len] of [[0, 0.17], [0.65, 0.13], [-0.65, 0.13]]) {
    const leaf = cone(tuft, mats.accent, 0.05, len, 0, 0.02, -0.03, 8);
    leaf.rotation.set(-1.15, 0, rz);       // fan back and up like a little flame
    leaf.scale.z = 0.45;
  }
  ball(tuft, mats.accent, 0.045, 0, 0.01, 0, 1, 1, 1, 12);

  // ================= animation =================
  let time = 0, walkPhase = 0;
  let speedS = 0, excitedS = 0, lookS = 0, flutterS = 0;

  function animate(dt = 0.016, t, state = {}) {
    dt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.05);
    time = Number.isFinite(t) ? t : time + dt;
    const speed = Math.max(0, state.speed || 0);
    const excited = clamp(state.excited || 0, 0, 1);
    const lookYaw = clamp(state.lookYaw || 0, -0.95, 0.95);

    // Smooth inputs so state changes never pop.
    const k = 1 - Math.exp(-dt * 7), kFast = 1 - Math.exp(-dt * 12);
    speedS = lerp(speedS, speed, kFast);
    excitedS = lerp(excitedS, excited, k);
    lookS = lerp(lookS, lookYaw, kFast);

    const move = clamp(speedS / 2.0, 0, 1);                    // 0 idle .. 1 brisk trot
    walkPhase += dt * (2.2 + speedS * 4.6) * (speedS > 0.03 ? 1 : 0);
    const wp = walkPhase;
    const breathe = Math.sin(time * 2.3);
    const hopAmt = smooth(0.62, 0.95, excitedS);

    // Hop: airborne stretch, landing squash (rig scales from the ground).
    let hopY = 0, squashY = 1, squashXZ = 1;
    if (hopAmt > 0.001) {
      const ph = (time * 2.1) % 1;
      const air = Math.sin(ph * Math.PI);
      hopY = hopAmt * 0.17 * Math.pow(air, 1.25);
      const land = Math.pow(1 - air, 3);
      squashY = 1 + hopAmt * (0.07 * air - 0.15 * land);
      squashXZ = 1 + hopAmt * (0.09 * land - 0.03 * air);
    }

    // Body bob (twice per stride) + breathing + hop, all on the rig.
    const bob = Math.abs(Math.sin(wp)) * 0.038 * move;
    rig.position.y = bob + hopY + breathe * 0.004 * (1 - move);
    rig.scale.set(squashXZ, squashY, squashXZ);
    rig.rotation.x = 0.05 * move + Math.sin(wp * 2) * 0.02 * move - hopAmt * 0.05;
    rig.rotation.z = Math.sin(wp) * 0.035 * move;             // waddle roll

    // Breathing chest / belly.
    const br = 1 + breathe * 0.018 * (1 - move * 0.6) + excitedS * 0.01 * Math.sin(time * 6);
    body.scale.set(br, 1 + breathe * 0.008, br);
    belly.scale.set(0.78 * (1 + (br - 1) * 1.6), 1.08, 0.62 * (1 + (br - 1) * 1.6));

    // Head: idle tilt/sway, look direction, counter-bob while walking.
    head.rotation.y = lookS + Math.sin(time * 0.7) * 0.09 * (1 - move) * (1 - Math.abs(lookS));
    head.rotation.z = Math.sin(time * 0.9) * 0.07 * (1 - move) + excitedS * Math.sin(time * 3.1) * 0.05
      + Math.sin(wp) * 0.03 * move;
    head.rotation.x = -0.04 + Math.sin(time * 1.15) * 0.045 * (1 - move)
      - Math.sin(wp * 2) * 0.05 * move - excitedS * 0.08;
    head.position.y = 0.68 + breathe * 0.006 - bob * 0.35 + hopY * 0.1;
    tongue.scale.set(1.15, 0.42 + excitedS * 0.5, 0.7 + excitedS * 0.35);

    // Blink (occasional double-blink), eyes widen when excited, pupils track lookYaw.
    const cyc = time % 3.9;
    const blinkPulse = c => (c < 0.24 ? Math.sin(c / 0.24 * Math.PI) : 0);
    const blink = Math.max(blinkPulse(cyc), (time % 11.7) < 3.9 ? blinkPulse((time % 11.7) - 0.34) : 0);
    const eyeOpen = Math.max(0.07, 1 - blink * 0.96) * (1 + excitedS * 0.1);
    for (const [eye, s] of [[eyeL, 1], [eyeR, -1]]) {
      eye.scale.set(1 + excitedS * 0.06, eyeOpen, 1);
      eye.rotation.y = 0.22 * s + lookS * 0.38;
      eye.userData.lid.position.y = 0.012 - blink * 0.075;
      eye.userData.lid.scale.y = 1.1 + blink * 0.5;
    }

    // Legs: diagonal pairs, swing + lift scaled by speed; dangle during hops.
    const swing = 0.68 * move * (1 - hopAmt * 0.45);
    for (const { leg, phase } of legs) {
      const a = wp + phase;
      leg.rotation.x = Math.sin(a) * swing + hopAmt * 0.35 * Math.sin(time * 13.2 + phase);
      leg.position.y = 0.24 + Math.max(0, Math.cos(a)) * 0.045 * move;
    }

    // Wings: droop at rest, flutter when excited or following fast.
    const wantFlutter = Math.max(excitedS, state.following ? clamp((speedS - 1.1) / 1.8, 0, 1) : 0,
      clamp((speedS - 2.4) / 2, 0, 1));
    flutterS = lerp(flutterS, wantFlutter, kFast);
    const flap = Math.sin(time * (10 + flutterS * 22)) * (0.06 + flutterS * 0.62);
    const raise = -0.16 + flutterS * 0.55 + move * 0.08 + breathe * 0.02;
    wingL.rotation.z = raise + flap;
    wingR.rotation.z = -(raise + flap);
    const sweep = 0.52 - flutterS * 0.34;                      // open out as they flutter
    wingL.rotation.y = sweep;
    wingR.rotation.y = -sweep;

    // Tail wag: lazy idle, frantic when excited, streaming when moving.
    tail.rotation.y = Math.sin(time * (2.2 + excitedS * 7 + move * 2.5)) * (0.16 + excitedS * 0.34 + move * 0.1);
    tail.rotation.x = -0.08 - excitedS * 0.3 + Math.sin(time * 2.3 - 0.8) * 0.05 - move * 0.12;
    tuft.rotation.y = Math.sin(time * (2.2 + excitedS * 7) - 0.9) * (0.2 + excitedS * 0.3);
  }

  function setPalette(next = {}) {
    Object.assign(pal, next);
    applyPalette();
  }

  function dispose() {
    root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    Object.values(mats).forEach(m => m.dispose());
  }

  animate(0.016, 0, {});   // settle into the idle pose immediately

  return {
    root,
    parts: { head, wingL, wingR, legFL, legFR, legBL, legBR, tail, eyeL, eyeR, body },
    setPalette,
    animate,
    dispose,
  };
}

export default createBabyDragon;
