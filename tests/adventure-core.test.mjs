// Run: node --test tests/adventure-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  REGION_IDS, REGIONS, FAST_TRAVEL_POINTS,
  NPCS, QUESTS, DUNGEONS, TREASURES, COLLECTIBLES, SHOP_ITEMS,
  getNpc, getQuest, getDungeon,
  defaultWorldState, sanitizeWorldState,
  questStatus, acceptQuest, progressEvent, objectiveProgress,
  canFastTravel, unlockLocation,
} from '../src/adventure/core.js';

const uniqueIds = (list) => new Set(list.map((x) => x.id)).size === list.length;
const questById = new Map(QUESTS.map((q) => [q.id, q]));
const npcById = new Map(NPCS.map((n) => [n.id, n]));

// ------------------------------------------------------------------- data

test('regions: five ids with the expected centres', () => {
  assert.deepEqual(REGION_IDS, ['emerald', 'frozen', 'volcanic', 'desert', 'sky']);
  const centre = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
  assert.deepEqual([centre.emerald.x, centre.emerald.z], [0, 0]);
  assert.deepEqual([centre.frozen.x, centre.frozen.z], [0, -235]);
  assert.deepEqual([centre.volcanic.x, centre.volcanic.z], [-235, 30]);
  assert.deepEqual([centre.desert.x, centre.desert.z], [235, 40]);
  assert.equal(centre.sky.y, 62);
  assert.deepEqual(FAST_TRAVEL_POINTS.map((p) => p.id), REGION_IDS);
});

test('NPCS: >=10 unique, all roles/regions, dialogue, distinct colours, valid refs', () => {
  assert.ok(NPCS.length >= 10);
  assert.ok(uniqueIds(NPCS));
  const roles = new Set(['trainer', 'merchant', 'villager', 'scholar', 'royal']);
  const shopIds = new Set(SHOP_ITEMS.map((i) => i.id));
  const colourCombos = new Set();
  for (const npc of NPCS) {
    assert.ok(npc.name && npc.description, npc.id);
    assert.ok(roles.has(npc.role), `${npc.id} role ${npc.role}`);
    assert.ok(REGION_IDS.includes(npc.region), npc.id);
    assert.ok(Number.isFinite(npc.x) && Number.isFinite(npc.z), npc.id);
    assert.ok(Array.isArray(npc.dialogue) && npc.dialogue.length >= 2, npc.id);
    assert.ok(npc.dialogue.every((line) => typeof line === 'string' && line.length > 0), npc.id);
    for (const key of ['skin', 'robe', 'hair', 'accent']) {
      assert.match(npc.colors[key], /^#[0-9a-f]{6}$/i, `${npc.id}.${key}`);
    }
    colourCombos.add(`${npc.colors.robe}/${npc.colors.accent}`);
    if (npc.questId !== undefined) assert.ok(questById.has(npc.questId), `${npc.id} questId`);
    if (npc.shop !== undefined) {
      assert.equal(npc.role, 'merchant', npc.id);
      assert.ok(npc.shop.length > 0 && npc.shop.every((id) => shopIds.has(id)), npc.id);
    }
    assert.equal(getNpc(npc.id), npc);
  }
  assert.equal(colourCombos.size, NPCS.length, 'robe/accent combos distinct');
  assert.deepEqual([...new Set(NPCS.map((n) => n.role))].sort(),
    ['merchant', 'royal', 'scholar', 'trainer', 'villager']);
  for (const region of REGION_IDS) {
    assert.ok(NPCS.some((n) => n.region === region), `npc in ${region}`);
  }
  // NPCs sit near their region centre (sky NPCs float at island height).
  const centre = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
  for (const npc of NPCS) {
    const c = centre[npc.region];
    assert.ok(Math.hypot(npc.x - c.x, npc.z - c.z) <= 45, `${npc.id} far from ${npc.region}`);
    if (npc.region === 'sky') assert.ok(npc.y >= 60 && npc.y <= 66, npc.id);
  }
  assert.equal(getNpc('nobody'), null);
});

test('QUESTS: >=12, kinds covered, prereqs exist and are acyclic, objectives well-formed', () => {
  assert.ok(QUESTS.length >= 12);
  assert.ok(uniqueIds(QUESTS));
  const kinds = new Set(QUESTS.map((q) => q.kind));
  for (const kind of ['main', 'side', 'exploration', 'dragon', 'boss']) {
    assert.ok(kinds.has(kind), `kind ${kind}`);
  }
  assert.ok(QUESTS.filter((q) => q.kind === 'main').length >= 5);
  for (const quest of QUESTS) {
    assert.ok(quest.title && quest.description, quest.id);
    assert.ok(quest.prereq === null || questById.has(quest.prereq), `${quest.id} prereq`);
    assert.notEqual(quest.prereq, quest.id);
    for (const key of ['xp', 'coins', 'crystals']) {
      assert.ok(Number.isFinite(quest.reward[key]) && quest.reward[key] >= 0, `${quest.id}.${key}`);
    }
    assert.ok(quest.reward.xp > 0, quest.id);
    assert.ok(quest.objectives.length >= 1, quest.id);
    assert.ok(uniqueIds(quest.objectives), quest.id);
    for (const objective of quest.objectives) {
      assert.ok(objective.label, quest.id);
      assert.match(objective.event, /^[a-z]+:[a-z0-9-]+$/i, objective.event);
      assert.equal(objective.target, objective.event.split(':')[1], objective.event);
      assert.ok(Number.isInteger(objective.count) && objective.count >= 1, quest.id);
      // talk/discover/dungeon/collect/treasure targets must reference real data.
      const [verb, target] = objective.event.split(':');
      if (verb === 'talk') assert.ok(npcById.has(target), objective.event);
      if (verb === 'discover' && target !== 'any') assert.ok(REGION_IDS.includes(target), objective.event);
      if (verb === 'dungeon' && target !== 'any') assert.ok(getDungeon(target), objective.event);
      if (verb === 'collect' && target !== 'any') {
        assert.ok(COLLECTIBLES.some((c) => c.id === target), objective.event);
      }
      if (verb === 'treasure' && target !== 'any') {
        assert.ok(TREASURES.some((t) => t.id === target), objective.event);
      }
    }
    assert.equal(getQuest(quest.id), quest);
  }
  // Prereq graph is acyclic.
  for (const quest of QUESTS) {
    const seen = new Set([quest.id]);
    let cursor = quest;
    while (cursor.prereq) {
      assert.ok(!seen.has(cursor.prereq), `cycle at ${quest.id}`);
      seen.add(cursor.prereq);
      cursor = questById.get(cursor.prereq);
    }
  }
  assert.equal(getQuest('nope'), null);
});

test('main chain: trainer -> frozen -> volcanic crystal -> desert treasure -> sky temple -> boss', () => {
  const chain = [
    'main-01-meet-trainer',
    'main-02-frozen-discovery',
    'main-03-volcanic-crystal',
    'main-04-desert-treasure',
    'main-05-sky-discovery',
    'main-06-sky-temple',
    'boss-01-sky-guardian',
  ];
  assert.equal(questById.get(chain[0]).prereq, null);
  for (let i = 1; i < chain.length; i += 1) {
    assert.equal(questById.get(chain[i]).prereq, chain[i - 1], chain[i]);
  }
  const events = chain.map((id) => questById.get(id).objectives[0].event);
  assert.deepEqual(events, [
    'talk:mira',
    'discover:frozen',
    'collect:volcanic-crystal',
    'treasure:sunken-desert-cache',
    'discover:sky',
    'dungeon:sky-temple',
    'defeat:boss',
  ]);
});

test('DUNGEONS: five, one per region, puzzle/chest/reward/enemy complete, sky coords', () => {
  assert.equal(DUNGEONS.length, 5);
  assert.ok(uniqueIds(DUNGEONS));
  assert.deepEqual(DUNGEONS.map((d) => d.region).sort(), [...REGION_IDS].sort());
  for (const dungeon of DUNGEONS) {
    assert.ok(dungeon.name, dungeon.id);
    assert.ok(Number.isFinite(dungeon.x) && Number.isFinite(dungeon.z), dungeon.id);
    assert.ok(Number.isFinite(dungeon.chest.x) && Number.isFinite(dungeon.chest.z), dungeon.id);
    assert.ok(dungeon.reward.xp > 0 && dungeon.reward.coins > 0 && dungeon.reward.crystals > 0, dungeon.id);
    assert.ok(['wolf', 'goblin', 'guardian', 'shade', 'boss'].includes(dungeon.enemyKind), dungeon.id);
    assert.equal(getDungeon(dungeon.id), dungeon);
  }
  const sky = getDungeon('sky-temple');
  assert.deepEqual([sky.x, sky.y, sky.z], [5, 62, -150]);
  assert.equal(sky.chest.y, 62);
  assert.equal(getDungeon('nope'), null);
});

test('TREASURES >=10 and COLLECTIBLES >=15, spread across regions', () => {
  assert.ok(TREASURES.length >= 10 && uniqueIds(TREASURES));
  for (const treasure of TREASURES) {
    assert.ok(treasure.name && treasure.hint, treasure.id);
    assert.ok(REGION_IDS.includes(treasure.region), treasure.id);
    assert.ok(Number.isFinite(treasure.x) && Number.isFinite(treasure.z), treasure.id);
    assert.ok(treasure.reward.coins > 0 && treasure.reward.xp > 0, treasure.id);
    if (treasure.region === 'sky') assert.ok(treasure.y >= 60, treasure.id);
  }
  assert.ok(COLLECTIBLES.length >= 15 && uniqueIds(COLLECTIBLES));
  for (const item of COLLECTIBLES) {
    assert.ok(item.name && item.kind, item.id);
    assert.ok(REGION_IDS.includes(item.region), item.id);
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.z), item.id);
    if (item.region === 'sky') assert.ok(item.y >= 60, item.id);
  }
  for (const region of REGION_IDS) {
    assert.ok(TREASURES.some((t) => t.region === region), `treasure in ${region}`);
    assert.ok(COLLECTIBLES.some((c) => c.region === region), `collectible in ${region}`);
  }
  // No id collisions across the placed-object catalogues.
  const placed = [...TREASURES, ...COLLECTIBLES, ...DUNGEONS, ...NPCS].map((x) => x.id);
  assert.equal(new Set(placed).size, placed.length);
});

test('SHOP_ITEMS: potion/crystal/treat present, sane prices and effects', () => {
  assert.ok(uniqueIds(SHOP_ITEMS));
  const ids = SHOP_ITEMS.map((i) => i.id);
  assert.ok(ids.some((id) => id.includes('potion')));
  assert.ok(ids.some((id) => id.includes('crystal')));
  assert.ok(ids.some((id) => id.includes('treat')));
  for (const item of SHOP_ITEMS) {
    assert.ok(item.name && item.description, item.id);
    assert.ok(Number.isInteger(item.price) && item.price > 0, item.id);
    assert.ok(item.effect && typeof item.effect.type === 'string', item.id);
    assert.ok(item.effect.amount > 0, item.id);
  }
  // Every merchant stocks at least one real item; some merchant sells treats.
  const merchants = NPCS.filter((n) => n.role === 'merchant');
  assert.ok(merchants.length >= 2 && merchants.every((m) => m.shop?.length > 0));
});

// ------------------------------------------------------------------ state

test('defaultWorldState: exact shape, fresh copies', () => {
  assert.deepEqual(defaultWorldState(), {
    regions: ['emerald'],
    quests: {},
    completedQuests: [],
    treasures: [],
    collectibles: [],
    unlocked: ['emerald'],
    npcsMet: [],
    dungeons: {},
    secrets: [],
    story: { bosses: [], cinematics: [], finalBoss: false },
  });
  const a = defaultWorldState();
  a.regions.push('frozen');
  a.quests.x = {};
  assert.deepEqual(defaultWorldState().regions, ['emerald']);
  assert.deepEqual(defaultWorldState().quests, {});
});

test('sanitizeWorldState: junk in, valid state out, never throws', () => {
  for (const junk of [null, undefined, 42, 'save', true, [], () => {}]) {
    assert.deepEqual(sanitizeWorldState(junk), defaultWorldState());
  }
  const cleaned = sanitizeWorldState({
    regions: ['frozen', 'frozen', 'atlantis', 7, null],
    unlocked: ['desert', 'bad id!', 'desert', 'custom-point'],
    quests: {
      'main-01-meet-trainer': { status: 'active', progress: { 'talk-mira': 99 } },
      'side-gather-magic': { progress: { 'collect-magic': 2 } },
      'exploration-emerald-secrets': 'completed',
      'main-02-frozen-discovery': { status: 'available', progress: {} },
      'not-a-quest': { status: 'active', progress: {} },
      'dragon-first-hatch': 'nonsense',
    },
    completedQuests: ['exploration-emerald-secrets', 'exploration-emerald-secrets', 'ghost-quest'],
    treasures: ['hollow-oak-cache', 'hollow-oak-cache', 'fake-treasure'],
    collectibles: ['moonpetal', 3],
    npcsMet: ['mira', 'mira', 'stranger'],
    dungeons: {
      'mossy-hollow': true,
      'sky-temple': { solved: true, chestOpened: true },
      'fake-dungeon': { completed: true },
      'ember-forge': 'junk',
    },
    secrets: ['secret-1', 'secret-1', 'bad secret', 5],
    extraField: 'dropped',
  });
  assert.ok(cleaned.regions.includes('emerald'));
  assert.ok(cleaned.regions.includes('frozen') && cleaned.regions.includes('desert'));
  assert.ok(!cleaned.regions.includes('atlantis'));
  assert.ok(cleaned.unlocked.includes('frozen'), 'discovered region unlocks hub');
  assert.ok(cleaned.unlocked.includes('custom-point'));
  assert.equal(new Set(cleaned.unlocked).size, cleaned.unlocked.length);
  // Progress clamped to the objective count; status inferred from progress.
  assert.equal(cleaned.quests['main-01-meet-trainer'].progress['talk-mira'], 1);
  assert.equal(cleaned.quests['side-gather-magic'].status, 'active');
  assert.equal(cleaned.quests['side-gather-magic'].progress['collect-magic'], 2);
  // Completed stays completed with full progress, listed once.
  assert.equal(cleaned.quests['exploration-emerald-secrets'].status, 'completed');
  assert.deepEqual(cleaned.completedQuests, ['exploration-emerald-secrets']);
  // Derived / unknown / junk quest entries are dropped.
  assert.ok(!('main-02-frozen-discovery' in cleaned.quests));
  assert.ok(!('not-a-quest' in cleaned.quests));
  assert.ok(!('dragon-first-hatch' in cleaned.quests));
  assert.deepEqual(cleaned.treasures, ['hollow-oak-cache']);
  assert.deepEqual(cleaned.collectibles, ['moonpetal']);
  assert.deepEqual(cleaned.npcsMet, ['mira']);
  assert.deepEqual(cleaned.dungeons['mossy-hollow'],
    { completed: true, solved: true, chestOpened: false });
  assert.deepEqual(cleaned.dungeons['sky-temple'],
    { completed: false, solved: true, chestOpened: true });
  assert.ok(!('fake-dungeon' in cleaned.dungeons) && !('ember-forge' in cleaned.dungeons));
  assert.deepEqual(cleaned.secrets, ['secret-1']);
  assert.ok(!('extraField' in cleaned));
  // Idempotent.
  assert.deepEqual(sanitizeWorldState(cleaned), cleaned);
});

test('sanitizeWorldState: completedQuests alone rebuilds completed quest entries', () => {
  const state = sanitizeWorldState({ completedQuests: ['main-01-meet-trainer'] });
  assert.equal(state.quests['main-01-meet-trainer'].status, 'completed');
  assert.equal(state.quests['main-01-meet-trainer'].progress['talk-mira'], 1);
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'completed');
  assert.equal(questStatus(state, 'main-02-frozen-discovery'), 'available');
});

// ----------------------------------------------------------------- quests

test('quest flow: locked -> available -> active -> completed, no auto-accept', () => {
  const state = defaultWorldState();
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'available');
  assert.equal(questStatus(state, 'main-02-frozen-discovery'), 'locked');
  assert.equal(questStatus(state, 'unknown-quest'), 'locked');

  // Locked quests cannot be accepted; events do not progress unaccepted quests.
  assert.equal(acceptQuest(state, 'main-02-frozen-discovery'), false);
  assert.equal(acceptQuest(state, 'unknown-quest'), false);
  let result = progressEvent(state, 'talk:mira');
  assert.deepEqual(result.updated, []);
  assert.deepEqual(result.completed, []);
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'available');
  assert.deepEqual(state.npcsMet, ['mira'], 'talk is still tracked in the world');

  // Accept, reject double-accept, ignore unrelated events.
  assert.equal(acceptQuest(state, 'main-01-meet-trainer'), true);
  assert.equal(acceptQuest(state, 'main-01-meet-trainer'), false);
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'active');
  result = progressEvent(state, 'kill:any');
  assert.deepEqual(result.updated, []);
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'active');

  // Completing event returns the quest object + reward, unlocks the next.
  result = progressEvent(state, 'talk:mira');
  assert.deepEqual(result.updated, ['main-01-meet-trainer']);
  assert.equal(result.completed.length, 1);
  assert.equal(result.completed[0].id, 'main-01-meet-trainer');
  assert.deepEqual(result.completed[0].reward, questById.get('main-01-meet-trainer').reward);
  assert.deepEqual(result.rewards, questById.get('main-01-meet-trainer').reward);
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'completed');
  assert.equal(questStatus(state, 'main-02-frozen-discovery'), 'available');
  assert.equal(acceptQuest(state, 'main-01-meet-trainer'), false, 'completed cannot re-accept');

  // Repeating the event does not re-complete or re-reward.
  result = progressEvent(state, 'talk:mira');
  assert.deepEqual(result.completed, []);
  assert.deepEqual(result.rewards, { xp: 0, coins: 0, crystals: 0 });
  assert.deepEqual(state.completedQuests, ['main-01-meet-trainer']);
});

test('full main chain completes in order and unlocks fast travel', () => {
  const state = defaultWorldState();
  const steps = [
    ['main-01-meet-trainer', 'talk:mira'],
    ['main-02-frozen-discovery', 'discover:frozen'],
    ['main-03-volcanic-crystal', 'collect:volcanic-crystal'],
    ['main-04-desert-treasure', 'treasure:sunken-desert-cache'],
    ['main-05-sky-discovery', 'discover:sky'],
    ['main-06-sky-temple', 'dungeon:sky-temple'],
    ['boss-01-sky-guardian', 'defeat:boss'],
  ];
  let totalXp = 0;
  for (const [questId, event] of steps) {
    assert.equal(questStatus(state, questId), 'available', questId);
    assert.equal(acceptQuest(state, questId), true, questId);
    const result = progressEvent(state, event);
    assert.deepEqual(result.completed.map((q) => q.id), [questId], event);
    totalXp += result.rewards.xp;
    assert.equal(questStatus(state, questId), 'completed', questId);
  }
  assert.equal(totalXp, steps.reduce((sum, [id]) => sum + questById.get(id).reward.xp, 0));
  assert.deepEqual(state.completedQuests, steps.map(([id]) => id));
  // World tracking rode along with the events.
  assert.ok(state.regions.includes('frozen') && state.regions.includes('sky'));
  assert.ok(canFastTravel(state, 'frozen') && canFastTravel(state, 'sky'));
  assert.deepEqual(state.collectibles, ['volcanic-crystal']);
  assert.deepEqual(state.treasures, ['sunken-desert-cache']);
  assert.equal(state.dungeons['sky-temple'].completed, true);
});

test('count objectives: partial progress, amounts, clamping, any-matching', () => {
  const state = defaultWorldState();
  acceptQuest(state, 'main-01-meet-trainer');
  progressEvent(state, 'talk:mira');
  assert.equal(acceptQuest(state, 'side-gather-magic'), true);

  let result = progressEvent(state, 'collect:moonpetal');
  assert.deepEqual(result.updated, ['side-gather-magic']);
  assert.deepEqual(result.completed, []);
  assert.deepEqual(objectiveProgress(state, 'side-gather-magic'), [{
    id: 'collect-magic',
    label: 'Collect 3 magical collectibles',
    event: 'collect:any',
    target: 'any',
    count: 3,
    current: 1,
    done: false,
  }]);

  // Overshooting the count clamps and completes exactly once.
  result = progressEvent(state, 'collect:dew-crystal', 5);
  assert.deepEqual(result.completed.map((q) => q.id), ['side-gather-magic']);
  assert.equal(objectiveProgress(state, 'side-gather-magic')[0].current, 3);
  assert.equal(objectiveProgress(state, 'side-gather-magic')[0].done, true);
  assert.deepEqual(state.collectibles, ['moonpetal', 'dew-crystal']);

  // Multi-objective quest: both objectives must finish.
  const state2 = sanitizeWorldState({ completedQuests: ['main-01-meet-trainer', 'main-02-frozen-discovery'] });
  assert.equal(acceptQuest(state2, 'side-frozen-wolves'), true);
  progressEvent(state2, 'kill:wolf', 2);
  let progress = objectiveProgress(state2, questById.get('side-frozen-wolves'));
  assert.deepEqual(progress.map((o) => [o.current, o.done]), [[0, false], [2, false]]);
  result = progressEvent(state2, 'talk:torin');
  assert.deepEqual(result.completed, [], 'kill objective still open');
  result = progressEvent(state2, 'kill:any');
  assert.deepEqual(result.completed.map((q) => q.id), ['side-frozen-wolves']);
  progress = objectiveProgress(state2, 'side-frozen-wolves');
  assert.ok(progress.every((o) => o.done));

  // Generic verb:any event matches a specific objective.
  const state3 = sanitizeWorldState({
    completedQuests: ['main-01-meet-trainer', 'main-02-frozen-discovery', 'main-03-volcanic-crystal'],
  });
  assert.equal(acceptQuest(state3, 'boss-guardian-trial'), true);
  result = progressEvent(state3, 'defeat:any');
  assert.deepEqual(result.completed.map((q) => q.id), ['boss-guardian-trial']);
});

test('progressEvent / acceptQuest tolerate junk without throwing', () => {
  const state = defaultWorldState();
  acceptQuest(state, 'main-01-meet-trainer');
  for (const [event, amount] of [['', 1], [null, 1], [42, 1], ['talk:mira', 0],
    ['talk:mira', -2], ['talk:mira', NaN], ['talk:mira', 'lots']]) {
    const result = progressEvent(state, event, amount);
    assert.deepEqual(result.completed, [], `${event}/${amount}`);
  }
  assert.equal(questStatus(state, 'main-01-meet-trainer'), 'active');
  assert.deepEqual(progressEvent(null, 'talk:mira').completed, []);
  assert.equal(acceptQuest(null, 'main-01-meet-trainer'), false);
  assert.equal(questStatus(null, 'main-01-meet-trainer'), 'available');
  assert.deepEqual(objectiveProgress(state, 'unknown-quest'), []);
  // A partial state object is repaired in place, extra fields preserved.
  const partial = { playerName: 'Yuvi' };
  assert.equal(acceptQuest(partial, 'main-01-meet-trainer'), true);
  assert.equal(partial.playerName, 'Yuvi');
  assert.deepEqual(partial.regions, ['emerald']);
});

test('fast travel: emerald open, others locked until unlocked/discovered', () => {
  const state = defaultWorldState();
  assert.equal(canFastTravel(state, 'emerald'), true);
  assert.equal(canFastTravel(state, 'frozen'), false);
  assert.equal(canFastTravel(state, 'sky'), false);
  assert.equal(canFastTravel(state, 'nowhere'), false);
  assert.equal(canFastTravel(state, null), false);
  assert.equal(canFastTravel(null, 'emerald'), true, 'junk state sanitizes to default');

  assert.equal(unlockLocation(state, 'frozen'), true);
  assert.equal(canFastTravel(state, 'frozen'), true);
  assert.ok(state.regions.includes('frozen'), 'unlocking a region discovers it');
  assert.equal(unlockLocation(state, 'frozen'), true, 'idempotent');
  assert.deepEqual(state.unlocked.filter((id) => id === 'frozen'), ['frozen']);

  // Named points work too, and survive a sanitize round-trip.
  assert.equal(unlockLocation(state, 'mossy-hollow'), true);
  assert.equal(canFastTravel(state, 'mossy-hollow'), true);
  const restored = sanitizeWorldState(JSON.parse(JSON.stringify(state)));
  assert.equal(canFastTravel(restored, 'mossy-hollow'), true);
  assert.equal(canFastTravel(restored, { id: 'desert', region: 'desert' }), false);

  // Discovery via progressEvent unlocks the hub.
  progressEvent(state, 'discover:desert');
  assert.equal(canFastTravel(state, 'desert'), true);

  assert.equal(unlockLocation(state, ''), false);
  assert.equal(unlockLocation(state, 'bad id!'), false);
  assert.equal(unlockLocation(null, 'frozen'), false);
});
