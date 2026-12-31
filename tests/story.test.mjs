// Run: node --test tests/story.test.mjs
// THE FALL OF THE DRAGON KINGDOM: story chain, legendary quests, wardens,
// story bosses, world.story state, and save migration.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  NPCS, QUESTS, STORY_BOSSES, REGION_IDS,
  defaultWorldState, sanitizeWorldState,
  questStatus, acceptQuest, progressEvent,
} from '../src/adventure/core.js';
import {
  SAVE_KEY, createSave, addDragon, setActive, markDiscovered,
} from '../src/dragon/save.js';

const questById = new Map(QUESTS.map((q) => [q.id, q]));
const npcById = new Map(NPCS.map((n) => [n.id, n]));
const LEGENDARIES = ['verdant', 'frostbane', 'inferno', 'eclipse', 'stormwing'];
const storyIds = Array.from({ length: 12 }, (_, i) => `story-${String(i + 1).padStart(2, '0')}`);

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

test('12 story quests: sequential prereq chain, kind main, story flag, scaling rewards', () => {
  const story = storyIds.map((id) => questById.get(id));
  assert.ok(story.every(Boolean), 'story-01..story-12 all exist');
  assert.equal(QUESTS.filter((q) => /^story-\d+$/.test(q.id)).length, 12);
  assert.equal(story[0].prereq, 'main-01-meet-trainer');
  for (let i = 0; i < story.length; i += 1) {
    const q = story[i];
    assert.equal(q.kind, 'main', q.id);
    assert.equal(q.story, true, q.id);
    assert.ok(q.title && q.description.length > 40, q.id);
    if (i > 0) assert.equal(q.prereq, storyIds[i - 1], `${q.id} prereq`);
    assert.ok(questById.has(q.prereq), `${q.id} prereq exists`);
    assert.ok(q.objectives.length >= 1, q.id);
    for (const o of q.objectives) {
      assert.match(o.event, /^[a-z]+:[a-z0-9-]+$/, o.event);
      assert.equal(o.target, o.event.split(':')[1], o.event);
      if (o.event.startsWith('talk:')) assert.ok(npcById.has(o.target), o.event);
      if (o.event.startsWith('discover:')) assert.ok(REGION_IDS.includes(o.target), o.event);
    }
    if (i > 0) assert.ok(q.reward.xp > story[i - 1].reward.xp, `${q.id} xp scales up`);
    assert.ok(q.reward.coins > 0 && q.reward.crystals > 0, q.id);
  }
  // Arc beats: every legendary awakens, every regional boss + final boss falls.
  const events = story.flatMap((q) => q.objectives.map((o) => o.event));
  for (const id of LEGENDARIES) assert.ok(events.includes(`hatch:${id}`), `hatch:${id}`);
  for (const region of REGION_IDS) assert.ok(events.includes(`defeat:boss-${region}`), `boss-${region}`);
  assert.ok(events.includes('defeat:final-boss'));
  assert.ok(events.includes('dungeon:sky-temple'), 'gather at the sky temple');
  assert.ok(events.some((e) => e.startsWith('collect:')), 'a collect objective');
  assert.ok(events.includes('kill:any'));
  assert.match(story[11].description, /Vharok, the Hollow King/);
});

test('5 legendary discovery quests: kind dragon, hatch objective, story prereq', () => {
  for (const id of LEGENDARIES) {
    const q = questById.get(`legend-${id}`);
    assert.ok(q, `legend-${id} exists`);
    assert.equal(q.kind, 'dragon', q.id);
    assert.ok(q.objectives.some((o) => o.event === `hatch:${id}`), q.id);
    assert.ok(q.objectives.some((o) => o.event.startsWith('discover:')), q.id);
    assert.ok(storyIds.includes(q.prereq), `${q.id} prereq is a story quest`);
    assert.ok(q.reward.xp > 0 && q.reward.coins > 0 && q.reward.crystals > 0, q.id);
  }
  assert.equal(QUESTS.filter((q) => q.id.startsWith('legend-')).length, 5);
});

test('STORY_BOSSES: 5 regional + 1 final, unique, complete, sensible positions', () => {
  assert.equal(STORY_BOSSES.length, 6);
  assert.equal(new Set(STORY_BOSSES.map((b) => b.id)).size, 6);
  assert.deepEqual(
    STORY_BOSSES.map((b) => b.id),
    ['boss-emerald', 'boss-frozen', 'boss-volcanic', 'boss-desert', 'boss-sky', 'final-boss'],
  );
  const kinds = new Set(['wolf', 'goblin', 'guardian', 'shade', 'boss']);
  for (const boss of STORY_BOSSES) {
    assert.ok(boss.name && REGION_IDS.includes(boss.region), boss.id);
    assert.ok(kinds.has(boss.kind), boss.id);
    for (const key of ['x', 'z', 'hp', 'damage', 'xp', 'coins', 'crystals', 'scale']) {
      assert.ok(Number.isFinite(boss[key]) && boss[key] !== 0, `${boss.id}.${key}`);
    }
    assert.ok(boss.hp > 0 && boss.damage > 0 && boss.speed > 0, boss.id);
    assert.match(boss.color, /^#[0-9a-f]{6}$/i, boss.id);
    assert.ok(typeof boss.rewardItem === 'string' && boss.rewardItem, boss.id);
    assert.ok(Array.isArray(boss.intro) && boss.intro.length >= 2, boss.id);
    assert.ok(boss.intro.every((line) => typeof line === 'string' && line.length > 0), boss.id);
  }
  // One regional boss per region; hp/damage scale along the arc.
  assert.deepEqual(STORY_BOSSES.slice(0, 5).map((b) => b.region), REGION_IDS);
  for (let i = 1; i < STORY_BOSSES.length; i += 1) {
    assert.ok(STORY_BOSSES[i].hp > STORY_BOSSES[i - 1].hp, 'hp scales');
    assert.ok(STORY_BOSSES[i].damage > STORY_BOSSES[i - 1].damage, 'damage scales');
  }
  const byId = Object.fromEntries(STORY_BOSSES.map((b) => [b.id, b]));
  assert.deepEqual([byId['boss-emerald'].x, byId['boss-emerald'].z], [-70, -55]);
  assert.deepEqual([byId['boss-frozen'].x, byId['boss-frozen'].z], [45, -270]);
  assert.deepEqual([byId['boss-volcanic'].x, byId['boss-volcanic'].z], [-285, -15]);
  assert.deepEqual([byId['boss-desert'].x, byId['boss-desert'].z], [290, 95]);
  assert.deepEqual([byId['boss-sky'].x, byId['boss-sky'].y, byId['boss-sky'].z], [80, 36, 30]);
  const final = byId['final-boss'];
  assert.equal(final.final, true);
  assert.match(final.name, /Vharok, the Hollow King/);
  assert.ok(!/Ancient Shadow Guardian/.test(final.name), 'distinct from the temple guardian');
  assert.ok(Number.isFinite(final.y), 'final boss carries a y (castle)');
  assert.equal(STORY_BOSSES.filter((b) => b.final).length, 1);
});

test('new NPCs: spirit guide + 5 regional wardens, questIds exist, 3 dialogue lines', () => {
  const wardens = ['rowan', 'isolde', 'ignis', 'sahra', 'kaia'].map((id) => npcById.get(id));
  assert.ok(wardens.every(Boolean), 'five wardens exist');
  assert.deepEqual(wardens.map((n) => n.region), REGION_IDS, 'one warden per region');
  const guide = npcById.get('aurelia');
  assert.ok(guide && guide.role === 'royal', 'royal/spirit guide exists');
  for (const npc of [guide, ...wardens]) {
    assert.equal(npc.dialogue.length, 3, npc.id);
    assert.ok(npc.description && npc.colors.robe && npc.colors.accent, npc.id);
    assert.ok(questById.has(npc.questId), `${npc.id} questId ${npc.questId} exists`);
    assert.ok(storyIds.includes(npc.questId), `${npc.id} points at a story quest`);
    if (npc.region === 'sky') assert.ok(npc.y >= 60 && npc.y <= 66, npc.id);
  }
  // Every NPC questId in the whole catalogue resolves.
  for (const npc of NPCS) {
    if (npc.questId !== undefined) assert.ok(questById.has(npc.questId), npc.id);
  }
  assert.equal(new Set(NPCS.map((n) => n.id)).size, NPCS.length, 'npc ids unique');
});

test('world.story: defaults, sanitize preserves + validates, junk repaired', () => {
  assert.deepEqual(defaultWorldState().story, { bosses: [], cinematics: [], finalBoss: false });
  const kept = sanitizeWorldState({
    story: {
      bosses: ['boss-frozen', 'boss-frozen', 'boss-atlantis', 7, null],
      cinematics: ['intro-fall', 'intro-fall', 'bad id!', 3],
      finalBoss: false,
    },
  });
  assert.deepEqual(kept.story, { bosses: ['boss-frozen'], cinematics: ['intro-fall'], finalBoss: false });
  // finalBoss flag and bosses list stay in sync both ways.
  assert.deepEqual(
    sanitizeWorldState({ story: { bosses: ['final-boss'], cinematics: [], finalBoss: false } }).story,
    { bosses: ['final-boss'], cinematics: [], finalBoss: true },
  );
  assert.deepEqual(
    sanitizeWorldState({ story: { bosses: [], cinematics: [], finalBoss: true } }).story.bosses,
    ['final-boss'],
  );
  for (const junk of [undefined, null, 'story', 42, [], { bosses: 'boss-frozen' }]) {
    assert.deepEqual(sanitizeWorldState({ story: junk }).story,
      { bosses: [], cinematics: [], finalBoss: false }, JSON.stringify(junk));
  }
  assert.deepEqual(sanitizeWorldState(kept), kept, 'idempotent');
});

test('progressEvent defeat:boss-frozen / defeat:final-boss records into world.story', () => {
  const state = defaultWorldState();
  progressEvent(state, 'defeat:boss-frozen');
  assert.deepEqual(state.story.bosses, ['boss-frozen']);
  assert.equal(state.story.finalBoss, false);
  progressEvent(state, 'defeat:boss-frozen'); // idempotent
  progressEvent(state, 'defeat:boss'); // pre-existing temple boss: not a story boss
  progressEvent(state, 'defeat:guardian');
  assert.deepEqual(state.story.bosses, ['boss-frozen']);
  progressEvent(state, 'defeat:final-boss');
  assert.equal(state.story.finalBoss, true);
  assert.ok(state.story.bosses.includes('final-boss'));
  // Survives a sanitize / JSON round-trip.
  const restored = sanitizeWorldState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored.story, state.story);
});

test('story quest accept/progress flow (story-01 -> story-02 unlocks)', () => {
  const state = sanitizeWorldState({ completedQuests: ['main-01-meet-trainer'] });
  assert.equal(questStatus(state, 'story-01'), 'available');
  assert.equal(questStatus(state, 'story-02'), 'locked');
  assert.equal(acceptQuest(state, 'story-02'), false, 'locked cannot accept');
  assert.equal(acceptQuest(state, 'story-01'), true);
  let result = progressEvent(state, 'talk:aurelia');
  assert.deepEqual(result.completed, [], 'scroll objective still open');
  assert.ok(state.npcsMet.includes('aurelia'));
  result = progressEvent(state, 'collect:whisper-scroll');
  assert.deepEqual(result.completed.map((q) => q.id), ['story-01']);
  assert.deepEqual(result.rewards, questById.get('story-01').reward);
  assert.equal(questStatus(state, 'story-01'), 'completed');
  assert.equal(questStatus(state, 'story-02'), 'available');
  assert.equal(questStatus(state, 'legend-verdant'), 'available');
  // A boss quest progresses and records the boss in one event.
  const bossState = sanitizeWorldState({ completedQuests: ['main-01-meet-trainer', 'story-01', 'story-02'] });
  assert.equal(acceptQuest(bossState, 'story-03'), true);
  result = progressEvent(bossState, 'defeat:boss-emerald');
  assert.deepEqual(result.completed.map((q) => q.id), ['story-03']);
  assert.deepEqual(bossState.story.bosses, ['boss-emerald']);
});

test('save: old save migrates (story + zephyraProg + dragon level/xp defaults)', () => {
  const storage = fakeStorage({
    [SAVE_KEY]: JSON.stringify({
      discovered: ['emberwing'],
      dragons: [{ id: 'd1', name: 'Pip', speciesId: 'emberwing', rarity: 'Rare' },
        { id: 'd2', name: 'Old', level: 0, xp: -50 },
        { id: 'd3', name: 'Vet', level: 7.9, xp: 123.4, eggId: 'ember' }],
      activeId: 'd1', zephyraFriend: true,
      combat: { level: 4, xp: 20, coins: 99, crystals: 3, kills: 7, bossDefeated: true, rareRewards: 1, rareItems: [] },
      world: { regions: ['emerald', 'frozen'], completedQuests: ['main-01-meet-trainer'] },
    }),
  });
  const save = createSave(storage);
  const s = save.load();
  assert.deepEqual(s.world.story, { bosses: [], cinematics: [], finalBoss: false });
  assert.deepEqual(s.zephyraProg, { level: 1, xp: 0 });
  assert.deepEqual(s.dragons[0], { id: 'd1', name: 'Pip', speciesId: 'emberwing', rarity: 'Rare', level: 1, xp: 0 });
  assert.deepEqual([s.dragons[1].level, s.dragons[1].xp], [1, 0], 'clamped to level>=1, xp>=0');
  assert.deepEqual([s.dragons[2].level, s.dragons[2].xp, s.dragons[2].eggId], [7, 123, 'ember'],
    'valid progression + other fields preserved');
  assert.equal(s.combat.coins, 99);
  assert.ok(s.world.regions.includes('frozen'), 'existing world progress kept');
  // Junk zephyraProg repairs; valid values preserved.
  const junk = createSave(fakeStorage({ [SAVE_KEY]: JSON.stringify({ zephyraProg: { level: 'x', xp: -1 } }) })).load();
  assert.deepEqual(junk.zephyraProg, { level: 1, xp: 0 });
  const kept = createSave(fakeStorage({ [SAVE_KEY]: JSON.stringify({ zephyraProg: { level: 5, xp: 42 } }) })).load();
  assert.deepEqual(kept.zephyraProg, { level: 5, xp: 42 });
  assert.deepEqual(createSave(fakeStorage()).load().zephyraProg, { level: 1, xp: 0 });
});

test('save helpers preserve world.story + zephyraProg (no world overwrite)', () => {
  const storage = fakeStorage();
  const save = createSave(storage);
  const s = save.load();
  progressEvent(s.world, 'defeat:boss-frozen');
  s.world.story.cinematics.push('intro-fall');
  s.zephyraProg = { level: 3, xp: 80 };
  markDiscovered(s, 'frostbane');
  assert.deepEqual(s.world.story.bosses, ['boss-frozen'], 'markDiscovered keeps story');
  addDragon(s, { id: 'd9', speciesId: 'frostbane', name: 'Rime' });
  assert.deepEqual(s.world.story.bosses, ['boss-frozen'], 'addDragon keeps story');
  assert.deepEqual(s.world.story.cinematics, ['intro-fall']);
  assert.deepEqual([s.dragons[0].level, s.dragons[0].xp], [1, 0], 'new dragon gets progression');
  setActive(s, 'd9');
  assert.deepEqual(s.world.story.bosses, ['boss-frozen'], 'setActive keeps story');
  assert.deepEqual(s.zephyraProg, { level: 3, xp: 80 }, 'zephyraProg survives helpers');
  assert.equal(save.persist(s), true);
  const reloaded = createSave(storage).load();
  assert.deepEqual(reloaded.world.story, s.world.story);
  assert.deepEqual(reloaded.zephyraProg, { level: 3, xp: 80 });
  assert.deepEqual(reloaded, s, 'full round-trip');
});
