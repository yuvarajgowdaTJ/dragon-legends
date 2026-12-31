import * as THREE from 'three';
import { glowTexture } from '../world/noise.js';

// Pooled combat particles + shockwave rings. One Points draw call (900
// particles, ring buffer) plus a small pool of ring meshes; update() does
// no allocation. Additive blending: fading colour to black fades a particle.
//
//   const fx = createCombatFx(scene);
//   fx.burst(pos, 0xffb31f, 24);                    // radial spark burst
//   fx.burst(pos, '#37e0ff', 12, { speed: 6, life: 0.8, dir, spread: 0.6 });
//   fx.stream(from, to, 0x7df9ff, 30);              // beam / breath stream
//   fx.ring(pos, 0xff7a1a, 3.5);                    // ground shockwave ring
//   fx.update(dt);  fx.dispose();
//
// pos/from/to/dir are {x,y,z} (THREE.Vector3 works), hex is a number or
// CSS colour. burst opts: speed (m/s, default 4.5), life (s, 0.55),
// gravity (m/s^2, -3.5), drag (1/s, 1.6), up (upward bias m/s, 1.2),
// dir + spread (cone half-angle rad; default full sphere), brightness.
// stream opts: speed (default: reach `to` over life), life (0.45),
// jitter (spawn scatter radius, 0.14), gravity (0), drag (0.4), brightness.
// ring opts: life (0.55), y (height offset above pos, 0.06).
const MAX = 900, MAX_RINGS = 16;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

export function createCombatFx(scene) {
  const group = new THREE.Group();
  group.name = 'combat-fx';
  scene.add(group);

  // ---- Points pool ---------------------------------------------------------
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
  const vel = new Float32Array(MAX * 3), base = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX), maxLife = new Float32Array(MAX);
  const grav = new Float32Array(MAX), dragK = new Float32Array(MAX);
  pos.fill(-999);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const texture = glowTexture();
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    map: texture, size: 0.30, vertexColors: true, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  points.frustumCulled = false;
  points.renderOrder = 8;
  group.add(points);
  let head = 0, alive = 0, quality = 1, dirty = true;
  const tmpColor = new THREE.Color();

  function spawn(x, y, z, vx, vy, vz, ttl, r, g, b, gravity, drag) {
    const i = head; head = (head + 1) % MAX;
    if (life[i] <= 0) alive++;
    dirty = true;
    const o = i * 3;
    pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    vel[o] = vx; vel[o + 1] = vy; vel[o + 2] = vz;
    base[o] = r; base[o + 1] = g; base[o + 2] = b;
    col[o] = r; col[o + 1] = g; col[o + 2] = b;
    life[i] = maxLife[i] = Math.max(0.03, ttl);
    grav[i] = gravity; dragK[i] = drag;
  }

  function burst(p, hex, n = 16, opts = {}) {
    if (!p) return;
    const speed = opts.speed ?? 4.5, ttl = opts.life ?? 0.55;
    const gravity = opts.gravity ?? -3.5, drag = opts.drag ?? 1.6;
    const up = opts.up ?? 1.2, bright = opts.brightness ?? 1;
    tmpColor.set(hex ?? 0xffffff);
    const dir = opts.dir, spread = opts.spread;
    let dx = 0, dy = 1, dz = 0;
    if (dir) {
      const len = Math.hypot(dir.x || 0, dir.y || 0, dir.z || 0) || 1;
      dx = (dir.x || 0) / len; dy = (dir.y || 0) / len; dz = (dir.z || 0) / len;
    }
    const count = Math.max(0, Math.min(MAX, Math.round((n || 0) * quality)));
    for (let i = 0; i < count; i++) {
      // Random unit vector; if dir+spread given, blend it into the cone.
      let vx = Math.random() * 2 - 1, vy = Math.random() * 2 - 1, vz = Math.random() * 2 - 1;
      const vl = Math.hypot(vx, vy, vz) || 1;
      vx /= vl; vy /= vl; vz /= vl;
      if (dir && spread !== undefined) {
        const k = clamp(spread, 0, Math.PI) / Math.PI;   // 0 = beam, 1 = sphere
        vx = dx + vx * k * 1.6; vy = dy + vy * k * 1.6; vz = dz + vz * k * 1.6;
        const l2 = Math.hypot(vx, vy, vz) || 1;
        vx /= l2; vy /= l2; vz /= l2;
      }
      const sp = speed * (0.35 + Math.random() * 0.85);
      const b = bright * (0.55 + Math.random() * 0.7);
      spawn(p.x, p.y, p.z,
            vx * sp, vy * sp + up * Math.random(), vz * sp,
            ttl * (0.55 + Math.random() * 0.8),
            tmpColor.r * b, tmpColor.g * b, tmpColor.b * b, gravity, drag);
    }
  }

  function stream(from, to, hex, n = 24, opts = {}) {
    if (!from || !to) return;
    const ttl = opts.life ?? 0.45, jitter = opts.jitter ?? 0.14;
    const gravity = opts.gravity ?? 0, drag = opts.drag ?? 0.4;
    const bright = opts.brightness ?? 1;
    tmpColor.set(hex ?? 0xffffff);
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz) || 0.001;
    const speed = opts.speed ?? dist / Math.max(ttl, 0.05);
    const ux = dx / dist, uy = dy / dist, uz = dz / dist;
    const count = Math.max(0, Math.min(MAX, Math.round((n || 0) * quality)));
    for (let i = 0; i < count; i++) {
      const along = Math.random();                    // pre-fill along the beam
      const jx = (Math.random() - 0.5) * 2 * jitter;
      const jy = (Math.random() - 0.5) * 2 * jitter;
      const jz = (Math.random() - 0.5) * 2 * jitter;
      const sp = speed * (0.8 + Math.random() * 0.45);
      const b = bright * (0.6 + Math.random() * 0.65);
      spawn(from.x + dx * along + jx, from.y + dy * along + jy, from.z + dz * along + jz,
            ux * sp + jx * 2.2, uy * sp + jy * 2.2, uz * sp + jz * 2.2,
            ttl * (1 - along * 0.75) * (0.7 + Math.random() * 0.6),
            tmpColor.r * b, tmpColor.g * b, tmpColor.b * b, gravity, drag);
    }
  }

  // ---- Ring pool -----------------------------------------------------------
  const ringGeo = new THREE.RingGeometry(0.80, 1, 56).rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < MAX_RINGS; i++) {
    const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    mesh.visible = false;
    mesh.renderOrder = 7;
    mesh.frustumCulled = false;
    group.add(mesh);
    rings.push({ mesh, life: 0, maxLife: 1, radius: 1 });
  }
  let ringHead = 0;

  function ring(p, hex, radius = 3, opts = {}) {
    if (!p) return;
    const r = rings[ringHead]; ringHead = (ringHead + 1) % MAX_RINGS;
    r.life = r.maxLife = Math.max(0.05, opts.life ?? 0.55);
    r.radius = Math.max(0.05, radius);
    r.mesh.position.set(p.x, p.y + (opts.y ?? 0.06), p.z);
    r.mesh.material.color.set(hex ?? 0xffffff);
    r.mesh.scale.setScalar(r.radius * 0.12);
    r.mesh.material.opacity = 0.85;
    r.mesh.visible = true;
  }

  function update(dt) {
    dt = clamp(dt ?? 0.016, 0, 0.05);
    // Stage 12: idle particle system costs nothing (no scan, no upload).
    if (alive === 0 && !dirty && rings.every((r) => r.life <= 0)) return;
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const o = i * 3;
      if (life[i] <= 0) { alive--; pos[o + 1] = -999; col[o] = col[o + 1] = col[o + 2] = 0; continue; }
      const dragF = Math.max(0, 1 - dragK[i] * dt);
      vel[o] *= dragF; vel[o + 2] *= dragF;
      vel[o + 1] = vel[o + 1] * dragF + grav[i] * dt;
      pos[o] += vel[o] * dt; pos[o + 1] += vel[o + 1] * dt; pos[o + 2] += vel[o + 2] * dt;
      const age = maxLife[i] - life[i];
      const env = Math.min(1, age / 0.05, life[i] / (maxLife[i] * 0.55));
      col[o] = base[o] * env; col[o + 1] = base[o + 1] * env; col[o + 2] = base[o + 2] * env;
    }
    if (alive > 0 || dirty) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      dirty = alive > 0;
    }
    for (const r of rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) { r.mesh.visible = false; r.mesh.material.opacity = 0; continue; }
      const u = 1 - r.life / r.maxLife;               // 0..1 expansion
      const ease = 1 - Math.pow(1 - u, 2.2);
      r.mesh.scale.setScalar(r.radius * (0.12 + 0.88 * ease));
      r.mesh.material.opacity = 0.85 * Math.pow(1 - u, 1.4);
    }
  }

  function dispose() {
    group.removeFromParent();
    geo.dispose();
    points.material.dispose();
    texture.dispose();
    ringGeo.dispose();
    for (const r of rings) r.mesh.material.dispose();
  }

  return { burst, stream, ring, update, dispose,
    setQuality(q) { quality = clamp(q, 0.35, 1); },
    get alive() { return alive; }, get quality() { return quality; } };
}
