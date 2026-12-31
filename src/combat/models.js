import * as THREE from 'three';

// Procedural enemy models for combat. Forward is +Z, feet rest at y=0
// (shade/boss hover is baked into the rig, so place root on the ground).
//
//   const enemy = createEnemyModel('wolf'); // wolf|goblin|guardian|shade|boss
//   scene.add(enemy.root);
//   enemy.animate(dt, t, { mode, speed, attackT, hpFrac });
//     mode: 'idle'|'patrol'|'chase'|'windup'|'attack'|'defeated'
//     speed: m/s (drives leg/wing cycle), attackT: 0..1 windup/attack
//     progress, hpFrac: 0..1 (low hp droops posture, flares runes/eyes).
//   enemy.flash();          // brief white emissive hit-flash
//   enemy.setDissolve(k);   // 0 solid .. 1 faded out, risen and shrunk
//   enemy.dispose();        // frees this instance's geometries/materials
//   enemy.height, enemy.radius  // collision / health-bar sizing hints
//
// Each model is built from a small per-instance cache of unit geometries
// (scaled per part) and shared materials, so a model is a few dozen draw
// calls with no per-frame allocation. All materials are transparent-capable
// so dissolve/flash/telegraph glow can be driven through opacity+emissive.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const lerp = THREE.MathUtils.lerp;
const META = {
  wolf:     { height: 1.35, radius: 0.80, glow: '#ffb31f', lunge: 1.15, bob: 0.045, lean: 0.16 },
  goblin:   { height: 1.32, radius: 0.45, glow: '#ffe14d', lunge: 0.85, bob: 0.055, lean: 0.30 },
  guardian: { height: 2.72, radius: 1.00, glow: '#37e0ff', lunge: 0.70, bob: 0.030, lean: 0.10 },
  shade:    { height: 2.05, radius: 0.65, glow: '#7df9ff', lunge: 1.30, bob: 0.090, lean: 0.22 },
  boss:     { height: 3.72, radius: 1.40, glow: '#ff7a1a', lunge: 1.00, bob: 0.040, lean: 0.12 },
};
const UP = new THREE.Vector3(0, 1, 0);

export function createEnemyModel(kind) {
  const meta = META[kind];
  if (!meta) throw new Error(`createEnemyModel: unknown kind "${kind}"`);
  const root = new THREE.Group();
  root.name = `enemy-${kind}`;
  const rig = new THREE.Group();          // animated inner group; root is caller's
  root.add(rig);

  // ---- per-instance geometry / material caches ---------------------------
  const geoCache = new Map(), matCache = new Map(), matRecords = [];
  function geo(key) {
    let g = geoCache.get(key);
    if (g) return g;
    switch (key) {
      case 'sphere': g = new THREE.SphereGeometry(1, 20, 14); break;
      case 'sphereLow': g = new THREE.SphereGeometry(1, 10, 8); break;
      case 'cone': g = new THREE.ConeGeometry(1, 1, 14); break;      // apex +Y
      case 'coneLow': g = new THREE.ConeGeometry(1, 1, 7); break;
      case 'cyl': g = new THREE.CylinderGeometry(0.68, 1, 1, 14); break; // tapered
      case 'cylStraight': g = new THREE.CylinderGeometry(1, 1, 1, 14); break;
      case 'cyl6': g = new THREE.CylinderGeometry(0.82, 1, 1, 6); break;
      case 'box': g = new THREE.BoxGeometry(1, 1, 1); break;
      case 'rock': g = new THREE.IcosahedronGeometry(1, 1); break;
      case 'rockLow': g = new THREE.IcosahedronGeometry(1, 0); break;
      case 'dodeca': g = new THREE.DodecahedronGeometry(1, 0); break;
      case 'octa': g = new THREE.OctahedronGeometry(1, 0); break;
      case 'tetra': g = new THREE.TetrahedronGeometry(1, 0); break;
      case 'torus': g = new THREE.TorusGeometry(1, 0.16, 10, 28); break;
      case 'wing': {  // scalloped bat/dragon membrane, root at origin, tip +X
        const s = new THREE.Shape();
        s.moveTo(0, 0.16);
        s.quadraticCurveTo(0.48, 0.58, 1.06, 0.50);
        s.quadraticCurveTo(0.84, 0.20, 0.68, 0.30);
        s.quadraticCurveTo(0.58, 0.00, 0.42, 0.10);
        s.quadraticCurveTo(0.34, -0.20, 0.16, -0.04);
        s.quadraticCurveTo(0.05, -0.30, 0, -0.38);
        s.closePath();
        g = new THREE.ShapeGeometry(s, 10);
        break;
      }
      case 'blade': { // dagger blade, base at origin, tip +Y
        const s = new THREE.Shape();
        s.moveTo(-0.09, 0); s.lineTo(0.09, 0); s.lineTo(0.045, 0.72);
        s.lineTo(0, 1); s.lineTo(-0.045, 0.72); s.closePath();
        g = new THREE.ShapeGeometry(s);
        break;
      }
      default: throw new Error(`models: unknown geometry "${key}"`);
    }
    geoCache.set(key, g);
    return g;
  }
  // mat(key, colour, opts) — opts: rough, metal, emissive, ei (emissive
  // intensity; >0 marks an "accent" that flares on windup), flat, opacity,
  // double (DoubleSide). Cached by key within this model instance.
  function mat(key, color, o = {}) {
    let rec = matCache.get(key);
    if (rec) return rec.m;
    const m = new THREE.MeshStandardMaterial({
      color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0,
      emissive: o.emissive ?? '#000000', emissiveIntensity: o.ei ?? 0,
      flatShading: !!o.flat, transparent: true, opacity: o.opacity ?? 1,
      side: o.double ? THREE.DoubleSide : THREE.FrontSide,
    });
    rec = { m, baseOpacity: o.opacity ?? 1, baseEmissive: new THREE.Color(o.emissive ?? '#000000'),
            baseEI: o.ei ?? 0, accent: (o.ei ?? 0) > 0 };
    matCache.set(key, rec);
    matRecords.push(rec);
    return m;
  }

  // ---- build helpers ------------------------------------------------------
  function grp(parent, x = 0, y = 0, z = 0) {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g;
  }
  // add(parent, geoKey, material, [x,y,z], [sx,sy,sz], [rx,ry,rz])
  function add(parent, g, m, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) {
    const mesh = new THREE.Mesh(geo(g), m);
    mesh.position.set(p[0], p[1], p[2]);
    mesh.scale.set(s[0], s[1], s[2]);
    mesh.rotation.set(r[0], r[1], r[2]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const _dir = new THREE.Vector3(), _mid = new THREE.Vector3();
  // Tapered segment (limb bone, strut, tail link) between two local points.
  function seg(parent, m, a, b, r, g = 'cyl') {
    _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _dir.length() || 0.001;
    _mid.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    const mesh = add(parent, g, m, [_mid.x, _mid.y, _mid.z], [r, len, r]);
    mesh.quaternion.setFromUnitVectors(UP, _dir.normalize());
    return mesh;
  }
  // Cone spike/fang/claw/horn from base point a to tip point b.
  function spike(parent, m, a, b, r) { return seg(parent, m, a, b, r, 'cone'); }
  // Two-joint limb hanging from a pivot: returns {root, joint, end, side, phase}.
  // root.rotation.x swings it, joint.rotation.x bends it, end is the hand/foot.
  function limb(parent, x, y, z, lenU, lenL, rU, rL, mU, mL, phase = 0) {
    const rootG = grp(parent, x, y, z);
    add(rootG, 'sphere', mU, [0, 0, 0], [rU * 1.15, rU * 1.15, rU * 1.15]); // joint ball
    add(rootG, 'cyl', mU, [0, -lenU / 2, 0], [rU, lenU, rU]);
    const joint = grp(rootG, 0, -lenU, 0);
    add(joint, 'sphere', mL, [0, 0, 0], [rL * 1.1, rL * 1.1, rL * 1.1]);
    add(joint, 'cyl', mL, [0, -lenL / 2, 0], [rL, lenL, rL]);
    const end = grp(joint, 0, -lenL, 0);
    return { root: rootG, joint, end, side: Math.sign(x) || 1, phase, baseX: 0, baseZ: 0 };
  }
  function clawHand(end, m, s = 1, n = 3, spread = 0.09) {
    add(end, 'sphere', m, [0, -0.03 * s, 0.02 * s], [0.09 * s, 0.11 * s, 0.10 * s]);
    for (let i = 0; i < n; i++) {
      const dx = (i - (n - 1) / 2) * spread * s;
      spike(end, m, [dx, -0.08 * s, 0.05 * s], [dx * 1.7, -0.30 * s, 0.16 * s], 0.028 * s);
    }
  }
  function fist(end, m, s = 1) {
    add(end, 'dodeca', m, [0, -0.10 * s, 0.03 * s], [0.24 * s, 0.26 * s, 0.26 * s], [0.4, 0.3, 0.2]);
    for (let i = 0; i < 4; i++) { // knuckle row + curled fingers
      const dx = (i - 1.5) * 0.11 * s;
      add(end, 'sphereLow', m, [dx, -0.16 * s, 0.20 * s], [0.065 * s, 0.065 * s, 0.065 * s]);
      add(end, 'box', m, [dx, -0.28 * s, 0.12 * s], [0.09 * s, 0.16 * s, 0.10 * s], [0.7, 0, 0]);
    }
    add(end, 'box', m, [0.20 * s, -0.18 * s, 0.10 * s], [0.09 * s, 0.18 * s, 0.10 * s], [0.4, 0, -0.5]); // thumb
  }
  function paw(end, m, clawMat, s = 1) {
    add(end, 'sphere', m, [0, -0.02 * s, 0.07 * s], [0.11 * s, 0.07 * s, 0.15 * s]);
    for (let i = 0; i < 3; i++) {
      const dx = (i - 1) * 0.075 * s;
      spike(end, clawMat, [dx, -0.04 * s, 0.18 * s], [dx * 1.3, -0.09 * s, 0.30 * s], 0.022 * s);
    }
  }
  // Glowing eye pair on a head group (eyes face +Z).
  function eyes(head, x, y, z, r, m, pupilMat = null) {
    for (const s of [1, -1]) {
      add(head, 'sphere', m, [x * s, y, z], [r, r * 1.2, r * 0.55]);
      if (pupilMat) add(head, 'sphere', pupilMat, [x * s, y, z + r * 0.42], [r * 0.32, r * 0.85, r * 0.3]);
    }
  }
  function fangs(parent, m, x, y, z, len, r, down = true) {
    for (const s of [1, -1])
      spike(parent, m, [x * s, y, z], [x * s * 1.05, y + (down ? -len : len), z + 0.02], r);
  }
  // Glowing rune: ring + spokes + core crystal, facing +Z.
  function rune(parent, m, x, y, z, s = 1) {
    const g = grp(parent, x, y, z);
    add(g, 'torus', m, [0, 0, 0], [0.16 * s, 0.16 * s, 0.16 * s]);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.4;
      add(g, 'box', m, [Math.cos(a) * 0.16 * s, Math.sin(a) * 0.16 * s, 0],
          [0.035 * s, 0.11 * s, 0.03 * s], [0, 0, a + Math.PI / 2]);
    }
    add(g, 'octa', m, [0, 0, 0.02 * s], [0.07 * s, 0.11 * s, 0.05 * s]);
    return g;
  }
  // Bat/dragon wing on a shoulder pivot; flap via pivot.rotation.z * side.
  function wing(parent, side, x, y, z, s, membrane, bone) {
    const pivot = grp(parent, x, y, z);
    const inner = grp(pivot); inner.scale.x = side;   // mirror for left wing
    const mem = add(inner, 'wing', membrane, [0, 0, 0], [s, s, 1]);
    mem.castShadow = true;
    seg(inner, bone, [0, 0.14 * s, 0.01], [1.04 * s, 0.50 * s, 0.01], 0.045 * s);   // leading edge
    seg(inner, bone, [0.02 * s, 0.05 * s, 0.01], [0.68 * s, 0.29 * s, 0.01], 0.026 * s);
    seg(inner, bone, [0.02 * s, -0.02 * s, 0.01], [0.42 * s, 0.09 * s, 0.01], 0.022 * s);
    seg(inner, bone, [0.01 * s, -0.10 * s, 0.01], [0.16 * s, -0.05 * s, 0.01], 0.018 * s);
    spike(inner, bone, [0.46 * s, 0.50 * s, 0.01], [0.56 * s, 0.68 * s, 0.06 * s], 0.035 * s); // wing claw
    add(inner, 'sphere', bone, [0, 0.08 * s, 0], [0.09 * s, 0.11 * s, 0.09 * s]);
    return { pivot, side };
  }

  // Rig references filled in by the per-kind builders below.
  const R = { legs: [], arms: [], wings: [], tail: [], ears: [],
              head: null, jaw: null, chest: null, chestBase: null, weapon: null };

  // ---- wolf: slate spirit-wolf, amber eyes, cyan flank runes -------------
  function buildWolf() {
    const fur = mat('fur', '#4d5a6e', { rough: 0.95 });
    const furDark = mat('furDark', '#323d4f', { rough: 0.95 });
    const cream = mat('cream', '#d9cdb4', { rough: 0.95 });
    const bone = mat('bone', '#efe6d0', { rough: 0.6 });
    const nose = mat('nose', '#1c1a24', { rough: 0.35 });
    const eyeM = mat('eye', '#ffb31f', { emissive: '#ff9a00', ei: 1.6, rough: 0.3 });
    const runeM = mat('rune', '#37e0ff', { emissive: '#18c8ee', ei: 1.1, rough: 0.4 });
    const body = grp(rig, 0, 0.74, -0.05);
    R.chest = add(body, 'sphere', fur, [0, 0.02, 0.34], [0.34, 0.36, 0.42]);       // chest
    add(body, 'sphere', fur, [0, 0, -0.18], [0.32, 0.33, 0.48]);                   // barrel
    add(body, 'sphere', furDark, [0, 0.05, -0.62], [0.30, 0.32, 0.34]);            // hips
    add(body, 'sphere', cream, [0, -0.20, 0.18], [0.27, 0.24, 0.55]);              // belly
    add(body, 'sphere', cream, [0, -0.10, 0.62], [0.24, 0.30, 0.24]);              // chest ruff
    seg(body, fur, [0, 0.10, 0.55], [0, 0.30, 0.88], 0.24);                        // neck
    for (let i = 0; i < 6; i++) { // mane / hackle spikes down the spine
      const z = 0.62 - i * 0.24, h = 0.30 - Math.abs(i - 1.5) * 0.035;
      spike(body, furDark, [0, 0.30, z], [0, 0.30 + h, z - 0.16], 0.09);
    }
    for (const s of [1, -1]) { // glowing flank rune stripes
      for (let i = 0; i < 3; i++)
        add(body, 'box', runeM, [0.325 * s, 0.10 - i * 0.13, 0.05 - i * 0.10],
            [0.02, 0.045, 0.30 - i * 0.05], [0.35, 0, 0.2 * s]);
      add(body, 'octa', runeM, [0.33 * s, 0.22, 0.30], [0.03, 0.07, 0.05]);
    }
    const head = grp(body, 0, 0.36, 0.95); R.head = head;
    add(head, 'sphere', fur, [0, 0.02, 0], [0.23, 0.22, 0.26]);                    // skull
    add(head, 'sphere', cream, [0, -0.10, 0.10], [0.18, 0.15, 0.20]);              // cheeks
    seg(head, fur, [0, -0.02, 0.14], [0, -0.05, 0.44], 0.135);                     // snout bridge
    add(head, 'box', cream, [0, -0.09, 0.34], [0.17, 0.13, 0.30], [0.08, 0, 0]);   // muzzle
    add(head, 'sphere', nose, [0, -0.03, 0.50], [0.075, 0.06, 0.07]);              // nose
    for (const s of [1, -1]) {
      add(head, 'box', furDark, [0.13 * s, 0.14, 0.16], [0.13, 0.05, 0.16], [0.3, 0.25 * s, -0.35 * s]); // brow
      spike(head, furDark, [0.20 * s, -0.02, -0.05], [0.34 * s, -0.20, -0.30], 0.09);  // cheek fur
      const ear = grp(head, 0.14 * s, 0.20, -0.04);
      add(ear, 'cone', furDark, [0, 0.13, 0], [0.10, 0.30, 0.055], [0, 0, -0.18 * s]);
      add(ear, 'cone', cream, [0.01 * s, 0.10, 0.035], [0.055, 0.19, 0.03], [0, 0, -0.18 * s]);
      ear.userData.baseZ = 0; R.ears.push({ g: ear, side: s });
    }
    eyes(head, 0.125, 0.06, 0.20, 0.042, eyeM, nose);
    add(head, 'octa', runeM, [0, 0.20, 0.14], [0.035, 0.07, 0.03]);                // forehead gem
    fangs(head, bone, 0.075, -0.14, 0.42, 0.11, 0.024);                            // upper fangs
    const jaw = grp(head, 0, -0.14, 0.05); R.jaw = jaw;
    add(jaw, 'box', cream, [0, -0.045, 0.22], [0.14, 0.07, 0.36], [0.05, 0, 0]);
    add(jaw, 'box', mat('tongue', '#b84a5e', { rough: 0.5 }), [0, -0.01, 0.24], [0.09, 0.025, 0.26]);
    fangs(jaw, bone, 0.06, -0.02, 0.36, 0.07, 0.018, false);                       // lower fangs
    // legs: diagonal gait phases (FL+HR, FR+HL)
    const legDefs = [[0.21, 0.52, 0], [-0.21, 0.52, Math.PI], [0.22, -0.62, Math.PI], [-0.22, -0.62, 0]];
    for (const [x, z, phase] of legDefs) {
      const front = z > 0;
      const leg = limb(rig, x, 0.68, z, 0.34, 0.30, front ? 0.105 : 0.13, 0.07, fur, furDark, phase);
      if (!front) add(leg.root, 'sphere', fur, [0, -0.10, -0.05], [0.15, 0.20, 0.17]); // haunch
      paw(leg.end, furDark, nose, 0.95);
      R.legs.push(leg);
    }
    // bushy tail, three chained segments
    let tailParent = grp(body, 0, 0.14, -0.92);
    const tailLens = [0.34, 0.32, 0.30];
    tailLens.forEach((len, i) => {
      const segG = grp(tailParent, 0, i ? 0 : 0, i ? -tailLens[i - 1] : 0);
      segG.rotation.x = i === 0 ? 0.55 : -0.18;
      const r = 0.11 + i * 0.035;
      add(segG, 'sphere', i === 2 ? cream : furDark, [0, 0, -len / 2], [r, r * 1.1, len * 0.62]);
      spike(segG, i === 2 ? cream : furDark, [0, 0.02, -len * 0.4], [0, -0.04, -len * 1.05], r * 0.8);
      R.tail.push({ g: segG, baseX: segG.rotation.x });
      tailParent = segG;
    });
  }

  // ---- goblin: green, long ears/nose, dagger, scavenged gear -------------
  function buildGoblin() {
    const skin = mat('skin', '#5d9c3f', { rough: 0.8 });
    const skinDark = mat('skinDark', '#406e2b', { rough: 0.85 });
    const tunic = mat('tunic', '#7a4a2b', { rough: 0.95 });
    const cloth = mat('cloth', '#a03d33', { rough: 0.95 });
    const leather = mat('leather', '#4c3220', { rough: 0.9 });
    const bone = mat('bone', '#e8dcbc', { rough: 0.6 });
    const steel = mat('steel', '#c8d2dc', { rough: 0.28, metal: 0.85, double: true });
    const eyeM = mat('eye', '#ffe14d', { emissive: '#e8b800', ei: 1.4, rough: 0.3 });
    const dark = mat('dark', '#201a14', { rough: 0.5 });
    const body = grp(rig, 0, 0.78, 0); body.rotation.x = 0.22;                     // hunched
    R.chest = add(body, 'cyl', tunic, [0, 0.02, 0], [0.27, 0.52, 0.24]);
    add(body, 'sphere', tunic, [0, 0.24, 0.02], [0.28, 0.20, 0.24]);               // shoulders
    add(body, 'sphere', skin, [0, -0.16, 0.13], [0.20, 0.18, 0.16]);               // belly poking out
    add(body, 'torus', leather, [0, -0.20, 0], [0.26, 0.26, 0.26], [Math.PI / 2, 0, 0]); // belt
    add(body, 'box', mat('brass', '#c9a227', { rough: 0.35, metal: 0.8 }), [0, -0.20, 0.26], [0.11, 0.09, 0.04]);
    add(body, 'cyl', cloth, [0, -0.38, 0], [0.30, 0.24, 0.27]);                    // ragged skirt
    for (let i = 0; i < 7; i++) { // skirt tatters
      const a = i / 7 * Math.PI * 2;
      spike(body, cloth, [Math.cos(a) * 0.27, -0.46, Math.sin(a) * 0.24],
            [Math.cos(a) * 0.33, -0.66 - (i % 3) * 0.04, Math.sin(a) * 0.30], 0.07);
    }
    add(body, 'box', leather, [0.30, -0.30, -0.05], [0.16, 0.20, 0.12], [0, 0, 0.15]); // pouch
    add(body, 'sphereLow', mat('gem', '#37e0ff', { emissive: '#18c8ee', ei: 0.9 }),
        [0.30, -0.18, -0.05], [0.045, 0.045, 0.045]);                              // stolen gem
    for (let i = 0; i < 5; i++) // tooth necklace
      spike(body, bone, [(i - 2) * 0.07, 0.30 - Math.abs(i - 2) * 0.03, 0.22],
            [(i - 2) * 0.075, 0.19 - Math.abs(i - 2) * 0.03, 0.25], 0.022);
    const head = grp(body, 0, 0.52, 0.10); R.head = head;
    add(head, 'sphere', skin, [0, 0.02, 0], [0.24, 0.23, 0.23]);
    add(head, 'sphere', skinDark, [0, -0.13, 0.06], [0.17, 0.13, 0.17]);           // jaw mass
    add(head, 'box', skinDark, [0, 0.13, 0.16], [0.34, 0.09, 0.14], [0.25, 0, 0]); // heavy brow
    spike(head, skin, [0, 0.02, 0.20], [0, -0.06, 0.52], 0.075);                   // long nose
    add(head, 'sphere', skinDark, [0, -0.07, 0.52], [0.05, 0.045, 0.05]);
    for (const s of [1, -1]) {
      const ear = grp(head, 0.20 * s, 0.10, -0.02);
      spike(ear, skin, [0, 0, 0], [0.46 * s, 0.16, -0.08], 0.085);                 // long ear
      spike(ear, mat('earIn', '#c98a6b', { rough: 0.8 }), [0.05 * s, 0.01, 0.03], [0.36 * s, 0.13, -0.02], 0.045);
      add(ear, 'torus', mat('brass2', '#c9a227', { rough: 0.35, metal: 0.8 }),
          [0.30 * s, 0.02, 0], [0.05, 0.05, 0.05], [0, Math.PI / 2, 0]);           // earring
      R.ears.push({ g: ear, side: s });
      spike(head, skinDark, [0.16 * s, -0.16, 0.10], [0.20 * s, -0.30, 0.14], 0.03); // chin spike
    }
    eyes(head, 0.10, 0.05, 0.20, 0.045, eyeM, dark);
    for (let i = 0; i < 5; i++) // mohawk hair spikes
      spike(head, mat('hair', '#2e2118', { rough: 0.95 }),
            [0, 0.22, 0.14 - i * 0.09], [(i % 2 ? 0.05 : -0.05), 0.44 - i * 0.02, 0.02 - i * 0.11], 0.045);
    const jaw = grp(head, 0, -0.16, 0.02); R.jaw = jaw;
    add(jaw, 'box', skinDark, [0, -0.03, 0.12], [0.20, 0.07, 0.24]);
    for (let i = 0; i < 4; i++) // crooked grin teeth
      spike(jaw, bone, [(i - 1.5) * 0.055, 0.0, 0.22], [(i - 1.5) * 0.06, 0.07 + (i % 2) * 0.03, 0.24], 0.016);
    fangs(head, bone, 0.11, -0.15, 0.18, 0.09, 0.02);
    // arms: dagger arm (right, -X) is the weapon arm
    for (const s of [1, -1]) {
      const arm = limb(body, 0.30 * s, 0.22, 0.02, 0.34, 0.32, 0.085, 0.065, skin, skinDark, s > 0 ? Math.PI : 0);
      add(arm.root, 'sphere', tunic, [0, -0.05, 0], [0.12, 0.14, 0.12]);          // sleeve
      if (s < 0) add(arm.root, 'dodeca', leather, [0.02, 0.06, 0], [0.16, 0.12, 0.16]); // pauldron
      clawHand(arm.end, skinDark, 0.9, 4, 0.07);
      arm.baseZ = 0.22 * s;
      R.arms.push(arm);
      if (s < 0) R.weapon = arm;
    }
    const hand = R.weapon.end;                                                     // dagger
    const dagger = grp(hand, 0, -0.10, 0.06); dagger.rotation.x = Math.PI * 0.92;  // blade forward-down
    add(dagger, 'cylStraight', leather, [0, 0.07, 0], [0.028, 0.16, 0.028]);
    add(dagger, 'box', mat('brass3', '#c9a227', { rough: 0.35, metal: 0.8 }), [0, -0.02, 0], [0.16, 0.035, 0.05]);
    add(dagger, 'blade', steel, [0, -0.04, 0], [1, -0.42, 1]);                     // flipped: tip -Y
    add(dagger, 'sphereLow', mat('pommel', '#a03d33', { rough: 0.4, emissive: '#7a1408', ei: 0.5 }),
        [0, 0.17, 0], [0.04, 0.04, 0.04]);
    for (const s of [1, -1]) { // short legs, big feet
      const leg = limb(rig, 0.15 * s, 0.46, 0, 0.24, 0.20, 0.095, 0.07, skinDark, skin, s > 0 ? 0 : Math.PI);
      add(leg.root, 'cyl', cloth, [0, -0.06, 0], [0.12, 0.16, 0.12]);              // trouser cuff
      add(leg.end, 'sphere', skin, [0, -0.03, 0.09], [0.09, 0.055, 0.17]);         // foot
      for (let i = 0; i < 3; i++)
        spike(leg.end, bone, [(i - 1) * 0.06, -0.05, 0.22], [(i - 1) * 0.075, -0.07, 0.32], 0.018);
      R.legs.push(leg);
    }
  }

  // ---- guardian: bulky mossy stone golem, cyan rune core ------------------
  function buildGuardian() {
    const stone = mat('stone', '#7d7f8c', { rough: 0.95, flat: true });
    const stoneDark = mat('stoneDark', '#565866', { rough: 0.95, flat: true });
    const stoneLight = mat('stoneLight', '#9a9cab', { rough: 0.9, flat: true });
    const moss = mat('moss', '#4e7d3a', { rough: 1 });
    const runeM = mat('rune', '#37e0ff', { emissive: '#14b8e8', ei: 1.5, rough: 0.35 });
    const eyeM = mat('eye', '#aef4ff', { emissive: '#37e0ff', ei: 2.0, rough: 0.3 });
    const body = grp(rig, 0, 1.62, 0);
    R.chest = add(body, 'dodeca', stone, [0, 0.18, 0], [0.62, 0.58, 0.46], [0.15, 0.2, 0.05]);
    add(body, 'box', stoneLight, [0, 0.34, 0.34], [0.78, 0.52, 0.20], [0.18, 0, 0.04]); // chest plate
    add(body, 'box', stoneDark, [0, -0.28, 0.26], [0.62, 0.34, 0.18], [-0.12, 0, -0.03]); // belly plate
    add(body, 'dodeca', stoneDark, [0, -0.62, 0], [0.48, 0.34, 0.38], [0.3, 0.5, 0]);     // pelvis
    rune(body, runeM, 0, 0.30, 0.47, 1.15);                                              // chest core
    for (const s of [1, -1]) { // glowing cracks + shoulder boulders + back plates
      add(body, 'box', runeM, [0.34 * s, 0.02, 0.40], [0.035, 0.34, 0.03], [0, 0, 0.5 * s]);
      add(body, 'box', runeM, [0.44 * s, -0.34, 0.30], [0.03, 0.22, 0.03], [0, 0, -0.7 * s]);
      add(body, 'rock', stone, [0.72 * s, 0.52, 0], [0.40, 0.36, 0.40], [0.4, s, 0.3]);
      add(body, 'sphere', moss, [0.78 * s, 0.78, 0.10], [0.26, 0.10, 0.24]);
      add(body, 'box', stoneDark, [0.30 * s, 0.30, -0.42], [0.42, 0.62, 0.14], [0.25, 0.15 * s, 0.18 * s]);
      spike(body, stoneLight, [0.34 * s, 0.55, -0.44], [0.44 * s, 0.92, -0.62], 0.11);
    }
    add(body, 'sphere', moss, [-0.30, 0.66, 0.28], [0.30, 0.09, 0.20], [0.3, 0, 0.2]);
    for (let i = 0; i < 3; i++) // spine crystals
      add(body, 'octa', runeM, [0, 0.62 - i * 0.34, -0.46 - i * 0.03], [0.07, 0.16 - i * 0.03, 0.07], [0.5, 0, 0]);
    const head = grp(body, 0, 0.82, 0.10); R.head = head;
    add(head, 'box', stone, [0, 0, 0], [0.44, 0.40, 0.42], [0.06, 0.1, 0]);
    add(head, 'box', stoneDark, [0, 0.17, 0.16], [0.52, 0.14, 0.24], [0.35, 0, 0]);  // brow slab
    add(head, 'box', stoneLight, [0, 0.30, -0.04], [0.36, 0.12, 0.34], [0, 0.2, 0.06]); // crown slab
    add(head, 'sphere', moss, [0.14, 0.38, -0.08], [0.18, 0.06, 0.16]);
    eyes(head, 0.12, 0.02, 0.22, 0.05, eyeM);
    add(head, 'box', runeM, [0, 0.24, 0.20], [0.05, 0.12, 0.03]);                    // forehead rune
    const jaw = grp(head, 0, -0.18, -0.04); R.jaw = jaw;
    add(jaw, 'box', stoneDark, [0, -0.06, 0.10], [0.40, 0.16, 0.36], [0.05, 0, 0]);
    for (let i = 0; i < 4; i++) // stone teeth
      add(jaw, 'box', stoneLight, [(i - 1.5) * 0.09, 0.05, 0.24], [0.055, 0.10, 0.05]);
    for (const s of [1, -1]) { // massive arms, fists nearly to the ground
      const arm = limb(body, 0.74 * s, 0.42, 0, 0.62, 0.58, 0.24, 0.28, stone, stoneDark, s > 0 ? Math.PI : 0);
      add(arm.root, 'rockLow', stoneLight, [0.06 * s, -0.18, 0.10], [0.26, 0.30, 0.26], [0.5, 0.4, 0.2]);
      add(arm.joint, 'box', runeM, [0, -0.20, 0.26], [0.05, 0.30, 0.04], [0, 0, 0.3 * s]); // forearm crack
      add(arm.joint, 'sphere', moss, [0.14 * s, -0.34, -0.10], [0.16, 0.07, 0.14]);
      fist(arm.end, stone, 1.55);
      arm.baseZ = 0.16 * s;
      R.arms.push(arm);
      if (s < 0) R.weapon = arm;
    }
    for (const s of [1, -1]) { // pillar legs, slab feet
      const leg = limb(rig, 0.34 * s, 1.02, 0, 0.50, 0.44, 0.27, 0.23, stoneDark, stone, s > 0 ? 0 : Math.PI);
      add(leg.root, 'dodeca', stone, [0, -0.16, 0.12], [0.28, 0.30, 0.24], [0.4, 0.3, 0.1]); // knee rock
      add(leg.end, 'box', stoneDark, [0, -0.05, 0.12], [0.40, 0.16, 0.58]);
      for (let i = 0; i < 3; i++)
        add(leg.end, 'box', stone, [(i - 1) * 0.13, -0.07, 0.44], [0.11, 0.12, 0.16], [0.15, 0, 0]);
      R.legs.push(leg);
    }
  }

  // ---- shade: hooded flying wraith, tattered cloak, bat wings ------------
  function buildShade() {
    const cloak = mat('cloak', '#2c2140', { rough: 0.9, double: true });
    const cloakDark = mat('cloakDark', '#1a1229', { rough: 0.95, double: true });
    const voidM = mat('void', '#07050d', { rough: 1 });
    const bone = mat('bone', '#cfd4e6', { rough: 0.55 });
    const eyeM = mat('eye', '#aefcff', { emissive: '#4de8ff', ei: 2.2, rough: 0.3 });
    const soulM = mat('soul', '#7df9ff', { emissive: '#2fd4f2', ei: 1.6, rough: 0.3 });
    const membrane = mat('membrane', '#4a2d6e', { rough: 0.65, double: true, opacity: 0.94,
                             emissive: '#2a1450', ei: 0.35 });
    const body = grp(rig, 0, 1.18, 0);                       // hover: skirt ends ~y0.42
    R.chest = add(body, 'cyl', cloak, [0, 0.10, 0], [0.30, 0.62, 0.26]);
    add(body, 'sphere', cloak, [0, 0.36, 0.02], [0.31, 0.24, 0.26]);              // shoulders
    add(body, 'cyl', cloakDark, [0, -0.42, 0], [0.52, 0.62, 0.44]);               // flared skirt
    for (let i = 0; i < 11; i++) { // tattered cloak points
      const a = i / 11 * Math.PI * 2, len = 0.22 + ((i * 37) % 5) * 0.055;
      spike(body, i % 2 ? cloakDark : cloak,
            [Math.cos(a) * 0.46, -0.68, Math.sin(a) * 0.39],
            [Math.cos(a) * 0.56, -0.68 - len, Math.sin(a) * 0.48], 0.085);
    }
    add(body, 'torus', soulM, [0, -0.08, 0], [0.27, 0.27, 0.27], [Math.PI / 2, 0, 0]); // soul sash ring
    add(body, 'octa', soulM, [0, 0.22, 0.27], [0.075, 0.13, 0.06]);               // soul crystal
    for (const s of [1, -1]) // scarf tails streaming behind
      seg(body, cloakDark, [0.16 * s, 0.42, -0.14], [0.30 * s, 0.05, -0.62], 0.07);
    const head = grp(body, 0, 0.66, 0.04); R.head = head;
    add(head, 'sphere', voidM, [0, 0, 0.03], [0.185, 0.21, 0.19]);                // void face
    add(head, 'sphere', cloak, [0, 0.05, -0.05], [0.26, 0.29, 0.27]);             // hood
    spike(head, cloak, [0, 0.24, -0.10], [0, 0.34, -0.52], 0.13);                 // hood point
    add(head, 'torus', cloakDark, [0, 0.02, 0.10], [0.21, 0.24, 0.21], [0.25, 0, 0]); // hood rim
    eyes(head, 0.085, 0.03, 0.20, 0.038, eyeM);
    add(head, 'box', eyeM, [0, -0.11, 0.20], [0.09, 0.018, 0.02]);                // glowing mouth slit
    const jaw = grp(head, 0, -0.12, 0.10); R.jaw = jaw;                           // (mouth widens)
    add(jaw, 'box', eyeM, [0, -0.02, 0.10], [0.07, 0.014, 0.02]);
    for (const s of [1, -1]) { // long sleeved arms ending in bone claws
      const arm = limb(body, 0.30 * s, 0.34, 0.02, 0.40, 0.42, 0.11, 0.075, cloak, cloakDark,
                       s > 0 ? Math.PI : 0);
      add(arm.root, 'cone', cloak, [0, -0.22, 0], [0.17, 0.52, 0.17], [Math.PI, 0, 0]); // bell sleeve
      clawHand(arm.end, bone, 1.35, 4, 0.075);
      arm.baseZ = 0.34 * s;
      R.arms.push(arm);
      if (s < 0) R.weapon = arm;
      R.wings.push(wing(body, s, 0.20 * s, 0.42, -0.14, 1.25, membrane, cloakDark));
    }
    // trailing wisp tail instead of legs
    let tailParent = grp(body, 0, -0.72, -0.06);
    [0.30, 0.28, 0.24].forEach((len, i) => {
      const segG = grp(tailParent, 0, i ? -[0.30, 0.28, 0.24][i - 1] : 0, 0);
      add(segG, 'sphere', cloakDark, [0, -len / 2, 0], [0.16 - i * 0.04, len * 0.62, 0.14 - i * 0.03]);
      R.tail.push({ g: segG, baseX: 0 });
      tailParent = segG;
    });
  }

  // ---- boss: obsidian guardian-king, horns, wings, magma runes -----------
  function buildBoss() {
    const obsidian = mat('obsidian', '#26222e', { rough: 0.7, flat: true });
    const obsDark = mat('obsDark', '#17141f', { rough: 0.8, flat: true });
    const obsLight = mat('obsLight', '#3d364c', { rough: 0.6, flat: true });
    const gold = mat('gold', '#c9a227', { rough: 0.32, metal: 0.85 });
    const bone = mat('bone', '#e6d9bd', { rough: 0.55 });
    const magma = mat('magma', '#ff7a1a', { emissive: '#f25400', ei: 1.7, rough: 0.4 });
    const eyeM = mat('eye', '#ffd23e', { emissive: '#ff8a00', ei: 2.2, rough: 0.3 });
    const membrane = mat('membrane', '#571f2e', { rough: 0.6, double: true, opacity: 0.96,
                             emissive: '#3d0a12', ei: 0.4 });
    const body = grp(rig, 0, 2.02, 0);                       // slight hover baked in
    R.chest = add(body, 'dodeca', obsidian, [0, 0.28, 0], [0.88, 0.80, 0.64], [0.12, 0.18, 0.04]);
    add(body, 'box', obsLight, [0, 0.50, 0.48], [1.10, 0.72, 0.26], [0.16, 0, 0.03]); // chest plate
    add(body, 'box', gold, [0, 0.86, 0.52], [1.16, 0.09, 0.10], [0.16, 0, 0]);        // gold trim
    add(body, 'box', obsDark, [0, -0.38, 0.36], [0.86, 0.46, 0.24], [-0.12, 0, -0.03]);
    add(body, 'dodeca', obsDark, [0, -0.86, 0], [0.66, 0.46, 0.52], [0.3, 0.5, 0]);    // pelvis
    add(body, 'torus', gold, [0, -0.62, 0.10], [0.62, 0.62, 0.62], [Math.PI / 2 - 0.15, 0, 0]); // war belt
    rune(body, magma, 0, 0.46, 0.66, 1.7);                                            // magma core
    for (const s of [1, -1]) {
      add(body, 'box', magma, [0.48 * s, 0.08, 0.56], [0.05, 0.52, 0.04], [0, 0, 0.5 * s]); // cracks
      add(body, 'box', magma, [0.62 * s, -0.48, 0.42], [0.04, 0.34, 0.04], [0, 0, -0.7 * s]);
      add(body, 'rock', obsidian, [1.02 * s, 0.74, 0], [0.56, 0.50, 0.56], [0.4, s, 0.3]);   // pauldron
      add(body, 'box', gold, [1.06 * s, 0.52, 0.30], [0.62, 0.08, 0.34], [0.3, 0.2 * s, 0.25 * s]);
      spike(body, bone, [1.10 * s, 1.05, -0.05], [1.34 * s, 1.48, -0.22], 0.13);            // pauldron spike
      add(body, 'box', obsDark, [0.42 * s, 0.42, -0.58], [0.58, 0.88, 0.18], [0.25, 0.15 * s, 0.18 * s]);
      R.wings.push(wing(body, s, 0.42 * s, 0.72, -0.42, 2.15, membrane, obsDark));
    }
    for (let i = 0; i < 4; i++) // back magma crystals
      add(body, 'octa', magma, [0, 0.92 - i * 0.44, -0.62 - i * 0.04],
          [0.10, 0.24 - i * 0.035, 0.10], [0.55, 0, 0]);
    const head = grp(body, 0, 1.18, 0.14); R.head = head;
    add(head, 'box', obsidian, [0, 0, 0], [0.58, 0.52, 0.54], [0.06, 0.08, 0]);
    add(head, 'box', obsDark, [0, 0.22, 0.20], [0.68, 0.18, 0.30], [0.35, 0, 0]);   // brow slab
    add(head, 'box', gold, [0, 0.40, 0.02], [0.52, 0.10, 0.44], [0, 0.15, 0.04]);    // crown band
    for (let i = 0; i < 5; i++) // crown spikes
      spike(head, gold, [(i - 2) * 0.13, 0.44, -0.02], [(i - 2) * 0.17, 0.72 - Math.abs(i - 2) * 0.06, -0.10], 0.05);
    for (const s of [1, -1]) { // curved horns: three chained spikes per side
      spike(head, bone, [0.30 * s, 0.30, -0.05], [0.62 * s, 0.52, -0.18], 0.13);
      spike(head, bone, [0.58 * s, 0.50, -0.17], [0.80 * s, 0.86, -0.34], 0.095);
      spike(head, bone, [0.78 * s, 0.82, -0.33], [0.82 * s, 1.18, -0.30], 0.06);
      spike(head, bone, [0.30 * s, -0.10, 0.10], [0.52 * s, -0.34, 0.02], 0.07);     // cheek tusk
    }
    eyes(head, 0.16, 0.03, 0.29, 0.065, eyeM);
    add(head, 'octa', magma, [0, 0.32, 0.26], [0.06, 0.13, 0.05]);                  // forehead core
    const jaw = grp(head, 0, -0.24, -0.05); R.jaw = jaw;
    add(jaw, 'box', obsDark, [0, -0.08, 0.13], [0.52, 0.20, 0.46], [0.05, 0, 0]);
    fangs(jaw, bone, 0.20, -0.02, 0.30, 0.20, 0.045, false);
    fangs(head, bone, 0.24, -0.24, 0.26, 0.17, 0.04);
    for (const s of [1, -1]) { // huge clawed arms
      const arm = limb(body, 1.04 * s, 0.58, 0, 0.84, 0.78, 0.33, 0.37, obsidian, obsDark,
                       s > 0 ? Math.PI : 0);
      add(arm.root, 'rockLow', obsLight, [0.08 * s, -0.24, 0.14], [0.36, 0.42, 0.36], [0.5, 0.4, 0.2]);
      add(arm.joint, 'box', magma, [0, -0.28, 0.36], [0.07, 0.44, 0.05], [0, 0, 0.3 * s]);
      add(arm.joint, 'torus', gold, [0, -0.62, 0], [0.34, 0.34, 0.34], [Math.PI / 2, 0, 0]); // bracer ring
      clawHand(arm.end, obsDark, 2.6, 4, 0.085);
      for (let i = 0; i < 3; i++) // extra-long talons over the claws
        spike(arm.end, bone, [(i - 1) * 0.22, -0.30, 0.22], [(i - 1) * 0.30, -0.85, 0.48], 0.055);
      arm.baseZ = 0.18 * s;
      R.arms.push(arm);
      if (s < 0) R.weapon = arm;
    }
    for (const s of [1, -1]) { // pillar legs with knee plates + taloned feet
      const leg = limb(rig, 0.46 * s, 1.34, 0, 0.66, 0.58, 0.37, 0.31, obsDark, obsidian,
                       s > 0 ? 0 : Math.PI);
      add(leg.root, 'dodeca', obsidian, [0, -0.22, 0.16], [0.38, 0.42, 0.32], [0.4, 0.3, 0.1]);
      add(leg.root, 'box', magma, [0, -0.22, 0.42], [0.06, 0.26, 0.04]);
      add(leg.end, 'box', obsDark, [0, -0.07, 0.16], [0.54, 0.22, 0.76]);
      for (let i = 0; i < 3; i++)
        spike(leg.end, bone, [(i - 1) * 0.17, -0.10, 0.50], [(i - 1) * 0.22, -0.16, 0.78], 0.06);
      R.legs.push(leg);
    }
    // segmented tail with a blade tip
    let tailParent = grp(body, 0, -0.80, -0.48);
    [0.55, 0.52, 0.48, 0.42].forEach((len, i) => {
      const segG = grp(tailParent, 0, i ? 0 : 0, i ? -[0.55, 0.52, 0.48, 0.42][i - 1] : 0);
      segG.rotation.x = i === 0 ? 0.5 : -0.16;
      const r = 0.24 - i * 0.04;
      add(segG, 'sphere', obsDark, [0, 0, -len / 2], [r, r, len * 0.6]);
      spike(segG, obsLight, [0, r * 0.7, -len * 0.4], [0, r * 0.7 + 0.22 - i * 0.03, -len * 0.75], 0.07);
      if (i === 3) add(segG, 'blade', bone, [0, 0, -len], [1.6, 0.85, 1], [-Math.PI / 2, 0, 0]);
      R.tail.push({ g: segG, baseX: segG.rotation.x });
      tailParent = segG;
    });
  }

  ({ wolf: buildWolf, goblin: buildGoblin, guardian: buildGuardian,
     shade: buildShade, boss: buildBoss })[kind]();
  if (R.chest) R.chestBase = R.chest.scale.clone();

  // ---- animation state ----------------------------------------------------
  const glowColor = new THREE.Color(meta.glow), white = new THREE.Color('#ffffff');
  const hover = kind === 'shade' || kind === 'boss';
  for (const w of R.wings) w.baseZ = kind === 'boss' ? 0.30 : 0.10;
  let time = 0, phase = 0, wingPhase = 0, flashT = 0, dissolveK = 0;
  let defeatT = 0, glow = 0, hpFrac = 1, moveBlend = 0, disposed = false;
  const pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, scale: 1 };

  function applyTransform() {
    const shrink = 1 - dissolveK * 0.38;
    rig.position.set(pose.x, pose.y + dissolveK * meta.height * 0.34, pose.z);
    rig.rotation.set(pose.pitch, pose.yaw, pose.roll);
    rig.scale.setScalar(Math.max(0.001, pose.scale * shrink));
    rig.visible = dissolveK < 0.995;
  }
  function applyMats() {
    for (const rec of matRecords) {
      rec.m.opacity = rec.baseOpacity * (1 - dissolveK);
      rec.m.emissive.copy(rec.baseEmissive);
      if (glow > 0 && !rec.accent) rec.m.emissive.lerp(glowColor, glow * 0.30);
      if (flashT > 0) rec.m.emissive.lerp(white, flashT * 0.85);
      let ei = rec.baseEI * (1 + glow * 1.6) + glow * (rec.accent ? 0.9 : 0.4) + flashT * 1.8;
      if (rec.accent) ei *= 1 - defeatT * 0.82;      // eyes/runes die out
      rec.m.emissiveIntensity = ei;
    }
  }
  applyTransform(); applyMats();

  function animate(dt, t, state = {}) {
    if (disposed) return;
    dt = clamp(dt ?? 0.016, 0, 0.05);
    time = Number.isFinite(t) ? t : time + dt;
    const mode = state.mode || 'idle';
    const speed = Math.max(0, Number.isFinite(state.speed) ? state.speed : 0);
    const attackT = clamp(state.attackT ?? 0, 0, 1);
    hpFrac = clamp(state.hpFrac ?? 1, 0, 1);
    const moving = mode === 'patrol' || mode === 'chase';
    const windup = mode === 'windup' ? attackT * attackT * (3 - 2 * attackT) : 0;
    const atk = mode === 'attack' ? attackT : 0;
    const atkCurve = Math.sin(Math.PI * Math.pow(atk, 0.75));       // fast out, slow return
    moveBlend += ((moving ? 1 : 0) - moveBlend) * (1 - Math.exp(-dt * 7));
    defeatT = mode === 'defeated' ? Math.min(1, defeatT + dt * 1.5)
                                  : Math.max(0, defeatT - dt * 3);
    flashT = Math.max(0, flashT - dt * 5.5);
    const strideFreq = clamp(3.2 + speed * 1.7, 3.2, 13);
    phase += dt * strideFreq * (moving ? 1 : 0.25);
    wingPhase += dt * (mode === 'chase' ? 11 : mode === 'attack' ? 14 : hover ? 6.5 : 3);
    const breath = Math.sin(time * 2.1);
    const hurt = 1 - hpFrac;

    // Whole-rig pose: bob, crouch, lunge, defeat fall.
    pose.x = Math.sin(phase) * 0.02 * moveBlend;
    pose.y = Math.abs(Math.sin(phase)) * meta.bob * moveBlend
           + (hover ? Math.sin(time * 2.4) * meta.bob : breath * 0.012)
           - windup * meta.height * 0.055
           + atkCurve * (kind === 'wolf' ? 0.24 : 0.10);
    pose.z = atkCurve * meta.lunge - windup * 0.16;
    pose.pitch = (moving ? meta.lean * (0.5 + clamp(speed / 6, 0, 1)) : breath * 0.015)
               - windup * 0.14 + atkCurve * meta.lean * 1.7 + hurt * 0.10;
    pose.yaw = mode === 'idle' ? Math.sin(time * 0.55) * 0.06 : Math.sin(phase) * 0.03 * moveBlend;
    pose.roll = Math.sin(phase) * 0.035 * moveBlend;
    pose.scale = 1 + windup * (0.035 + 0.02 * Math.sin(time * 26) * windup); // telegraph pulse
    if (defeatT > 0) {
      const d = defeatT * defeatT * (3 - 2 * defeatT);
      if (kind === 'wolf' || kind === 'goblin') { pose.roll += d * 1.22; pose.y += d * 0.04; }
      else if (kind === 'shade') { pose.y -= d * 0.55; pose.roll += d * 0.55; pose.pitch += d * 0.45; }
      else { pose.pitch -= d * 1.28; pose.y += d * (kind === 'boss' ? 0.10 : 0.02); }
    }
    if (R.chest && R.chestBase) { // breathing chest
      const b = 1 + breath * (mode === 'idle' ? 0.028 : 0.014) + windup * 0.05;
      R.chest.scale.set(R.chestBase.x * b, R.chestBase.y, R.chestBase.z * b);
    }

    // Legs: gait cycle + crouch bend + defeat splay.
    const swingAmp = moveBlend * clamp(0.38 + speed * 0.13, 0.38, 0.95);
    for (const leg of R.legs) {
      const s = Math.sin(phase + leg.phase);
      leg.root.rotation.x = s * swingAmp + windup * 0.38 - atkCurve * 0.30;
      leg.root.rotation.z = leg.side * (0.04 + defeatT * 0.45);
      leg.joint.rotation.x = Math.max(0, -Math.cos(phase + leg.phase)) * 0.75 * moveBlend
                           + windup * 0.55 + defeatT * 0.35;
    }
    // Arms: counter-swing while moving; weapon arm telegraphs then swipes.
    for (const arm of R.arms) {
      const isWeapon = arm === R.weapon;
      let rx = Math.sin(phase + arm.phase) * swingAmp * 0.8 + breath * 0.04;
      let rz = arm.baseZ;
      if (windup > 0) {
        const raise = (isWeapon || hover) ? -2.55 : -0.85;   // shade/boss raise both
        rx = lerp(rx, raise, windup);
        rz += arm.side * windup * 0.45;
      }
      if (atk > 0) {
        const swipe = atk * atk * (3 - 2 * atk);
        if (isWeapon || hover) {
          rx = lerp(-2.55, 0.55, swipe);                     // overhead chop / blast
          rz = arm.baseZ + arm.side * lerp(0.55, -0.65, swipe);
        } else rx = lerp(rx, -1.15, Math.sin(Math.PI * atk));
      }
      arm.root.rotation.x = rx + defeatT * 0.5;
      arm.root.rotation.z = rz + arm.side * defeatT * 0.55;
      arm.joint.rotation.x = -0.25 - Math.max(0, Math.sin(phase + arm.phase)) * 0.4 * moveBlend
                           - windup * 0.55 + (atk > 0 ? Math.sin(Math.PI * atk) * 0.7 : 0);
    }
    // Wings: flap, spread back on windup, blast forward on attack.
    const flapAmp = mode === 'chase' ? 0.62 : mode === 'attack' ? 0.5 : hover ? 0.42 : 0.2;
    for (const w of R.wings) {
      const flap = Math.sin(wingPhase) * flapAmp * (1 - windup * 0.7);
      w.pivot.rotation.z = w.side * (w.baseZ + flap + windup * 0.35
                                   - atkCurve * 0.75 - defeatT * 0.85);
      w.pivot.rotation.y = w.side * (windup * 0.55 - atkCurve * 0.45 + 0.12);
      w.pivot.rotation.x = -0.10 - atkCurve * 0.25;
    }
    // Tail / wisp sway, ears flatten when alert.
    const tailAmp = mode === 'chase' ? 0.30 : mode === 'windup' ? 0.10 : 0.20;
    R.tail.forEach((segT, i) => {
      segT.g.rotation.y = Math.sin(time * (moving ? 5.5 : 2.6) - i * 0.8) * tailAmp;
      segT.g.rotation.x = segT.baseX - windup * 0.22 + atkCurve * 0.30 - defeatT * 0.25;
    });
    for (const ear of R.ears) {
      const twitch = Math.pow(Math.max(0, Math.sin(time * 0.9 + ear.side * 2.1)), 24) * 0.35;
      const alert = (mode === 'chase' || mode === 'windup') ? 0.38 : 0;
      ear.g.rotation.z = -ear.side * alert + twitch * ear.side;
      ear.g.rotation.x = -alert * 0.6;
    }
    // Head + jaw.
    if (R.head) {
      const shake = windup > 0.55 ? Math.sin(time * 42) * 0.02 * windup : 0;
      R.head.rotation.x = (mode === 'idle' ? Math.sin(time * 0.8) * 0.06 : 0.10)
                        + windup * 0.40 - atkCurve * 0.22 + hurt * 0.16 + defeatT * 0.55 + shake;
      R.head.rotation.y = mode === 'idle' ? Math.sin(time * 0.6) * 0.20
                        : Math.sin(phase) * 0.05 * moveBlend;
      R.head.rotation.z = windup * 0.10 + defeatT * 0.3;
    }
    if (R.jaw) {
      R.jaw.rotation.x = 0.05 + Math.max(0, breath) * 0.05
        + (mode === 'chase' ? 0.16 + Math.sin(time * 7) * 0.05 : 0)
        + windup * 0.55
        + (atk > 0 ? Math.sin(Math.PI * Math.min(atk * 1.5, 1)) * 0.45 : 0)
        + defeatT * 0.35;
    }
    // Telegraph / low-hp glow.
    glow = mode === 'windup' ? windup * (0.8 + 0.25 * Math.sin(time * 30))
         : atk > 0 ? (1 - atk) * 0.8
         : hurt > 0.55 ? (hurt - 0.55) * (0.7 + 0.3 * Math.sin(time * 9)) : 0;
    glow = clamp(glow, 0, 1.15);
    applyTransform();
    applyMats();
  }

  return {
    root,
    height: meta.height,
    radius: meta.radius,
    animate,
    flash() { if (!disposed) { flashT = 1; applyMats(); } },
    setDissolve(k) {
      if (disposed) return;
      dissolveK = clamp(k ?? 0, 0, 1);
      applyTransform(); applyMats();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      for (const g of geoCache.values()) g.dispose();
      for (const rec of matRecords) rec.m.dispose();
      geoCache.clear(); matCache.clear(); matRecords.length = 0;
    },
  };
}
