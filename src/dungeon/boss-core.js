// Dragon Legends V9 Stage 8 — dungeon boss designs + brain (pure).
//
// Each of the five dungeon bosses is a distinct encounter, not a stat
// block: a themed intro, three phases (100% / 66% / 33%), a pattern table
// that unlocks new moves per phase, telegraphed specials (every pattern
// winds up visibly before it lands, so it can be dodged), damage
// reactions (heavy hits build stagger and can interrupt a telegraph),
// and an enrage in the final phase. The runtime (combat.js) renders and
// resolves the patterns; this module decides them, so phase/pattern
// behaviour is unit-testable without THREE.
//
// Pattern kinds the runtime resolves:
//   slam   radial AoE around the boss
//   nova   wider radial AoE + elemental status
//   charge straight-line rush at the target
//   leap   jump to the target, slam on landing
//   volley aimed projectiles at player/dragon
//   spiral radial projectile ring
//   zones  telegraphed ground circles that erupt after a delay
//   cone   elemental breath cone in front of the boss
//   summon call/revive themed minions (capped)
//   teleport vanish and strike behind the target (shadow boss)

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, f = 0) => (Number.isFinite(v) ? v : f);

const P = (id, name, kind, phase, o = {}) => Object.freeze({
  id, name, kind, phase,
  telegraph: o.telegraph ?? 0.85,     // visible wind-up before it lands
  cooldown: o.cooldown ?? 7,          // per-pattern reuse delay
  damageMul: o.damageMul ?? 1.15,     // × boss base damage
  radius: o.radius ?? 9,
  range: o.range ?? 26,               // only chosen inside this distance
  minRange: o.minRange ?? 0,
  projectiles: o.projectiles ?? 0,
  status: o.status ?? null,           // elemental rider on hit
  knockback: o.knockback ?? 0,
  weight: o.weight ?? 1,
});

export const BOSS_DESIGNS = Object.freeze({
  'mossy-hollow': Object.freeze({
    dungeonId: 'mossy-hollow', element: 'Nature', color: '#7dd87d',
    title: 'BRIARHEART, THE HOLLOW ROOT',
    intro: ['Roots drag themselves across the arena floor…',
      'Something ancient opens one green eye in the dark.'],
    deathLine: 'The Hollow Root withers. Sunlight finds the hollow again.',
    anim: { idle: 'sway', telegraph: 'rear', phase: 'bloom' },
    patterns: [
      P('briar-slam', 'Briar Slam', 'slam', 1, { radius: 9.5, damageMul: 1.25, range: 11 }),
      P('thorn-volley', 'Thorn Volley', 'volley', 1, { projectiles: 5, status: 'poison', minRange: 8 }),
      P('root-snare', 'Root Snare', 'zones', 2, { radius: 4.2, status: 'root', telegraph: 1.05, damageMul: 0.8 }),
      P('spore-nova', 'Spore Nova', 'nova', 2, { radius: 12, status: 'poison', damageMul: 0.95 }),
      P('summon-thorns', 'Call of Thorns', 'summon', 3, { cooldown: 16, telegraph: 1.1, damageMul: 0 }),
      P('heartquake', 'Heartquake', 'leap', 3, { radius: 10.5, damageMul: 1.45, telegraph: 1.0 }),
    ],
  }),
  'frostfall-crypt': Object.freeze({
    dungeonId: 'frostfall-crypt', element: 'Ice', color: '#8fe8ff',
    title: 'THE RIME REVENANT',
    intro: ['The tomb air turns to knives of cold…',
      'A crown of ice rises from the frozen throne.'],
    deathLine: 'The Revenant shatters into harmless snow.',
    anim: { idle: 'hover', telegraph: 'raise', phase: 'shatter' },
    patterns: [
      P('glacial-volley', 'Glacial Volley', 'volley', 1, { projectiles: 5, status: 'freeze', minRange: 8 }),
      P('frost-nova', 'Frost Nova', 'nova', 1, { radius: 11, status: 'freeze', damageMul: 1.0, range: 13 }),
      P('ice-spikes', 'Ice Spike Eruption', 'zones', 2, { radius: 4, status: 'freeze', telegraph: 0.95, damageMul: 1.1 }),
      P('revenant-charge', 'Revenant Charge', 'charge', 2, { damageMul: 1.3, minRange: 7 }),
      P('blizzard-spiral', 'Blizzard Spiral', 'spiral', 3, { projectiles: 14, status: 'freeze', damageMul: 0.75, telegraph: 1.1 }),
      P('absolute-zero', 'Absolute Zero', 'cone', 3, { radius: 15, status: 'freeze', damageMul: 1.35, telegraph: 1.05 }),
    ],
  }),
  'ember-forge': Object.freeze({
    dungeonId: 'ember-forge', element: 'Fire', color: '#ff8a3d',
    title: 'MAGMORATH, THE FORGEMASTER',
    intro: ['The great bellows breathe on their own…',
      'Magmorath lifts a hammer the size of a door.'],
    deathLine: 'The Forgemaster cools to black stone. The forge is yours.',
    anim: { idle: 'stomp', telegraph: 'hammer-raise', phase: 'ignite' },
    patterns: [
      P('forge-slam', 'Forge Slam', 'slam', 1, { radius: 10, status: 'burn', damageMul: 1.3, range: 12 }),
      P('cinder-volley', 'Cinder Volley', 'volley', 1, { projectiles: 6, status: 'burn', minRange: 8 }),
      P('magma-vents', 'Magma Vents', 'zones', 2, { radius: 4.4, status: 'burn', telegraph: 0.95, damageMul: 1.15 }),
      P('bellows-breath', 'Bellows Breath', 'cone', 2, { radius: 15, status: 'burn', damageMul: 1.25, telegraph: 1.0 }),
      P('anvil-charge', 'Anvil Charge', 'charge', 3, { damageMul: 1.45, knockback: 5, minRange: 7 }),
      P('eruption', 'Eruption', 'nova', 3, { radius: 13.5, status: 'burn', damageMul: 1.2, telegraph: 1.15 }),
    ],
  }),
  'sunken-tomb': Object.freeze({
    dungeonId: 'sunken-tomb', element: 'Shadow', color: '#2fe0c8',
    title: 'KHAEMWASET, THE SUNKEN PHARAOH',
    intro: ['Tide pours upward, against gravity…',
      'The Abyss remembers being worshipped. He insists.'],
    deathLine: 'The Abyss bows, at last, and rests.',
    anim: { idle: 'regal', telegraph: 'curse-raise', phase: 'sandstorm' },
    patterns: [
      P('curse-volley', 'Brine Volley', 'volley', 1, { projectiles: 5, status: 'weaken', minRange: 8 }),
      P('tomb-slam', 'Trench Slam', 'slam', 1, { radius: 9.5, status: 'poison', damageMul: 1.25, range: 11 }),
      P('scarab-swarm', 'Eel Swarm', 'summon', 2, { cooldown: 15, telegraph: 1.05, damageMul: 0 }),
      P('sand-nova', 'Tidal Nova', 'nova', 2, { radius: 12, status: 'weaken', damageMul: 1.0, knockback: 3 }),
      P('phantom-strike', 'Phantom Strike', 'teleport', 3, { damageMul: 1.4, telegraph: 0.8, minRange: 5 }),
      P('burial-zones', 'Whirlpool Ground', 'zones', 3, { radius: 4.4, status: 'poison', telegraph: 1.0, damageMul: 1.15 }),
    ],
  }),
  'sky-temple': Object.freeze({
    dungeonId: 'sky-temple', element: 'Lightning', color: '#2fe0c8',
    title: 'ASTRAEL, THE TEMPEST WARDEN',
    intro: ['Every bell in the temple rings at once…',
      'Astrael descends on a column of stormlight.'],
    deathLine: 'The storm breaks. The temple bells fall silent, grateful.',
    anim: { idle: 'hover', telegraph: 'charge-lightning', phase: 'tempest' },
    patterns: [
      P('storm-volley', 'Storm Volley', 'volley', 1, { projectiles: 6, status: 'stun', minRange: 8 }),
      P('tempest-nova', 'Tempest Nova', 'nova', 1, { radius: 11.5, status: 'stun', damageMul: 1.0, knockback: 4.5, range: 13 }),
      P('sky-leap', 'Skyfall Leap', 'leap', 2, { radius: 10, status: 'stun', damageMul: 1.35, telegraph: 0.95 }),
      P('lightning-zones', 'Lightning Strikes', 'zones', 2, { radius: 4, status: 'stun', telegraph: 0.9, damageMul: 1.1 }),
      P('tempest-spiral', 'Tempest Spiral', 'spiral', 3, { projectiles: 16, status: 'stun', damageMul: 0.75, telegraph: 1.1 }),
      P('warden-charge', 'Warden Charge', 'charge', 3, { damageMul: 1.45, knockback: 5, minRange: 7 }),
    ],
  }),
});

export const bossDesignFor = (defOrId) =>
  BOSS_DESIGNS[typeof defOrId === 'string' ? defOrId : defOrId?.id] ?? null;

/** Phase from HP fraction: >66% → 1, >33% → 2, else 3. */
export function bossPhaseFor(hpFrac) {
  const f = clamp(finite(hpFrac, 1), 0, 1);
  return f > 0.7 ? 1 : f > 0.3 ? 2 : 3;
}

/**
 * Boss brain. update(dt, ctx) ctx: { hpFrac, dist, los, engaged,
 *   targetKind, minionsAlive } → { events, pattern, phase, enraged,
 *   telegraphing } where events may contain:
 *   {type:'intro'} {type:'phase',phase} {type:'telegraph',pattern}
 *   {type:'execute',pattern} {type:'enrage'}
 * onDamage(amount,{heavy,source}) → {staggered, interrupted} damage
 * reaction: accumulated damage staggers the boss and cancels a telegraph.
 */
export function createBossBrain(design, opts = {}) {
  if (!design?.patterns?.length) throw new RangeError('createBossBrain: design with patterns required');
  let rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  let phase = 1, introduced = false, enraged = false, defeated = false;
  let cooldown = opts.firstPatternDelay ?? 2.6; // breathing room after intro
  let telegraph = null; // {pattern, t}
  let lastPatternId = null;
  const patternCds = new Map();
  let staggerMeter = 0;
  const staggerThreshold = opts.staggerThreshold ?? 150;
  const damageBySource = { player: 0, dragon: 0 };

  const api = {
    design,
    get phase() { return phase; },
    get enraged() { return enraged; },
    get introduced() { return introduced; },
    get telegraphing() { return telegraph?.pattern ?? null; },
    get damageBySource() { return { ...damageBySource }; },
    patternsForPhase(p = phase) {
      return design.patterns.filter((pat) => pat.phase <= p);
    },
    onDamage(amount, { heavy = false, source = null } = {}) {
      const dmg = Math.max(0, finite(amount));
      if (source === 'player' || source === 'dragon')
        damageBySource[source] += dmg;
      staggerMeter += dmg * (heavy ? 1.7 : 1);
      let staggered = false, interrupted = false;
      if (staggerMeter >= staggerThreshold && !defeated) {
        staggerMeter = 0;
        staggered = true;
        if (telegraph) { interrupted = true; telegraph = null; cooldown = Math.max(cooldown, 1.6); }
      }
      return { staggered, interrupted };
    },
    markDefeated() { defeated = true; telegraph = null; },
    interrupt() { // wind disruption / stagger breaks a telegraph
      if (!telegraph) return false;
      telegraph = null; cooldown = Math.max(cooldown, 1.6); return true;
    },
    reset() {
      phase = 1; introduced = false; enraged = false; defeated = false;
      cooldown = opts.firstPatternDelay ?? 2.6; telegraph = null;
      lastPatternId = null; patternCds.clear(); staggerMeter = 0;
      damageBySource.player = 0; damageBySource.dragon = 0;
    },
    update(dt, ctx = {}) {
      const step = Math.max(0, finite(dt));
      const events = [];
      if (defeated || step <= 0)
        return { events, pattern: null, phase, enraged, telegraphing: null };
      staggerMeter = Math.max(0, staggerMeter - step * 16);
      for (const [id, t] of patternCds) patternCds.set(id, Math.max(0, t - step));

      const hpFrac = clamp(finite(ctx.hpFrac, 1), 0, 1);
      const nextPhase = bossPhaseFor(hpFrac);
      if (ctx.engaged && !introduced) {
        introduced = true;
        events.push({ type: 'intro', design });
      }
      if (nextPhase > phase) {
        phase = nextPhase;
        telegraph = null; // phase change interrupts, fairly
        cooldown = Math.max(cooldown, 1.8);
        events.push({ type: 'phase', phase, design });
      }
      if (!enraged && hpFrac <= 0.3 && introduced) {
        enraged = true;
        events.push({ type: 'enrage', design });
      }
      if (!ctx.engaged || !introduced)
        return { events, pattern: null, phase, enraged, telegraphing: null };

      if (telegraph) {
        telegraph.t -= step;
        if (telegraph.t <= 0) {
          const pattern = telegraph.pattern;
          telegraph = null;
          cooldown = (opts.patternGap ?? 3.4) * (enraged ? 0.68 : 1) *
            (phase === 3 ? 0.85 : 1);
          events.push({ type: 'execute', pattern });
          return { events, pattern, phase, enraged, telegraphing: null };
        }
        return { events, pattern: null, phase, enraged,
          telegraphing: telegraph.pattern };
      }

      cooldown -= step;
      const dist = finite(ctx.dist, Infinity);
      if (cooldown <= 0 && ctx.los !== false && dist <= 30) {
        const pool = api.patternsForPhase().filter((pat) =>
          (patternCds.get(pat.id) ?? 0) <= 0 &&
          dist <= pat.range && dist >= pat.minRange &&
          pat.id !== lastPatternId &&
          (pat.kind !== 'summon' || (ctx.minionsAlive ?? 0) < 3));
        if (pool.length) {
          const total = pool.reduce((s, pat) => s + pat.weight, 0);
          let roll = clamp(finite(rng(), 0), 0, 0.999999) * total;
          let chosen = pool[pool.length - 1];
          for (const pat of pool) { roll -= pat.weight; if (roll <= 0) { chosen = pat; break; } }
          lastPatternId = chosen.id;
          patternCds.set(chosen.id, chosen.cooldown * (enraged ? 0.75 : 1));
          telegraph = { pattern: chosen, t: chosen.telegraph };
          events.push({ type: 'telegraph', pattern: chosen });
          return { events, pattern: null, phase, enraged,
            telegraphing: chosen };
        }
        cooldown = 0.6; // nothing in range yet; re-check soon
      }
      return { events, pattern: null, phase, enraged, telegraphing: null };
    },
  };
  return api;
}
