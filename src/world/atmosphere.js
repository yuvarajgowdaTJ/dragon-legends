// Dynamic atmosphere: day/night cycle, per-region fog/light blending,
// pooled weather particles, wildlife (birds, butterflies, fireflies),
// an extra rotating cloud layer and crossfading regional ambience loops.
//
//   const atmosphere = createAtmosphere(scene, { sky });
//   // per frame, after sky(t, playerPos):
//   const { phase, weather, intensity, isNight } =
//     atmosphere.update(dt, t, playerPos, regionId);
//   atmosphere.setMuted(muted);
//   atmosphere.dispose();
//
// regionId: 'emerald' | 'frozen' | 'volcanic' | 'desert' | 'sky'
// (aliases like 'ice', 'lava', 'sand', 'cloud' and indices 0-4 also work;
// unknown ids fall back to 'emerald'). The module finds the hemisphere /
// directional lights and any ShaderMaterial with sunDir/time uniforms by
// traversing the scene once at creation, so it composes with createSky().
// Hot loop is allocation-free: scratch vectors/colors and a reused result
// object; particle/wildlife pools are fixed-size.
import * as THREE from 'three';
import {sampleLighting} from './lighting-core.js';

export const DAY_CYCLE_SECONDS = 240; // full day+night, t=0 is morning
export const WEATHER_CYCLE_SECONDS = 110; // clear <-> active weather cycle
export const REGIONS = ['emerald', 'frozen', 'volcanic', 'desert', 'sky'];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const mod = (v, n) => ((v % n) + n) % n;
const smoothstep = (a, b, v) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

// ---------------------------------------------------------------------------
// Pure helpers (deterministic, no THREE / DOM state)
// ---------------------------------------------------------------------------

export function normalizeRegion(regionId) {
  if (typeof regionId === 'number' && Number.isFinite(regionId)) {
    return REGIONS[clamp(Math.round(regionId), 0, REGIONS.length - 1)];
  }
  const id = String(regionId ?? '').toLowerCase();
  if (/froz|ice|snow|tundra|glacier|winter/.test(id)) return 'frozen';
  if (/volcan|lava|magma|ember|ash|fire/.test(id)) return 'volcanic';
  if (/desert|sand|dune|arid|canyon/.test(id)) return 'desert';
  if (/sky|cloud|celestial|aether|heaven|star/.test(id)) return 'sky';
  return 'emerald'; // emerald / forest / green / unknown
}

// Phase of the 240 s cycle. t=0 is mid-morning (sun already up), so a fresh
// session never starts in the dark.
export function dayPhase(t) {
  const u = mod(t, DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
  if (u < 0.16) return 'morning';
  if (u < 0.44) return 'day';
  if (u < 0.58) return 'dusk';
  if (u < 0.93) return 'night';
  return 'dawn';
}

// Sun elevation in [-0.8, 1]: >0 above the horizon. Daylight spans ~62% of
// the cycle; the curve is continuous across the wrap (dawn -> morning).
export function sunElevation(t) {
  const u = mod(t, DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
  if (u >= 0.93 || u < 0.55) {
    const v = u >= 0.93 ? u - 1 : u; // -0.07 .. 0.55, 0 = mid-morning
    return Math.sin(Math.PI * (v + 0.07) / 0.62);
  }
  return -0.8 * Math.sin(Math.PI * (u - 0.55) / 0.38);
}

const WEATHER = {
  emerald: { type: 'rain', offset: 0 },
  frozen: { type: 'snow', offset: 31 },
  volcanic: { type: 'ember-ash', offset: 57 },
  desert: { type: 'sandstorm', offset: 83 },
  sky: { type: 'sparkle-mist', offset: 17 },
};

// Deterministic weather for a region at time t. Intensity eases 0 -> 1 -> 0
// over each WEATHER_CYCLE_SECONDS cycle with clear spells in between; each
// region is phase-shifted so they don't all storm at once. Pass `out` to
// reuse an object in a hot loop.
export function weatherFor(regionId, t, out = {}) {
  const region = normalizeRegion(regionId);
  const w = WEATHER[region];
  const p = mod(t + w.offset, WEATHER_CYCLE_SECONDS) / WEATHER_CYCLE_SECONDS;
  const raw = 0.5 + 0.5 * Math.sin(2 * Math.PI * p - Math.PI / 2);
  out.region = region;
  out.type = w.type;
  out.intensity = smoothstep(0.38, 0.92, raw);
  return out;
}

// ---------------------------------------------------------------------------
// Region palettes + particle behaviour
// ---------------------------------------------------------------------------
const PALETTES = {
  emerald: {
    fog: 0xbfe3c8, hemiSky: 0xcfe8ff, hemiGround: 0x5f7f42, sun: 0xffe3a3,
    cloud: 0xffffff, near: 85, far: 540, sunScale: 1, hemiScale: 1,
    particle: 0xa8c8e8, size: 0.55, opacity: 0.55, audio: 0.55,
  },
  frozen: {
    fog: 0xd6e6f5, hemiSky: 0xdceeff, hemiGround: 0x8fa8c4, sun: 0xeaf2ff,
    cloud: 0xf2f7ff, near: 70, far: 460, sunScale: 0.9, hemiScale: 1.05,
    particle: 0xffffff, size: 0.7, opacity: 0.85, audio: 0.5,
  },
  volcanic: {
    fog: 0x8a5a44, hemiSky: 0xc98a66, hemiGround: 0x5a3a2c, sun: 0xff9a4d,
    cloud: 0x6b554c, near: 55, far: 400, sunScale: 0.9, hemiScale: 0.98,
    particle: 0xffa050, size: 0.6, opacity: 0.8, audio: 0.6,
  },
  desert: {
    fog: 0xe8cf9e, hemiSky: 0xffe8c0, hemiGround: 0xa87f4a, sun: 0xffd98a,
    cloud: 0xfff2dc, near: 60, far: 420, sunScale: 1.1, hemiScale: 1,
    particle: 0xe0bc7a, size: 0.65, opacity: 0.5, audio: 0.5,
  },
  sky: {
    fog: 0xb9b3e8, hemiSky: 0xc9c2ff, hemiGround: 0x5a5a8a, sun: 0xd8ccff,
    cloud: 0xe6e0ff, near: 80, far: 560, sunScale: 0.95, hemiScale: 1.05,
    particle: 0xe8dcff, size: 0.8, opacity: 0.7, audio: 0.45,
  },
};
const NIGHT_FOG = new THREE.Color(0x0b1026);
const DUSK_FOG = new THREE.Color(0xe8763c);
const NIGHT_HEMI = new THREE.Color(0x2a3a66);
const MOON_COLOR = new THREE.Color(0x9db8ff);
const SUN_WARM = new THREE.Color(0xff8a3c);
const SUN_NOON = new THREE.Color(0xfff3e0);

// Deterministic RNG for pool seeds (stable layout between sessions).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function softDotTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Ambience audio: 5 local loops, WebAudio crossfade, autoplay-safe.
// Context + fetches start on the first user gesture (or resume()).
// ---------------------------------------------------------------------------
function createAmbienceAudio(audioBase, startMuted) {
  let ctx = null, master = null, disposed = false;
  let muted = !!startMuted, region = 'emerald', level = 1;
  const gains = {}, sources = {};
  let loading = false;

  function apply(fade = 2.5) {
    if (!ctx) return;
    const now = ctx.currentTime;
    master.gain.setTargetAtTime(muted ? 0 : 0.55, now, 0.15);
    for (const r of REGIONS) {
      if (gains[r]) {
        gains[r].gain.setTargetAtTime(r === region ? level : 0, now, fade / 3);
      }
    }
  }

  function ensure() {
    if (disposed || typeof window === 'undefined') return;
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    if (ctx.state === 'suspended') ctx.resume();
    if (loading) return;
    loading = true;
    for (const r of REGIONS) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(master);
      gains[r] = gain;
      fetch(`${audioBase}ambience-${r}.wav`)
        .then((res) => { if (!res.ok) throw new Error(res.status); return res.arrayBuffer(); })
        .then((buf) => ctx.decodeAudioData(buf))
        .then((decoded) => {
          if (disposed || !ctx) return;
          const src = ctx.createBufferSource();
          src.buffer = decoded;
          src.loop = true;
          src.connect(gains[r]);
          src.start();
          sources[r] = src;
          apply(1.5);
        })
        .catch(() => { /* missing/blocked loop: stay silent for that region */ });
    }
    apply(1.5);
  }

  const onGesture = () => ensure();
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  return {
    setRegion(r, lvl) {
      const changed = r !== region;
      region = r;
      level = clamp(lvl, 0, 1);
      if (ctx) apply(changed ? 2.5 : 1.2);
    },
    setMuted(m) { muted = !!m; apply(0.4); },
    resume: ensure,
    dispose() {
      disposed = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onGesture);
        window.removeEventListener('keydown', onGesture);
      }
      for (const r of REGIONS) {
        try { sources[r]?.stop(); } catch { /* already stopped */ }
        sources[r]?.disconnect();
        gains[r]?.disconnect();
      }
      if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    },
  };
}

// ---------------------------------------------------------------------------
export function createAtmosphere(scene, { sky = null, audioBase = null, muted = false } = {}) {
  const base = audioBase
    ?? `${(typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/'}audio/`;
  const audio = createAmbienceAudio(base.endsWith('/') ? base : `${base}/`, muted);
  const rand = mulberry32(0xd12a60);

  // --- Find existing lights + sky shader (one traversal) ------------------
  const hemis = [], dirs = [], shaderMats = [];
  const seenMat = new Set();
  const collectMat = (mat) => {
    if (mat?.isShaderMaterial && mat.uniforms && !seenMat.has(mat)
        && (mat.uniforms.sunDir || mat.uniforms.time)) {
      seenMat.add(mat);
      shaderMats.push(mat);
    }
  };
  scene.traverse((o) => {
    if (o.isHemisphereLight) hemis.push(o);
    else if (o.isDirectionalLight && !o.userData?.noAtmosphere) dirs.push(o); // V7.1 fill light excluded
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach(collectMat);
      else collectMat(o.material);
    }
  });
  // Also honour an explicit sky handle in whatever shape the caller has.
  for (const cand of [sky, sky?.material, sky?.dome?.material, sky?.mesh?.material,
                      sky?.skyMaterial, sky?.uniforms && { uniforms: sky.uniforms, isShaderMaterial: true }]) {
    if (cand) collectMat(cand);
  }
  if (!scene.fog) scene.fog = new THREE.Fog(0xbfe3c8, 85, 540);
  const fog = scene.fog;
  const original = {
    fogColor: fog.color.clone(),
    fogNear: fog.near, fogFar: fog.far, fogDensity: fog.density,
    lights: [...hemis, ...dirs].map((l) => ({
      l, color: l.color.clone(), intensity: l.intensity,
      ground: l.groundColor?.clone(),
    })),
  };

  const group = new THREE.Group();
  group.name = 'atmosphere';
  scene.add(group);
  const dotTex = softDotTexture();

  // --- Weather particles: one pooled Points, recycled in a box ------------
  const P_COUNT = 900, BOX_X = 48, BOX_Y0 = -6, BOX_Y1 = 38, BOX_Z = 48;
  const pPos = new Float32Array(P_COUNT * 3);
  const pVel = new Float32Array(P_COUNT * 3);
  const pSeed = new Float32Array(P_COUNT * 3);
  for (let i = 0; i < P_COUNT; i++) {
    pSeed[i * 3] = rand(); pSeed[i * 3 + 1] = rand(); pSeed[i * 3 + 2] = rand();
    pPos[i * 3] = (pSeed[i * 3] * 2 - 1) * BOX_X;
    pPos[i * 3 + 1] = BOX_Y0 + pSeed[i * 3 + 1] * (BOX_Y1 - BOX_Y0);
    pPos[i * 3 + 2] = (pSeed[i * 3 + 2] * 2 - 1) * BOX_Z;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  const pMat = new THREE.PointsMaterial({
    size: 0.55, map: dotTex, transparent: true, opacity: 0,
    depthWrite: false, sizeAttenuation: true, color: 0xa8c8e8,
  });
  const particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  particles.visible = false;
  group.add(particles);

  function setParticleVelocities(region) {
    for (let i = 0; i < P_COUNT; i++) {
      const a = pSeed[i * 3], b = pSeed[i * 3 + 1], c = pSeed[i * 3 + 2];
      let vx = 0, vy = 0, vz = 0;
      if (region === 'emerald') { vx = -2.5 - a * 2; vy = -26 - b * 12; vz = 0.8 + c; } // rain
      else if (region === 'frozen') { vx = (a - 0.5) * 1.6; vy = -1.6 - b * 1.8; vz = (c - 0.5) * 1.6; } // snow
      else if (region === 'volcanic') { vx = (a - 0.5) * 2.4; vy = 2.2 + b * 3.4; vz = (c - 0.5) * 2.4; } // embers rise
      else if (region === 'desert') { vx = 20 + a * 16; vy = (b - 0.5) * 2.2; vz = (c - 0.5) * 5; } // sandstorm
      else { vx = (a - 0.5) * 0.8; vy = -0.25 + b * 0.6; vz = (c - 0.5) * 0.8; } // sparkle mist
      pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
    }
  }

  // --- Birds: 3 flocks, two InstancedMeshes (left/right wings) ------------
  const BIRDS = 18;
  const wingGeo = (sign) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, 0.55, 0, 0, -0.5, sign * 2.3, 0, -0.8, // wing
      0, 0, 1.0, sign * 0.3, 0, -0.75, 0, 0, -0.75, // half body (nose +Z)
    ]), 3));
    g.computeVertexNormals();
    return g;
  };
  const birdMat = new THREE.MeshBasicMaterial({
    color: 0x2c3248, side: THREE.DoubleSide, transparent: true, opacity: 0.85,
  });
  const birdL = new THREE.InstancedMesh(wingGeo(-1), birdMat, BIRDS);
  const birdR = new THREE.InstancedMesh(wingGeo(1), birdMat, BIRDS);
  for (const m of [birdL, birdR]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    group.add(m);
  }
  const flocks = [
    { radius: 55, height: 42, speed: 0.055, dir: 1, phase: 0.4 },
    { radius: 78, height: 58, speed: 0.042, dir: -1, phase: 2.6 },
    { radius: 38, height: 30, speed: 0.07, dir: 1, phase: 4.4 },
  ];
  const birdSeed = new Float32Array(BIRDS * 3);
  for (let i = 0; i < BIRDS; i++) {
    birdSeed[i * 3] = rand(); birdSeed[i * 3 + 1] = rand(); birdSeed[i * 3 + 2] = rand();
  }

  // --- Butterflies: instanced wing pairs fluttering near the player -------
  // Wing outline is drawn at final size: each wing reaches ~0.19 from the
  // body, so with the per-instance scale (0.92-1.12) the flat wingspan is
  // ~0.35-0.43 — small against the ~1.8-tall player, not a flying shard.
  const FLIES = 14;
  const flyWingGeo = (sign) => {
    // Two rounded lobes (big forewing, smaller hindwing, notch between)
    // in shape space: x = outward from body, -y = toward the head.
    // rotateX(-PI/2) lays it flat, mapping shape -y to +Z (head direction).
    const s = sign;
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.07);
    shape.bezierCurveTo(0.06 * s, -0.115, 0.16 * s, -0.11, 0.19 * s, -0.055);
    shape.bezierCurveTo(0.2 * s, -0.01, 0.155 * s, 0.005, 0.105 * s, 0.018);
    shape.bezierCurveTo(0.155 * s, 0.03, 0.16 * s, 0.075, 0.115 * s, 0.1);
    shape.bezierCurveTo(0.075 * s, 0.12, 0.025 * s, 0.095, 0, 0.055);
    shape.lineTo(0, -0.07); // straight inner edge, hidden under the body
    const g = new THREE.ShapeGeometry(shape, 16);
    g.rotateX(-Math.PI / 2);
    return g;
  };
  const flyMat = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false,
  });
  const flyL = new THREE.InstancedMesh(flyWingGeo(-1), flyMat, FLIES);
  const flyR = new THREE.InstancedMesh(flyWingGeo(1), flyMat, FLIES);
  // Slim dark body so the wings read as a butterfly, not two loose petals.
  const flyBodyGeo = new THREE.CapsuleGeometry(0.012, 0.11, 3, 6);
  flyBodyGeo.rotateX(Math.PI / 2); // capsule axis Y -> Z (head direction)
  const flyBodyMat = new THREE.MeshBasicMaterial({
    color: 0x4a3a33, transparent: true, opacity: 0, depthWrite: false,
  });
  const flyBody = new THREE.InstancedMesh(flyBodyGeo, flyBodyMat, FLIES);
  flyBody.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flyBody.frustumCulled = false;
  flyBody.visible = false;
  group.add(flyBody);
  // Soft, desaturated pastels — MeshBasicMaterial is unlit, so neon hexes
  // glow against dusk light; these stay gentle even before the fade-out.
  const flyColors = [0xe8a7c3, 0xe8c48a, 0x9fc6d8, 0xbcaed6, 0xe6ddaa];
  const tmpColor = new THREE.Color();
  for (const m of [flyL, flyR]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.visible = false;
    for (let i = 0; i < FLIES; i++) m.setColorAt(i, tmpColor.setHex(flyColors[i % flyColors.length]));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    group.add(m);
  }
  const flySeed = new Float32Array(FLIES * 4);
  for (let i = 0; i < FLIES * 4; i++) flySeed[i] = rand();

  // --- Fireflies: additive points that wake at night ----------------------
  const FF = 130;
  const ffPos = new Float32Array(FF * 3);
  const ffSeed = new Float32Array(FF * 4);
  for (let i = 0; i < FF * 4; i++) ffSeed[i] = rand();
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3).setUsage(THREE.DynamicDrawUsage));
  const ffMat = new THREE.PointsMaterial({
    size: 0.4, map: dotTex, transparent: true, opacity: 0, color: 0xffe98a,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  fireflies.visible = false;
  group.add(fireflies);

  // Ambient motes (V10.5, capped, additive, subtle day+night)
  const MOTES=260,motePos=new Float32Array(MOTES*3),moteSeed=new Float32Array(MOTES*3);
  for(let i=0;i<MOTES*3;i++)moteSeed[i]=rand();
  const moteGeo=new THREE.BufferGeometry();moteGeo.setAttribute('position',new THREE.BufferAttribute(motePos,3).setUsage(THREE.DynamicDrawUsage));
  const moteMat=new THREE.PointsMaterial({size:.28,map:dotTex,transparent:true,opacity:.25,color:0xffe8c8,depthWrite:false,blending:THREE.AdditiveBlending});
  const motes=new THREE.Points(moteGeo,moteMat);motes.frustumCulled=false;group.add(motes);
  // --- Extra cloud layer: flattened instanced ellipsoids, slow rotation ---
  const CLOUDS = 26;
  const cloudMat = new THREE.MeshLambertMaterial({
    color: 0xffffff, emissive: 0x555555, transparent: true, opacity: 0.5,
    depthWrite: false,
  });
  const clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9), cloudMat, CLOUDS);
  clouds.frustumCulled = false;
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(),
      e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < CLOUDS; i++) {
      const a = (i / CLOUDS) * Math.PI * 2 + rand() * 0.5;
      const r = 150 + rand() * 230;
      v.set(Math.cos(a) * r, 92 + rand() * 58, Math.sin(a) * r);
      e.set(0, rand() * Math.PI, 0);
      q.setFromEuler(e);
      s.set(20 + rand() * 26, 3.2 + rand() * 3.4, 11 + rand() * 12);
      m.compose(v, q, s);
      clouds.setMatrixAt(i, m);
    }
    clouds.instanceMatrix.needsUpdate = true;
  }
  const cloudGroup = new THREE.Group();
  cloudGroup.add(clouds);
  group.add(cloudGroup);

  // --- Blended state + scratch (no per-frame allocation) ------------------
  const cur = {
    fog: new THREE.Color(PALETTES.emerald.fog),
    hemiSky: new THREE.Color(PALETTES.emerald.hemiSky),
    hemiGround: new THREE.Color(PALETTES.emerald.hemiGround),
    sun: new THREE.Color(PALETTES.emerald.sun),
    cloud: new THREE.Color(PALETTES.emerald.cloud),
    particle: new THREE.Color(PALETTES.emerald.particle),
    near: PALETTES.emerald.near, far: PALETTES.emerald.far,
    sunScale: 1, hemiScale: 1,
  };
  const target = {}; // THREE.Color targets for the active region
  for (const k of ['fog', 'hemiSky', 'hemiGround', 'sun', 'cloud', 'particle']) {
    target[k] = new THREE.Color();
  }
  const scratchColor = new THREE.Color();
  const sunVec = new THREE.Vector3(0.8, 0.4, -0.45);
  const lightDir = new THREE.Vector3(0.8, 0.6, -0.45).normalize();
  const wantDir = new THREE.Vector3();
  const anchor = new THREE.Vector3(); // smoothed player anchor for wildlife
  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(),
    euler = new THREE.Euler(0, 0, 0, 'YXZ'),
    vec = new THREE.Vector3(), scl = new THREE.Vector3(1, 1, 1);
  const weather = { region: 'emerald', type: 'rain', intensity: 0 };
  const result = { phase: 'morning', weather: 'rain', intensity: 0, isNight: false };

  let region = null, lastRegionId = Symbol('none'), pal = PALETTES.emerald;
  let particleOpacity = 0, flyAlpha = 0, ffAlpha = 0, anchored = false;
  let audioTimer = 0, lastPhase = '';
  let disposed = false;
  let indoor = false; // V9 dungeon interiors: no weather/wildlife, tight fog

  function setRegion(next, snap) {
    region = next;
    pal = PALETTES[next];
    for (const k of ['fog', 'hemiSky', 'hemiGround', 'sun', 'cloud', 'particle']) {
      target[k].setHex(pal[k]);
      if (snap) cur[k].copy(target[k]);
    }
    if (snap) { cur.near = pal.near; cur.far = pal.far; cur.sunScale = pal.sunScale; cur.hemiScale = pal.hemiScale; }
    setParticleVelocities(next);
    pMat.size = pal.size;
    audioTimer = 0; // force an audio crossfade on the next update
  }

  function update(dtRaw, t, playerPos, regionId) {
    const dt = clamp(Number.isFinite(dtRaw) ? dtRaw : 0.016, 0, 0.1);
    const time = Number.isFinite(t) ? t : 0;
    const px = playerPos?.x ?? 0, py = playerPos?.y ?? 0, pz = playerPos?.z ?? 0;

    if (regionId !== lastRegionId) {
      lastRegionId = regionId;
      const next = normalizeRegion(regionId);
      if (next !== region) setRegion(next, region === null);
    }
    weatherFor(region, time, weather);
    const intensity = weather.intensity;

    // Day/night factors
    const phase = dayPhase(time); const L = sampleLighting(time);
    const elev = sunElevation(time);
    const dayF = smoothstep(-0.08, 0.35, elev);
    const nightF = 1 - dayF;
    const duskF = Math.exp(-((elev / 0.16) ** 2)) * (phase === 'dusk' || phase === 'dawn' ? 1 : 0.35);
    const isNight = elev < 0.02;

    // Sun direction: east (morning) -> overhead -> west (dusk)
    const u = mod(time, DAY_CYCLE_SECONDS) / DAY_CYCLE_SECONDS;
    const v = u >= 0.93 ? u - 1 : u;
    sunVec.set(Math.cos(Math.PI * (v + 0.07) / 0.62), elev, -0.45).normalize();
    for (const mat of shaderMats) {
      const uni = mat.uniforms;
      if (uni.time) uni.time.value = time;
      if (uni.sunDir?.value?.copy) uni.sunDir.value.copy(sunVec);
      else if (uni.sunDir) uni.sunDir.value = sunVec;
      if(uni.horizon?.value?.setHex)uni.horizon.value.setHex(L.horizon);
      if(uni.zenith?.value?.setHex)uni.zenith.value.setHex(L.zenith);
      if(uni.cloudTint?.value?.setHex)uni.cloudTint.value.setHex(L.cloud);
      if(uni.starF)uni.starF.value=L.star;
      if(uni.glowF)uni.glowF.value=L.glow;
      if(uni.nightF)uni.nightF.value=L.star;
    }

    // Region palette blending
    const k = dt > 0 ? 1 - Math.exp(-dt * 0.8) : 1;
    for (const key of ['fog', 'hemiSky', 'hemiGround', 'sun', 'cloud', 'particle']) {
      cur[key].lerp(target[key], k);
    }
    cur.near += (pal.near - cur.near) * k;
    cur.far += (pal.far - cur.far) * k;
    cur.sunScale += (pal.sunScale - cur.sunScale) * k;
    cur.hemiScale += (pal.hemiScale - cur.hemiScale) * k;

    // Fog: region tint, darkened/blue at night, warmed at dusk/dawn,
    // pulled closer by weather.
    fog.color.copy(cur.fog).lerp(scratchColor.setHex(L.fog),0.55).lerp(DUSK_FOG, duskF * 0.18);
    const fogScale = (0.82 + 0.18 * dayF) * (1 - 0.32 * intensity);
    if (fog.isFogExp2) {
      fog.density = 2.1 / Math.max(60, cur.far * fogScale);
    } else {
      fog.near = indoor ? 16 : cur.near * fogScale;
      fog.far = indoor ? 105 : Math.max(fog.near + 40, cur.far * fogScale);
    }

    // Hemisphere lights
    for (const h of hemis) {
      h.color.copy(cur.hemiSky).lerp(scratchColor.setHex(L.hemi),0.5).lerp(DUSK_FOG, duskF * 0.12);
      h.groundColor.copy(cur.hemiGround).multiplyScalar(0.5 + 0.5 * dayF); // ground bounce floor
      h.intensity = Math.max(0.55, L.hemiI) * cur.hemiScale * (indoor ? 0.38 : 1);
    }

    // Directional light: sun by day, moon by night (rises opposite).
    if (elev > -0.04) wantDir.copy(sunVec);
    else wantDir.set(-sunVec.x, Math.max(0.32, -elev), 0.42).normalize();
    lightDir.lerp(wantDir, dt > 0 ? 1 - Math.exp(-dt * 1.6) : 1).normalize();
    for (const d of dirs) {
      d.position.set(px + lightDir.x * 75, py + lightDir.y * 75, pz + lightDir.z * 75);
      d.target.position.set(px, py, pz);
      d.target.updateMatrixWorld();
      if (elev > -0.04) {
        scratchColor.copy(SUN_WARM).lerp(SUN_NOON, smoothstep(0, 0.55, elev)).lerp(cur.sun, 0.45);
        d.color.copy(scratchColor);
        d.intensity = Math.max(0.75, L.sunI * (0.45 + 0.55 * smoothstep(-0.02, 0.55, elev)))
          * cur.sunScale * (1 - 0.45 * intensity) * (indoor ? 0.22 : 1);
      } else {
        d.color.copy(MOON_COLOR);
        d.intensity = Math.max(0.42, L.sunI) * (1 - 0.35 * intensity) * (indoor ? 0.3 : 1);
      }
    }

    // Weather particles around the player
    particles.position.set(px, py, pz);
    const wantOpacity = pal.opacity * intensity * (0.35 + 0.65 * dayF + (region === 'volcanic' ? 0.3 : 0));
    particleOpacity += (wantOpacity - particleOpacity) * (dt > 0 ? 1 - Math.exp(-dt * 1.4) : 1);
    pMat.opacity = clamp(particleOpacity, 0, 1);
    pMat.color.copy(cur.particle);
    particles.visible = !indoor && pMat.opacity > 0.012;
    if (particles.visible && dt > 0) {
      const sway = region === 'frozen' || region === 'sky' ? 1 : 0;
      const spanX = BOX_X * 2, spanY = BOX_Y1 - BOX_Y0, spanZ = BOX_Z * 2;
      for (let i = 0; i < P_COUNT; i++) {
        const j = i * 3;
        let x = pPos[j] + pVel[j] * dt;
        let y = pPos[j + 1] + pVel[j + 1] * dt;
        let z = pPos[j + 2] + pVel[j + 2] * dt;
        if (sway) x += Math.sin(time * 1.7 + pSeed[j] * 40) * dt * 1.1;
        if (x > BOX_X) x -= spanX; else if (x < -BOX_X) x += spanX;
        if (y > BOX_Y1) y -= spanY; else if (y < BOX_Y0) y += spanY;
        if (z > BOX_Z) z -= spanZ; else if (z < -BOX_Z) z += spanZ;
        pPos[j] = x; pPos[j + 1] = y; pPos[j + 2] = z;
      }
      pGeo.attributes.position.needsUpdate = true;
    }

    // Wildlife anchor trails the player so flocks never teleport.
    if (!anchored) { anchor.set(px, py, pz); anchored = true; }
    else {
      const ak = dt > 0 ? 1 - Math.exp(-dt * 0.35) : 1;
      anchor.x += (px - anchor.x) * ak;
      anchor.y += (py - anchor.y) * ak;
      anchor.z += (pz - anchor.z) * ak;
    }

    // Birds circling in three flocks, wings flapping (glide phases mixed in)
    const birdAlpha = 0.88 * dayF * (1 - 0.55 * intensity);
    birdMat.opacity = birdAlpha;
    const birdsVisible = !indoor && birdAlpha > 0.02;
    birdL.visible = birdR.visible = birdsVisible;
    if (birdsVisible) {
      for (let i = 0; i < BIRDS; i++) {
        const flock = flocks[(i / 6) | 0];
        const slot = i % 6;
        const a = flock.phase + time * flock.speed * flock.dir
          + (slot - 2.5) * 0.045 + birdSeed[i * 3] * 0.02;
        const radius = flock.radius + Math.abs(slot - 2.5) * 2.6 + birdSeed[i * 3 + 1] * 3;
        const y = anchor.y + flock.height + (slot % 3) * 1.6
          + Math.sin(time * 0.7 + i * 1.7) * 1.4;
        vec.set(anchor.x + Math.cos(a) * radius, y, anchor.z + Math.sin(a) * radius);
        const yaw = Math.atan2(-Math.sin(a) * flock.dir, Math.cos(a) * flock.dir);
        const glide = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 0.45 + i * 2.3));
        const flap = Math.sin(time * 7 + i * 1.31) * 0.65 * glide;
        const bank = -0.28 * flock.dir;
        // Wing geometry spans 4.6 tip-to-tip; this scale keeps birds at
        // ~1.9-2.9 wingspan (large bird, not a pterodactyl) at flock range.
        const s = 0.42 + birdSeed[i * 3 + 2] * 0.22;
        scl.set(s, s, s);
        euler.set(0, yaw, bank + flap);
        quat.setFromEuler(euler);
        m4.compose(vec, quat, scl);
        birdR.setMatrixAt(i, m4);
        euler.set(0, yaw, bank - flap);
        quat.setFromEuler(euler);
        m4.compose(vec, quat, scl);
        birdL.setMatrixAt(i, m4);
      }
      birdL.instanceMatrix.needsUpdate = true;
      birdR.instanceMatrix.needsUpdate = true;
    }

    // Butterflies: emerald + daylight only, fluttering near the player.
    // Fade out well before dusk (gone by dayF ~0.65, sun still up) so the
    // unlit wings never glow as bright shards against evening light.
    const flyDay = smoothstep(0.65, 0.95, dayF);
    const wantFly = region === 'emerald' ? flyDay * (1 - intensity) : 0;
    flyAlpha += (wantFly - flyAlpha) * (dt > 0 ? 1 - Math.exp(-dt * 1.2) : 1);
    flyMat.opacity = clamp(flyAlpha, 0, 1) * 0.85; // slight translucency
    flyBodyMat.opacity = clamp(flyAlpha, 0, 1) * 0.9;
    const fliesVisible = !indoor && flyMat.opacity > 0.02;
    flyL.visible = flyR.visible = flyBody.visible = fliesVisible;
    if (fliesVisible) {
      for (let i = 0; i < FLIES; i++) {
        const s0 = flySeed[i * 4], s1 = flySeed[i * 4 + 1],
          s2 = flySeed[i * 4 + 2], s3 = flySeed[i * 4 + 3];
        const cx = px + Math.sin(time * (0.1 + s0 * 0.08) + s1 * 40) * (7 + s2 * 9);
        const cz = pz + Math.cos(time * (0.09 + s1 * 0.07) + s0 * 40) * (7 + s3 * 9);
        const a = time * (0.7 + s2 * 0.7) + s3 * 40;
        const r = 1.2 + s0 * 2.2;
        vec.set(
          cx + Math.cos(a) * r,
          py + 1.1 + s1 * 1.6 + Math.sin(time * 2.4 + s2 * 40) * 0.45,
          cz + Math.sin(a) * r,
        );
        const yaw = Math.atan2(-Math.sin(a), Math.cos(a));
        const flap = 0.2 + Math.abs(Math.sin(time * 16 + s0 * 40)) * 0.9;
        const fs = 0.92 + s3 * 0.2; // wingspan ~0.35-0.43 (geometry is final-size)
        scl.set(fs, fs, fs);
        euler.set(0, yaw, flap);
        quat.setFromEuler(euler);
        m4.compose(vec, quat, scl);
        flyR.setMatrixAt(i, m4);
        euler.set(0, yaw, -flap);
        quat.setFromEuler(euler);
        m4.compose(vec, quat, scl);
        flyL.setMatrixAt(i, m4);
        euler.set(0, yaw, 0); // body stays level between the flapping wings
        quat.setFromEuler(euler);
        m4.compose(vec, quat, scl);
        flyBody.setMatrixAt(i, m4);
      }
      flyL.instanceMatrix.needsUpdate = true;
      flyR.instanceMatrix.needsUpdate = true;
      flyBody.instanceMatrix.needsUpdate = true;
    }

    // Fireflies at night (strongest in emerald / sky)
    const ffRegion = region === 'emerald' ? 1 : region === 'sky' ? 0.65
      : region === 'frozen' ? 0.2 : 0.35;
    const wantFf = Math.max(nightF, L.glow*0.85) * ffRegion;
    ffAlpha += (wantFf - ffAlpha) * (dt > 0 ? 1 - Math.exp(-dt * 0.9) : 1);
    ffMat.opacity = clamp(ffAlpha, 0, 1)
      * (0.65 + 0.35 * Math.sin(time * 2.1)); // collective breathing glow
    fireflies.visible = !indoor && ffMat.opacity > 0.015;
    if (fireflies.visible) {
      fireflies.position.set(px, py, pz);
      for (let i = 0; i < FF; i++) {
        const s0 = ffSeed[i * 4], s1 = ffSeed[i * 4 + 1],
          s2 = ffSeed[i * 4 + 2], s3 = ffSeed[i * 4 + 3];
        const j = i * 3;
        ffPos[j] = (s0 * 2 - 1) * 26 + Math.sin(time * (0.3 + s2 * 0.4) + s1 * 40) * 3;
        ffPos[j + 1] = 0.6 + s1 * 4.5 + Math.sin(time * (0.5 + s3 * 0.6) + s0 * 40) * 0.8;
        ffPos[j + 2] = (s2 * 2 - 1) * 26 + Math.cos(time * (0.25 + s0 * 0.4) + s3 * 40) * 3;
      }
      ffGeo.attributes.position.needsUpdate = true;
    }

    motes.visible=!indoor;moteMat.opacity=indoor?0:0.12+0.28*L.glow;
    if(motes.visible){motes.position.set(px,py,pz);for(let i=0;i<MOTES;i++){const j=i*3;motePos[j]=(moteSeed[j]*2-1)*34+Math.sin(time*.25+moteSeed[j+1]*40)*2;motePos[j+1]=.5+moteSeed[j+1]*9+Math.sin(time*.4+moteSeed[j]*40)*.7;motePos[j+2]=(moteSeed[j+2]*2-1)*34;}moteGeo.attributes.position.needsUpdate=true;}
    // Cloud layer drifts/rotates above the player, tinted by phase+region
    cloudGroup.position.set(px, 0, pz);
    cloudGroup.rotation.y = time * 0.0045;
    cloudMat.color.copy(cur.cloud).lerp(NIGHT_HEMI, nightF * 0.72).lerp(DUSK_FOG, duskF * 0.3);
    cloudMat.emissive.copy(cloudMat.color).multiplyScalar(0.32);
    cloudMat.opacity = indoor ? 0 : 0.34 + 0.3 * intensity + 0.12 * dayF;
    cloudGroup.visible = !indoor;

    // Ambience crossfade target (throttled; region/phase changes are instant)
    audioTimer -= dt;
    if (audioTimer <= 0 || phase !== lastPhase) {
      audioTimer = 0.5;
      lastPhase = phase;
      let lvl = pal.audio * (1 + 0.35 * intensity);
      if (region === 'emerald' && isNight) lvl *= 0.4; // birds sleep
      audio.setRegion(region, lvl);
    }

    result.phase = phase;
    result.weather = weather.type;
    result.intensity = intensity;
    result.isNight = isNight; result.exposure = L.exposure; result.lighting = L.name;
    return result;
  }

  return {
    update,
    group,
    setMuted(m) { audio.setMuted(m); },
    setIndoor(v) { indoor = !!v; },
    get indoor() { return indoor; },
    resumeAudio() { audio.resume(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      audio.dispose();
      scene.remove(group);
      const geos = new Set(), mats = new Set();
      group.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        if (o.material) mats.add(o.material);
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      dotTex?.dispose();
      // Restore the scene's original fog/lights.
      fog.color.copy(original.fogColor);
      if (fog.isFogExp2) fog.density = original.fogDensity;
      else { fog.near = original.fogNear; fog.far = original.fogFar; }
      for (const rec of original.lights) {
        rec.l.color.copy(rec.color);
        rec.l.intensity = rec.intensity;
        if (rec.ground) rec.l.groundColor.copy(rec.ground);
      }
    },
  };
}
