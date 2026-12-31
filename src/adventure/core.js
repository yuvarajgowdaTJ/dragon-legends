// Dragon Legends V7 — open-world adventure data + pure logic.
//
// Pure module: no three.js, no DOM, no timers, no storage. The renderer /
// game loop owns presentation and reward granting; this file owns the
// catalogue (NPCs, quests, dungeons, treasures, collectibles, shop) and
// the state transitions for quests, puzzles and fast travel.
//
// Coordinates are world units. Region centres:
//   emerald (0, 0) · frozen (0, -235) · volcanic (-235, 30)
//   desert (235, 40) · sky islands around (5, -150), y ≈ 62
// Sky entries carry an extra `y`; ground entries omit it (y = terrain).
//
// Quest events are strings "verb:target", e.g. "talk:mira",
// "discover:frozen", "collect:volcanic-crystal", "dungeon:sky-temple",
// "defeat:boss", "hatch:any", "treasure:any", "kill:any". Story events add
// "hatch:<legendaryId>", "defeat:boss-<region>" and "defeat:final-boss".
// An objective whose target is "any" matches every target of that verb,
// and a generic "verb:any" event matches specific objectives of that verb.

export const REGION_IDS = ['emerald', 'frozen', 'volcanic', 'desert', 'sky'];

export const REGIONS = [
  { id: 'emerald', name: 'Emerald Vale', x: 0, z: 0 },
  { id: 'frozen', name: 'Frozen Reach', x: 0, z: -235 },
  { id: 'volcanic', name: 'Volcanic Wastes', x: -235, z: 30 },
  { id: 'desert', name: 'Sunscar Desert', x: 235, z: 40 },
  { id: 'sky', name: 'Sky Islands', x: 5, z: -150, y: 62 },
];

// One fast-travel hub per region; the hub id is the region id, so
// unlockLocation(state, 'frozen') and canFastTravel(state, 'frozen')
// work directly, and extra named points can be unlocked by id too.
export const FAST_TRAVEL_POINTS = [
  { id: 'emerald', name: 'Emerald Village', region: 'emerald', x: 0, z: 0 },
  { id: 'frozen', name: 'Frosthaven', region: 'frozen', x: 0, z: -235 },
  { id: 'volcanic', name: 'Emberfall', region: 'volcanic', x: -235, z: 30 },
  { id: 'desert', name: 'Sunspear Oasis', region: 'desert', x: 235, z: 40 },
  { id: 'sky', name: 'Sky Temple Isles', region: 'sky', x: 5, z: -150, y: 62 },
];

// ------------------------------------------------------------------ NPCs
// role: trainer | merchant | villager | scholar | royal
// questId (optional) is the quest this NPC gives / marks.
// shop (optional, merchants) is a list of SHOP_ITEMS ids they stock.
export const NPCS = [
  {
    id: 'mira', name: 'Mira Thornvale', role: 'trainer', region: 'emerald',
    x: 8, z: 6,
    description: 'Dragon trainer of Emerald Village; patient, blunt, and impossible to impress twice.',
    dialogue: [
      'So the egg chose you. Then we start with trust, not tricks.',
      'A dragon reads your heartbeat before it reads your hands. Stay calm.',
      'When you are ready, the Frozen Reach will test you both.',
    ],
    questId: 'main-01-meet-trainer',
    colors: { skin: '#c98a5e', robe: '#2e7d4f', hair: '#3a2415', accent: '#ffd166' },
  },
  {
    id: 'bram', name: 'Bram Copperkettle', role: 'merchant', region: 'emerald',
    x: -10, z: 12,
    description: 'Cheerful general merchant who stocks potions and dragon treats.',
    dialogue: [
      'Potions, treats, and only slightly haunted lanterns!',
      'A fed dragon is a friendly dragon. That is just science.',
      'Heading north? Buy a second potion. Thank me later.',
    ],
    questId: 'side-merchant-errand',
    shop: ['health-potion', 'stamina-potion', 'dragon-treat'],
    colors: { skin: '#e0ac82', robe: '#8a5a2b', hair: '#6e6e6e', accent: '#e4572e' },
  },
  {
    id: 'pip', name: 'Pip Underbough', role: 'villager', region: 'emerald',
    x: 14, z: -8,
    description: 'Young villager who maps every hollow tree and waterfall in the vale.',
    dialogue: [
      'I hid a cache by the hollow oak. Well, someone did. Probably.',
      'The waterfall chest? Everyone says it is a story. Stories still glint.',
      'If you find treasure, you have to tell me. Those are the rules.',
    ],
    questId: 'exploration-emerald-secrets',
    colors: { skin: '#8d5a3b', robe: '#4f772d', hair: '#141414', accent: '#90e0a8' },
  },
  {
    id: 'sella', name: 'Sella Frostscribe', role: 'scholar', region: 'frozen',
    x: -8, z: -228,
    description: 'Scholar of aurora lore who records dragon songs in ice-bound journals.',
    dialogue: [
      'The aurora is not light. It is a memory the sky keeps rehearsing.',
      'You crossed the Frozen Reach alive. The journals will note it kindly.',
      'Volcanic crystal sings at a pitch only old dragons remember.',
    ],
    questId: 'main-02-frozen-discovery',
    colors: { skin: '#f0c8a8', robe: '#3a6ea5', hair: '#dfe9f5', accent: '#9be7ff' },
  },
  {
    id: 'torin', name: 'Torin Icehaul', role: 'villager', region: 'frozen',
    x: 10, z: -242,
    description: 'Ice hauler and sled repairer; gruff until the wolves are mentioned.',
    dialogue: [
      'Wolves have been circling the sled road again.',
      'Drive them off and Frosthaven owes you a warm meal.',
      'Mind the glacier vault. Ice keeps what it catches.',
    ],
    questId: 'side-frozen-wolves',
    colors: { skin: '#b97a52', robe: '#5b4a68', hair: '#2b2b2b', accent: '#c0d6e4' },
  },
  {
    id: 'kael', name: 'Kael Emberhand', role: 'merchant', region: 'volcanic',
    x: -228, z: 38,
    description: 'Smith-merchant of Emberfall; sells crystal work forged in lava vents.',
    dialogue: [
      'Everything here is fireproof. Almost everything. Mind the rugs.',
      'Crystal shards, treats, potions — forged, not found.',
      'Clear the beasts off my ash road and I will sharpen your luck.',
    ],
    questId: 'side-volcanic-ash-road',
    shop: ['health-potion', 'crystal-shard', 'golden-dragon-treat'],
    colors: { skin: '#7a4a2e', robe: '#7f1d1d', hair: '#1a0f0a', accent: '#ff8c42' },
  },
  {
    id: 'ashka', name: 'Ashka Pyreleaf', role: 'scholar', region: 'volcanic',
    x: -244, z: 22,
    description: 'Volcano scholar studying the singing crystals of the Ember Forge.',
    dialogue: [
      'Listen. The mountain hums before it speaks.',
      'One true volcanic crystal could wake the sky temple doors.',
      'Bring it back warm. Cold crystal is just pretty gravel.',
    ],
    questId: 'main-03-volcanic-crystal',
    colors: { skin: '#a8663c', robe: '#9d4edd', hair: '#f4e1c1', accent: '#ff5964' },
  },
  {
    id: 'zara', name: 'Zara Sunspear', role: 'merchant', region: 'desert',
    x: 228, z: 48,
    description: 'Oasis merchant trading in elixirs, crystal, and caravan gossip.',
    dialogue: [
      'Water is free here. Everything else has a story and a price.',
      'A sunken cache sleeps under the far dunes. The tomb guards its dreams.',
      'Golden treats, revival elixir — for riders who plan to return.',
    ],
    questId: 'main-04-desert-treasure',
    shop: ['stamina-potion', 'crystal-shard', 'golden-dragon-treat', 'revival-elixir'],
    colors: { skin: '#96613a', robe: '#c77d0a', hair: '#241207', accent: '#ffe8a3' },
  },
  {
    id: 'omar', name: 'Omar Duneledger', role: 'villager', region: 'desert',
    x: 244, z: 32,
    description: 'Caravan ledger-keeper who counts dunes the way others count coins.',
    dialogue: [
      'Bram in Emerald Village still owes me a lantern. Tell him.',
      'The buried caravan east of here carried more than silk.',
      'Count your water twice. The desert counts it once.',
    ],
    questId: 'side-merchant-errand',
    colors: { skin: '#c07f4e', robe: '#386641', hair: '#4a2c14', accent: '#f2cc8f' },
  },
  {
    id: 'celeste', name: 'Queen Celeste Aurion', role: 'royal', region: 'sky',
    x: 5, z: -158, y: 64,
    description: 'Sky-isle queen and keeper of the temple seal; serene and exacting.',
    dialogue: [
      'Few riders reach my islands. Fewer still are expected.',
      'The temple stirs, and something ancient nests in its shadow.',
      'Face the guardian of the skies, and the realm will know your name.',
    ],
    questId: 'boss-01-sky-guardian',
    colors: { skin: '#e8b48c', robe: '#5a189a', hair: '#f8edeb', accent: '#ffd60a' },
  },
  {
    id: 'orin', name: 'Orin Starchart', role: 'scholar', region: 'sky',
    x: -6, z: -144, y: 62,
    description: 'Astronomer-scholar charting the drift of the sky islands.',
    dialogue: [
      'The islands move a hand-span a year. I have very patient hands.',
      'Dawn, wind, then star — the temple levers remember the sky.',
      'Your dragon flies like it has read my charts. It has not.',
    ],
    questId: 'main-06-sky-temple',
    colors: { skin: '#6f4a2f', robe: '#1d3557', hair: '#adb5bd', accent: '#a8dadc' },
  },
  {
    id: 'luma', name: 'Luma Skytrainer', role: 'trainer', region: 'sky',
    x: 16, z: -146, y: 62,
    description: 'Sky trainer who teaches hatchlings their first thermal currents.',
    dialogue: [
      'Every legend starts as a hatchling with more courage than balance.',
      'Hatch a dragon, earn its trust, then teach it the wind.',
      'A second hatchling changes everything. Ask any tired trainer.',
    ],
    questId: 'dragon-first-hatch',
    colors: { skin: '#d99a68', robe: '#0f7b8a', hair: '#7b2d8b', accent: '#ffea00' },
  },
  // --- THE FALL OF THE DRAGON KINGDOM: spirit guide + five regional wardens.
  // Roles stay within the established set (trainer/merchant/villager/scholar/
  // royal); "warden" is carried in name/description/dialogue.
  {
    id: 'aurelia', name: 'Aurelia, Spirit of the Fallen Queen', role: 'royal', region: 'emerald',
    x: -6, z: -16,
    description: 'Ghost of the last Dragon Queen, bound to Emerald Vale since the kingdom fell; she guides riders who can still hear her.',
    dialogue: [
      'You can see me. Then the kingdom is not finished falling — or not finished rising.',
      'Five wardens kept five eggs sleeping when Vharok hollowed my throne. Wake them, region by region.',
      'Begin with Rowan in this vale. Verdant remembers the old green songs.',
    ],
    questId: 'story-01',
    colors: { skin: '#e8e4f5', robe: '#3d348b', hair: '#cfc7ff', accent: '#f7c548' },
  },
  {
    id: 'rowan', name: 'Rowan, Warden of the Vale', role: 'trainer', region: 'emerald',
    x: -28, z: -22,
    description: 'Emerald warden who has guarded Verdant\'s sleeping egg under the roots since the fall.',
    dialogue: [
      'Aurelia sent you? Then the roots were right to stir this morning.',
      'Verdant sleeps below the vale, green as the first spring. Hatch her gently.',
      'But Thornmaw coils over the grove now. No egg wakes while he feeds on the vale.',
    ],
    questId: 'story-02',
    colors: { skin: '#9c6644', robe: '#1b4332', hair: '#588157', accent: '#b7e4c7' },
  },
  {
    id: 'isolde', name: 'Isolde, Warden of the Reach', role: 'scholar', region: 'frozen',
    x: 22, z: -258,
    description: 'Frozen warden who keeps Frostbane\'s egg in blue ice and reads the aurora for signs of the Hollow King.',
    dialogue: [
      'The aurora bent south last night. Vharok is listening again.',
      'Frostbane dreams in the glacier. Wake him, and winter will have a guardian again.',
      'Rimefang hunts the far ice at the Reach\'s edge. He smells warm blood and old magic.',
    ],
    questId: 'story-04',
    colors: { skin: '#f2d5c4', robe: '#274c77', hair: '#e7ecef', accent: '#a9d6e5' },
  },
  {
    id: 'ignis', name: 'Ignis, Warden of the Wastes', role: 'trainer', region: 'volcanic',
    x: -258, z: 10,
    description: 'Volcanic warden, half smith and half priest, tending Inferno\'s egg in a lava-warmed shrine.',
    dialogue: [
      'Mind the ash. It remembers every boot that ever fled this place.',
      'Inferno\'s egg beats like a forge-heart. She is ready, if you are.',
      'Magmor squats in the wastes beyond, drinking the mountain\'s fire. Put him out.',
    ],
    questId: 'story-06',
    colors: { skin: '#8a5a44', robe: '#641220', hair: '#ffb703', accent: '#fb8500' },
  },
  {
    id: 'sahra', name: 'Sahra, Warden of the Dunes', role: 'scholar', region: 'desert',
    x: 258, z: 62,
    description: 'Desert warden who charts eclipses over the Sunscar and guards Eclipse\'s egg beneath the sand.',
    dialogue: [
      'The sun blinked at noon. Eclipse is dreaming of waking.',
      'Her egg rests where light and shadow share one stone. Hatch her there.',
      'Sirocco, the Hollow King\'s jackal, prowls the far dunes. The desert wants him gone.',
    ],
    questId: 'story-08',
    colors: { skin: '#b07d4f', robe: '#7f4f24', hair: '#10002b', accent: '#e0aaff' },
  },
  {
    id: 'kaia', name: 'Kaia, Warden of the Sky', role: 'trainer', region: 'sky',
    x: 24, z: -166, y: 63,
    description: 'Sky warden riding the thermals above the temple isles, keeper of Stormwing\'s storm-lit egg.',
    dialogue: [
      'Four wardens answered. The wind told me before you landed.',
      'Stormwing\'s egg crackles on the temple isles. Wake the storm, rider.',
      'Then we gather — wardens, legendaries, all of us — and Vharok learns fear again.',
    ],
    questId: 'story-10',
    colors: { skin: '#c68642', robe: '#023e8a', hair: '#caf0f8', accent: '#48cae4' },
  },
];

// ----------------------------------------------------------------- quests
// kind: main | side | exploration | dragon | boss
// objectives: [{ id, label, event, target, count }] — target mirrors the
// suffix of event ("talk:mira" -> target "mira").
// prereq: quest id that must be completed first, or null.
// Main chain: meet trainer -> discover frozen -> volcanic crystal ->
// desert treasure -> discover sky -> sky temple -> boss.
export const QUESTS = [
  {
    id: 'main-01-meet-trainer', title: 'Meet the Trainer', kind: 'main',
    description: 'Find Mira Thornvale in Emerald Village and begin your training.',
    objectives: [
      { id: 'talk-mira', label: 'Talk to Mira the trainer', event: 'talk:mira', target: 'mira', count: 1 },
    ],
    reward: { xp: 50, coins: 40, crystals: 0 }, prereq: null,
  },
  {
    id: 'main-02-frozen-discovery', title: 'Into the Frozen Reach', kind: 'main',
    description: 'Journey north and discover the Frozen Reach beyond the emerald hills.',
    objectives: [
      { id: 'discover-frozen', label: 'Discover the Frozen Reach', event: 'discover:frozen', target: 'frozen', count: 1 },
    ],
    reward: { xp: 120, coins: 80, crystals: 1 }, prereq: 'main-01-meet-trainer',
  },
  {
    id: 'main-03-volcanic-crystal', title: 'The Singing Crystal', kind: 'main',
    description: 'Recover a volcanic crystal from the Volcanic Wastes for Ashka.',
    objectives: [
      { id: 'collect-crystal', label: 'Collect the volcanic crystal', event: 'collect:volcanic-crystal', target: 'volcanic-crystal', count: 1 },
    ],
    reward: { xp: 200, coins: 140, crystals: 2 }, prereq: 'main-02-frozen-discovery',
  },
  {
    id: 'main-04-desert-treasure', title: 'Treasure Under the Dunes', kind: 'main',
    description: 'Uncover the sunken desert cache Zara spoke of.',
    objectives: [
      { id: 'find-cache', label: 'Open the sunken desert cache', event: 'treasure:sunken-desert-cache', target: 'sunken-desert-cache', count: 1 },
    ],
    reward: { xp: 280, coins: 260, crystals: 2 }, prereq: 'main-03-volcanic-crystal',
  },
  {
    id: 'main-05-sky-discovery', title: 'Islands in the Sky', kind: 'main',
    description: 'Ride the thermals up and discover the Sky Islands.',
    objectives: [
      { id: 'discover-sky', label: 'Discover the Sky Islands', event: 'discover:sky', target: 'sky', count: 1 },
    ],
    reward: { xp: 360, coins: 200, crystals: 3 }, prereq: 'main-04-desert-treasure',
  },
  {
    id: 'main-06-sky-temple', title: 'The Sky Temple', kind: 'main',
    description: 'Clear the Sky Temple dungeon.',
    objectives: [
      { id: 'clear-temple', label: 'Clear the Sky Temple dungeon', event: 'dungeon:sky-temple', target: 'sky-temple', count: 1 },
    ],
    reward: { xp: 500, coins: 350, crystals: 5 }, prereq: 'main-05-sky-discovery',
  },
  {
    id: 'boss-01-sky-guardian', title: 'Guardian of the Skies', kind: 'boss',
    description: 'Face the ancient boss nesting in the temple shadow, as Queen Celeste asks.',
    objectives: [
      { id: 'defeat-boss', label: 'Defeat the sky boss', event: 'defeat:boss', target: 'boss', count: 1 },
    ],
    reward: { xp: 900, coins: 800, crystals: 12 }, prereq: 'main-06-sky-temple',
  },
  {
    id: 'side-merchant-errand', title: 'A Lantern Owed', kind: 'side',
    description: 'Carry Bram\'s message to Omar at the Sunspear Oasis.',
    objectives: [
      { id: 'talk-omar', label: 'Talk to Omar in the desert', event: 'talk:omar', target: 'omar', count: 1 },
    ],
    reward: { xp: 80, coins: 120, crystals: 0 }, prereq: 'main-01-meet-trainer',
  },
  {
    id: 'side-frozen-wolves', title: 'Wolves on the Sled Road', kind: 'side',
    description: 'Help Torin by driving beasts off the Frosthaven sled road.',
    objectives: [
      { id: 'talk-torin', label: 'Talk to Torin in Frosthaven', event: 'talk:torin', target: 'torin', count: 1 },
      { id: 'drive-wolves', label: 'Defeat 3 creatures', event: 'kill:any', target: 'any', count: 3 },
    ],
    reward: { xp: 150, coins: 110, crystals: 1 }, prereq: 'main-02-frozen-discovery',
  },
  {
    id: 'side-volcanic-ash-road', title: 'The Ash Road', kind: 'side',
    description: 'Clear the creatures blocking Kael\'s ash road in Emberfall.',
    objectives: [
      { id: 'clear-road', label: 'Defeat 5 creatures', event: 'kill:any', target: 'any', count: 5 },
    ],
    reward: { xp: 220, coins: 180, crystals: 1 }, prereq: 'main-03-volcanic-crystal',
  },
  {
    id: 'side-gather-magic', title: 'Gathering Magic', kind: 'side',
    description: 'Collect magical curiosities scattered across the world.',
    objectives: [
      { id: 'collect-magic', label: 'Collect 3 magical collectibles', event: 'collect:any', target: 'any', count: 3 },
    ],
    reward: { xp: 100, coins: 90, crystals: 2 }, prereq: 'main-01-meet-trainer',
  },
  {
    id: 'exploration-emerald-secrets', title: 'Secrets of the Vale', kind: 'exploration',
    description: 'Pip swears hidden treasure glints somewhere in Emerald Vale. Find any treasure.',
    objectives: [
      { id: 'find-treasure', label: 'Find a hidden treasure', event: 'treasure:any', target: 'any', count: 1 },
    ],
    reward: { xp: 90, coins: 150, crystals: 1 }, prereq: null,
  },
  {
    id: 'exploration-wide-wanderer', title: 'Wide Wanderer', kind: 'exploration',
    description: 'Discover new regions of the open world.',
    objectives: [
      { id: 'discover-regions', label: 'Discover 3 new regions', event: 'discover:any', target: 'any', count: 3 },
    ],
    reward: { xp: 300, coins: 200, crystals: 3 }, prereq: 'main-02-frozen-discovery',
  },
  {
    id: 'exploration-dungeon-delver', title: 'Dungeon Delver', kind: 'exploration',
    description: 'Clear dungeons across the regions.',
    objectives: [
      { id: 'clear-dungeons', label: 'Clear 2 dungeons', event: 'dungeon:any', target: 'any', count: 2 },
    ],
    reward: { xp: 320, coins: 280, crystals: 4 }, prereq: 'main-02-frozen-discovery',
  },
  {
    id: 'dragon-first-hatch', title: 'First Hatchling', kind: 'dragon',
    description: 'Hatch a dragon egg and welcome a new companion.',
    objectives: [
      { id: 'hatch-one', label: 'Hatch a dragon', event: 'hatch:any', target: 'any', count: 1 },
    ],
    reward: { xp: 150, coins: 60, crystals: 3 }, prereq: 'main-01-meet-trainer',
  },
  {
    id: 'dragon-growing-flock', title: 'A Growing Flock', kind: 'dragon',
    description: 'Hatch another dragon and grow your flock, as Luma suggests.',
    objectives: [
      { id: 'hatch-another', label: 'Hatch another dragon', event: 'hatch:any', target: 'any', count: 1 },
    ],
    reward: { xp: 260, coins: 120, crystals: 5 }, prereq: 'dragon-first-hatch',
  },
  {
    id: 'boss-guardian-trial', title: 'Trial of the Guardian', kind: 'boss',
    description: 'Defeat a dungeon guardian in single combat.',
    objectives: [
      { id: 'defeat-guardian', label: 'Defeat a guardian', event: 'defeat:guardian', target: 'guardian', count: 1 },
    ],
    reward: { xp: 400, coins: 320, crystals: 6 }, prereq: 'main-03-volcanic-crystal',
  },
  // --- THE FALL OF THE DRAGON KINGDOM (story-01..story-12, kind 'main',
  // story:true). Sequential chain off main-01: the kingdom fell to Vharok,
  // the Hollow King; five wardens hid five legendary eggs; awaken them
  // region by region, break each region's boss, gather at the sky temple,
  // face Vharok himself, and restore the kingdom. Legend quests
  // (legend-*) run alongside, each unlocked just before its region wakes.
  {
    id: 'story-01', title: 'The Kingdom That Fell', kind: 'main', story: true,
    description: 'A spirit waits in Emerald Vale. "I am Aurelia, queen of a kingdom Vharok hollowed out," she says. "Five wardens hid five legendary eggs when my throne fell. Find the Whisper Scroll that tells how — then we take my kingdom back."',
    objectives: [
      { id: 'talk-aurelia', label: 'Speak with Aurelia, spirit of the fallen queen', event: 'talk:aurelia', target: 'aurelia', count: 1 },
      { id: 'collect-scroll', label: 'Recover the Whisper Scroll chronicle', event: 'collect:whisper-scroll', target: 'whisper-scroll', count: 1 },
    ],
    reward: { xp: 180, coins: 120, crystals: 2 }, prereq: 'main-01-meet-trainer',
  },
  {
    id: 'story-02', title: 'Warden of the Vale', kind: 'main', story: true,
    description: 'Rowan, Warden of the Vale, guards the first egg. "Verdant sleeps under the roots, green as the first spring," he says. "Clear the Hollow King\'s beasts from my grove and hatch her — gently, rider."',
    objectives: [
      { id: 'talk-rowan', label: 'Talk to Rowan, Warden of the Vale', event: 'talk:rowan', target: 'rowan', count: 1 },
      { id: 'clear-grove', label: 'Defeat 3 creatures haunting the grove', event: 'kill:any', target: 'any', count: 3 },
      { id: 'hatch-verdant', label: 'Awaken Verdant, legendary of the vale', event: 'hatch:verdant', target: 'verdant', count: 1 },
    ],
    reward: { xp: 320, coins: 220, crystals: 4 }, prereq: 'story-01',
  },
  {
    id: 'story-03', title: 'Thornmaw of the Vale', kind: 'main', story: true,
    description: 'Verdant is awake, but Thornmaw still coils over the grove, feeding on the vale for Vharok. Rowan grips his staff: "No warden rests while that rootbound tyrant breathes. End him, and Emerald Vale is ours again."',
    objectives: [
      { id: 'defeat-boss-emerald', label: 'Defeat Thornmaw, boss of Emerald Vale', event: 'defeat:boss-emerald', target: 'boss-emerald', count: 1 },
    ],
    reward: { xp: 500, coins: 380, crystals: 6 }, prereq: 'story-02',
  },
  {
    id: 'story-04', title: 'The Warden in the Ice', kind: 'main', story: true,
    description: 'North, in the Frozen Reach, Isolde keeps the second egg in blue ice. "The aurora bent south last night," she warns. "Vharok is listening. Wake Frostbane before he hears the cracking shell."',
    objectives: [
      { id: 'discover-frozen', label: 'Discover the Frozen Reach', event: 'discover:frozen', target: 'frozen', count: 1 },
      { id: 'talk-isolde', label: 'Talk to Isolde, Warden of the Reach', event: 'talk:isolde', target: 'isolde', count: 1 },
      { id: 'hatch-frostbane', label: 'Awaken Frostbane, legendary of the Reach', event: 'hatch:frostbane', target: 'frostbane', count: 1 },
    ],
    reward: { xp: 650, coins: 450, crystals: 7 }, prereq: 'story-03',
  },
  {
    id: 'story-05', title: 'Rimefang of the Reach', kind: 'main', story: true,
    description: 'Frostbane shakes the snow from his wings, but Rimefang hunts the far ice, the Hollow King\'s hound in the Reach. Isolde points into the white: "He smells warm blood and old magic. Give him neither — give him an ending."',
    objectives: [
      { id: 'defeat-boss-frozen', label: 'Defeat Rimefang, boss of the Frozen Reach', event: 'defeat:boss-frozen', target: 'boss-frozen', count: 1 },
    ],
    reward: { xp: 800, coins: 560, crystals: 9 }, prereq: 'story-04',
  },
  {
    id: 'story-06', title: 'The Forge-Heart Egg', kind: 'main', story: true,
    description: 'West, the Volcanic Wastes still burn. Ignis tends the third egg in a lava-warmed shrine: "Inferno\'s egg beats like a forge-heart. She is ready, if you are. Mind the ash — it remembers everyone who fled."',
    objectives: [
      { id: 'discover-volcanic', label: 'Discover the Volcanic Wastes', event: 'discover:volcanic', target: 'volcanic', count: 1 },
      { id: 'talk-ignis', label: 'Talk to Ignis, Warden of the Wastes', event: 'talk:ignis', target: 'ignis', count: 1 },
      { id: 'hatch-inferno', label: 'Awaken Inferno, legendary of the Wastes', event: 'hatch:inferno', target: 'inferno', count: 1 },
    ],
    reward: { xp: 950, coins: 650, crystals: 10 }, prereq: 'story-05',
  },
  {
    id: 'story-07', title: 'Magmor of the Wastes', kind: 'main', story: true,
    description: 'Inferno rises wreathed in ember, but Magmor squats in the wastes drinking the mountain\'s fire for Vharok. Ignis laughs like a bellows: "Put him out, rider, and the Wastes remember whose they are."',
    objectives: [
      { id: 'defeat-boss-volcanic', label: 'Defeat Magmor, boss of the Volcanic Wastes', event: 'defeat:boss-volcanic', target: 'boss-volcanic', count: 1 },
    ],
    reward: { xp: 1100, coins: 760, crystals: 12 }, prereq: 'story-06',
  },
  {
    id: 'story-08', title: 'Where Light Meets Shadow', kind: 'main', story: true,
    description: 'East, under the Sunscar Desert, Sahra charts eclipses over the fourth egg. "The sun blinked at noon," she says. "Eclipse dreams of waking, where light and shadow share one stone. Hatch her there."',
    objectives: [
      { id: 'discover-desert', label: 'Discover the Sunscar Desert', event: 'discover:desert', target: 'desert', count: 1 },
      { id: 'talk-sahra', label: 'Talk to Sahra, Warden of the Dunes', event: 'talk:sahra', target: 'sahra', count: 1 },
      { id: 'hatch-eclipse', label: 'Awaken Eclipse, legendary of the desert', event: 'hatch:eclipse', target: 'eclipse', count: 1 },
    ],
    reward: { xp: 1250, coins: 880, crystals: 14 }, prereq: 'story-07',
  },
  {
    id: 'story-09', title: 'Sirocco of the Dunes', kind: 'main', story: true,
    description: 'Eclipse spreads dusk-dark wings, but Sirocco, the Hollow King\'s jackal, prowls the far dunes. Sahra shades her eyes: "The desert wants him gone, rider. So do I. Bury him under his own sand."',
    objectives: [
      { id: 'defeat-boss-desert', label: 'Defeat Sirocco, boss of the Sunscar Desert', event: 'defeat:boss-desert', target: 'boss-desert', count: 1 },
    ],
    reward: { xp: 1400, coins: 1000, crystals: 16 }, prereq: 'story-08',
  },
  {
    id: 'story-10', title: 'The Last Warden', kind: 'main', story: true,
    description: 'One egg remains, above the clouds. Kaia, Warden of the Sky, meets you on the thermals: "Four wardens answered; the wind told me before you landed. Stormwing\'s egg crackles on the temple isles. Wake the storm."',
    objectives: [
      { id: 'discover-sky', label: 'Discover the Sky Islands', event: 'discover:sky', target: 'sky', count: 1 },
      { id: 'talk-kaia', label: 'Talk to Kaia, Warden of the Sky', event: 'talk:kaia', target: 'kaia', count: 1 },
      { id: 'hatch-stormwing', label: 'Awaken Stormwing, legendary of the sky', event: 'hatch:stormwing', target: 'stormwing', count: 1 },
    ],
    reward: { xp: 1600, coins: 1150, crystals: 18 }, prereq: 'story-09',
  },
  {
    id: 'story-11', title: 'Gather at the Sky Temple', kind: 'main', story: true,
    description: 'All five legendaries fly again. The wardens gather at the Sky Temple, but the Tempest Herald — Vharok\'s herald, not the old Ancient Shadow Guardian — bars the way. Kaia draws her blade: "Clear the temple, break the Herald, and the road to the Hollow King opens."',
    objectives: [
      { id: 'clear-sky-temple', label: 'Clear the Sky Temple dungeon', event: 'dungeon:sky-temple', target: 'sky-temple', count: 1 },
      { id: 'defeat-boss-sky', label: 'Defeat the Tempest Herald, boss of the Sky Islands', event: 'defeat:boss-sky', target: 'boss-sky', count: 1 },
    ],
    reward: { xp: 1900, coins: 1400, crystals: 22 }, prereq: 'story-10',
  },
  {
    id: 'story-12', title: 'The Hollow King', kind: 'main', story: true,
    description: 'Vharok, the Hollow King, waits in the fallen castle — the usurper who emptied a kingdom and wore its crown like a shell. Aurelia\'s voice steadies you: "Five legendaries, five wardens, one rider. End him, and let my people come home." Then return to Queen Celeste and see the kingdom restored.',
    objectives: [
      { id: 'defeat-final-boss', label: 'Defeat Vharok, the Hollow King', event: 'defeat:final-boss', target: 'final-boss', count: 1 },
      { id: 'talk-celeste', label: 'Return to Queen Celeste: the kingdom restored', event: 'talk:celeste', target: 'celeste', count: 1 },
    ],
    reward: { xp: 3000, coins: 2500, crystals: 40 }, prereq: 'story-11',
  },
  // Legendary discovery quests: one per legendary, unlocked just before
  // that legendary's region wakes in the story chain.
  {
    id: 'legend-verdant', title: 'Legendary: Verdant', kind: 'dragon', story: true,
    description: 'Rowan swears the vale itself hums when Verdant stirs. Find her sleeping egg in Emerald Vale and hatch the legendary of root and spring.',
    objectives: [
      { id: 'discover-emerald', label: 'Discover Emerald Vale', event: 'discover:emerald', target: 'emerald', count: 1 },
      { id: 'hatch-verdant', label: 'Hatch Verdant', event: 'hatch:verdant', target: 'verdant', count: 1 },
    ],
    reward: { xp: 600, coins: 400, crystals: 8 }, prereq: 'story-01',
  },
  {
    id: 'legend-frostbane', title: 'Legendary: Frostbane', kind: 'dragon', story: true,
    description: 'Isolde keeps Frostbane\'s egg in blue ice in the Frozen Reach. Hatch the legendary of aurora and deep winter.',
    objectives: [
      { id: 'discover-frozen', label: 'Discover the Frozen Reach', event: 'discover:frozen', target: 'frozen', count: 1 },
      { id: 'hatch-frostbane', label: 'Hatch Frostbane', event: 'hatch:frostbane', target: 'frostbane', count: 1 },
    ],
    reward: { xp: 800, coins: 550, crystals: 10 }, prereq: 'story-03',
  },
  {
    id: 'legend-inferno', title: 'Legendary: Inferno', kind: 'dragon', story: true,
    description: 'Ignis tends Inferno\'s forge-heart egg in the Volcanic Wastes. Hatch the legendary of ember and eruption.',
    objectives: [
      { id: 'discover-volcanic', label: 'Discover the Volcanic Wastes', event: 'discover:volcanic', target: 'volcanic', count: 1 },
      { id: 'hatch-inferno', label: 'Hatch Inferno', event: 'hatch:inferno', target: 'inferno', count: 1 },
    ],
    reward: { xp: 1000, coins: 700, crystals: 12 }, prereq: 'story-05',
  },
  {
    id: 'legend-eclipse', title: 'Legendary: Eclipse', kind: 'dragon', story: true,
    description: 'Sahra guards Eclipse\'s egg where light and shadow share one stone in the Sunscar Desert. Hatch the legendary of dusk.',
    objectives: [
      { id: 'discover-desert', label: 'Discover the Sunscar Desert', event: 'discover:desert', target: 'desert', count: 1 },
      { id: 'hatch-eclipse', label: 'Hatch Eclipse', event: 'hatch:eclipse', target: 'eclipse', count: 1 },
    ],
    reward: { xp: 1200, coins: 850, crystals: 14 }, prereq: 'story-07',
  },
  {
    id: 'legend-stormwing', title: 'Legendary: Stormwing', kind: 'dragon', story: true,
    description: 'Kaia keeps Stormwing\'s storm-lit egg on the Sky Islands. Hatch the legendary of thunder and high wind.',
    objectives: [
      { id: 'discover-sky', label: 'Discover the Sky Islands', event: 'discover:sky', target: 'sky', count: 1 },
      { id: 'hatch-stormwing', label: 'Hatch Stormwing', event: 'hatch:stormwing', target: 'stormwing', count: 1 },
    ],
    reward: { xp: 1500, coins: 1100, crystals: 18 }, prereq: 'story-09',
  },
];

// ------------------------------------------------------------ story bosses
// THE FALL OF THE DRAGON KINGDOM bosses: one regional boss per region plus
// the final boss. Defeating one is reported as "defeat:<id>" for the five
// regional bosses and "defeat:final-boss" for Vharok (see trackWorldEvent).
// kind matches the combat core enemy ids. Sky bosses carry `y` (island /
// castle height); ground bosses omit it (y = terrain). rewardItem is a
// rare-item id for the caller to grant. intro lines play on encounter.
// Vharok is distinct from the Ancient Shadow Guardian (the pre-existing
// sky-temple boss): the Guardian guards the temple; Vharok stole the crown.
export const STORY_BOSSES = [
  {
    id: 'boss-emerald', name: 'Thornmaw, the Rootbound Tyrant', region: 'emerald', kind: 'wolf',
    x: -70, z: -55, hp: 420, damage: 14, speed: 3.4, xp: 350, coins: 300, crystals: 6,
    scale: 2.2, color: '#2e7d32', rewardItem: 'thornheart',
    intro: [
      'Roots tear open across the grove as Thornmaw rises, thorns for teeth.',
      'Rowan: "There he is, rider. The vale chokes on him. Cut him down!"',
    ],
  },
  {
    id: 'boss-frozen', name: 'Rimefang, Hound of the Hollow King', region: 'frozen', kind: 'shade',
    x: 45, z: -270, hp: 650, damage: 18, speed: 3.8, xp: 550, coins: 450, crystals: 9,
    scale: 2.4, color: '#9be7ff', rewardItem: 'rime-heart',
    intro: [
      'The blizzard parts around a shape of ice and hunger: Rimefang.',
      'Isolde: "He smells Frostbane on you. Do not let him reach the glacier!"',
    ],
  },
  {
    id: 'boss-volcanic', name: 'Magmor, Drinker of Mountains', region: 'volcanic', kind: 'guardian',
    x: -285, z: -15, hp: 880, damage: 22, speed: 2.6, xp: 750, coins: 600, crystals: 12,
    scale: 2.8, color: '#e4572e', rewardItem: 'magma-core',
    intro: [
      'The ash crust splits and Magmor hauls himself out, lava dripping from his jaws.',
      'Ignis: "He has drunk half my mountain, rider. Put him out!"',
    ],
  },
  {
    id: 'boss-desert', name: 'Sirocco, Jackal of the Dunes', region: 'desert', kind: 'goblin',
    x: 290, z: 95, hp: 1050, damage: 25, speed: 4.2, xp: 950, coins: 800, crystals: 15,
    scale: 2.5, color: '#c77d0a', rewardItem: 'sirocco-fang',
    intro: [
      'A hot wind screams over the dunes and Sirocco lands grinning in the sand.',
      'Sahra: "The Hollow King\'s jackal, come for Eclipse. Bury him, rider."',
    ],
  },
  {
    id: 'boss-sky', name: 'The Tempest Herald', region: 'sky', kind: 'guardian',
    x: 80, z: 30, y: 36, hp: 1300, damage: 28, speed: 3.6, xp: 1200, coins: 1000, crystals: 18,
    scale: 2.9, color: '#5a189a', rewardItem: 'tempest-plume',
    intro: [
      'Thunder rolls over the low isle as the Tempest Herald unfolds storm-dark wings.',
      'Kaia: "Vharok\'s herald! Break him, and the castle road is ours!"',
    ],
  },
  {
    id: 'final-boss', name: 'Vharok, the Hollow King', region: 'sky', kind: 'boss',
    x: 68, z: -175, y: 30, hp: 1800, damage: 34, speed: 3.2, xp: 2500, coins: 2000, crystals: 35,
    scale: 3.4, color: '#3d348b', rewardItem: 'hollow-crown', final: true,
    intro: [
      'In the fallen castle, a crown floats above an empty throne — and the emptiness stands up.',
      'Vharok: "Little rider. I hollowed a kingdom. What is one dragon more?"',
      'Aurelia: "Five legendaries fly behind you. Finish this, and we come home."',
    ],
  },
];

// --------------------------------------------------------------- dungeons
// One per region. puzzle.type: runes | levers | pressure.
// enemyKind matches the combat core enemy ids.
export const DUNGEONS = [
  {
    id: 'mossy-hollow', name: 'Mossy Hollow', region: 'emerald', x: -38, z: -30,
    chest: { x: -42, z: -36 },
    reward: { xp: 140, coins: 160, crystals: 2 },
    enemyKind: 'wolf',
  },
  {
    id: 'frostfall-crypt', name: 'Frostfall Crypt', region: 'frozen', x: 34, z: -268,
    chest: { x: 40, z: -274 },
    reward: { xp: 240, coins: 240, crystals: 3 },
    enemyKind: 'shade',
  },
  {
    id: 'ember-forge', name: 'Ember Forge', region: 'volcanic', x: -268, z: 58,
    chest: { x: -274, z: 64 },
    reward: { xp: 320, coins: 300, crystals: 4 },
    enemyKind: 'goblin',
  },
  {
    id: 'sunken-tomb', name: 'Sunken Tomb', region: 'desert', x: 268, z: 72,
    chest: { x: 274, z: 78 },
    reward: { xp: 380, coins: 420, crystals: 5 },
    enemyKind: 'guardian',
  },
  {
    id: 'sky-temple', name: 'Sky Temple', region: 'sky', x: 5, z: -150, y: 62,
    chest: { x: 11, z: -156, y: 62 },
    reward: { xp: 600, coins: 500, crystals: 8 },
    enemyKind: 'guardian',
  },
];

// -------------------------------------------------------------- treasures
export const TREASURES = [
  { id: 'hollow-oak-cache', name: 'Hollow Oak Cache', region: 'emerald', x: -34, z: 28, reward: { xp: 60, coins: 180, crystals: 1 }, hint: 'An old oak west of the village keeps a secret.' },
  { id: 'waterfall-chest', name: 'Waterfall Chest', region: 'emerald', x: 36, z: -32, reward: { xp: 80, coins: 220, crystals: 1 }, hint: 'Behind falling water, something glints.' },
  { id: 'dragonfly-cache', name: 'Dragonfly Cache', region: 'emerald', x: 42, z: 34, reward: { xp: 70, coins: 160, crystals: 2 }, hint: 'Where dragonflies gather over still water.' },
  { id: 'glacier-vault', name: 'Glacier Vault', region: 'frozen', x: -36, z: -262, reward: { xp: 140, coins: 320, crystals: 3 }, hint: 'Blue ice west of Frosthaven hides a vault door.' },
  { id: 'aurora-cache', name: 'Aurora Cache', region: 'frozen', x: 30, z: -210, reward: { xp: 120, coins: 280, crystals: 3 }, hint: 'Buried where the aurora touches the snow.' },
  { id: 'obsidian-hoard', name: 'Obsidian Hoard', region: 'volcanic', x: -262, z: 6, reward: { xp: 180, coins: 380, crystals: 4 }, hint: 'Black glass shards point the way south-west.' },
  { id: 'ember-vault', name: 'Ember Vault', region: 'volcanic', x: -208, z: 62, reward: { xp: 170, coins: 340, crystals: 4 }, hint: 'A cooled lava tube east of Emberfall.' },
  { id: 'sunken-desert-cache', name: 'Sunken Desert Cache', region: 'desert', x: 262, z: 84, reward: { xp: 220, coins: 520, crystals: 5 }, hint: 'Far south-east dunes swallow whole caravans — and caches.' },
  { id: 'oasis-hoard', name: 'Oasis Hoard', region: 'desert', x: 206, z: 12, reward: { xp: 150, coins: 300, crystals: 3 }, hint: 'Palm shadows west of the oasis mark the spot.' },
  { id: 'buried-caravan', name: 'Buried Caravan', region: 'desert', x: 282, z: 36, reward: { xp: 190, coins: 460, crystals: 4 }, hint: 'A caravan bell still rings under eastern sand.' },
  { id: 'sky-isle-cache', name: 'Sky Isle Cache', region: 'sky', x: -18, z: -168, y: 62, reward: { xp: 260, coins: 480, crystals: 6 }, hint: 'A small isle south-west of the temple, easy to fly past.' },
  { id: 'starfall-chest', name: 'Starfall Chest', region: 'sky', x: 28, z: -128, y: 64, reward: { xp: 280, coins: 520, crystals: 7 }, hint: 'Where a star fell north-east of the temple isles.' },
];

// ----------------------------------------------------------- collectibles
export const COLLECTIBLES = [
  { id: 'moonpetal', name: 'Moonpetal', region: 'emerald', x: -18, z: 20, kind: 'herb' },
  { id: 'emerald-orb', name: 'Emerald Orb', region: 'emerald', x: 24, z: 18, kind: 'orb' },
  { id: 'whisper-scroll', name: 'Whisper Scroll', region: 'emerald', x: -26, z: -14, kind: 'scroll' },
  { id: 'dew-crystal', name: 'Dew Crystal', region: 'emerald', x: 18, z: -24, kind: 'crystal' },
  { id: 'frost-crystal', name: 'Frost Crystal', region: 'frozen', x: 14, z: -252, kind: 'crystal' },
  { id: 'aurora-feather', name: 'Aurora Feather', region: 'frozen', x: -20, z: -218, kind: 'feather' },
  { id: 'ice-orb', name: 'Ice Orb', region: 'frozen', x: -30, z: -248, kind: 'orb' },
  { id: 'snow-lantern', name: 'Snow Lantern', region: 'frozen', x: 26, z: -224, kind: 'lantern' },
  { id: 'volcanic-crystal', name: 'Volcanic Crystal', region: 'volcanic', x: -252, z: 44, kind: 'crystal' },
  { id: 'ember-gem', name: 'Ember Gem', region: 'volcanic', x: -218, z: 52, kind: 'gem' },
  { id: 'ash-scroll', name: 'Ash Scroll', region: 'volcanic', x: -246, z: 8, kind: 'scroll' },
  { id: 'magma-orb', name: 'Magma Orb', region: 'volcanic', x: -214, z: 14, kind: 'orb' },
  { id: 'sun-gem', name: 'Sun Gem', region: 'desert', x: 252, z: 58, kind: 'gem' },
  { id: 'dune-feather', name: 'Dune Feather', region: 'desert', x: 216, z: 64, kind: 'feather' },
  { id: 'oasis-orb', name: 'Oasis Orb', region: 'desert', x: 258, z: 20, kind: 'orb' },
  { id: 'mirage-scroll', name: 'Mirage Scroll', region: 'desert', x: 214, z: 18, kind: 'scroll' },
  { id: 'sky-star', name: 'Sky Star', region: 'sky', x: 18, z: -162, y: 64, kind: 'star' },
  { id: 'wind-feather', name: 'Wind Feather', region: 'sky', x: -10, z: -136, y: 62, kind: 'feather' },
  { id: 'celestial-crystal', name: 'Celestial Crystal', region: 'sky', x: 22, z: -138, y: 63, kind: 'crystal' },
  { id: 'cloud-orb', name: 'Cloud Orb', region: 'sky', x: -14, z: -160, y: 62, kind: 'orb' },
];

// ------------------------------------------------------------------- shop
// price is in coins. effect: { type, amount } applied by the game loop.
export const SHOP_ITEMS = [
  { id: 'health-potion', name: 'Health Potion', price: 30, currency: 'coins', description: 'Restores 60 health.', effect: { type: 'heal', amount: 60 } },
  { id: 'stamina-potion', name: 'Stamina Potion', price: 25, currency: 'coins', description: 'Restores 50 stamina.', effect: { type: 'stamina', amount: 50 } },
  { id: 'crystal-shard', name: 'Crystal Shard', price: 80, currency: 'coins', description: 'A shard of pure magic crystal.', effect: { type: 'crystals', amount: 1 } },
  { id: 'dragon-treat', name: 'Dragon Treat', price: 20, currency: 'coins', description: 'A crunchy treat dragons love. Raises bond.', effect: { type: 'dragon-bond', amount: 25 } },
  { id: 'golden-dragon-treat', name: 'Golden Dragon Treat', price: 60, currency: 'coins', description: 'A rare golden treat. Greatly raises bond.', effect: { type: 'dragon-bond', amount: 75 } },
  { id: 'revival-elixir', name: 'Revival Elixir', price: 150, currency: 'coins', description: 'Revives a fallen rider or dragon.', effect: { type: 'revive', amount: 1 } },
];

// ---------------------------------------------------------------- lookups
const NPC_BY_ID = new Map(NPCS.map((n) => [n.id, n]));
const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
const DUNGEON_BY_ID = new Map(DUNGEONS.map((d) => [d.id, d]));
const TREASURE_IDS = new Set(TREASURES.map((t) => t.id));
const COLLECTIBLE_IDS = new Set(COLLECTIBLES.map((c) => c.id));

export function getNpc(id) { return NPC_BY_ID.get(id) ?? null; }
export function getQuest(id) { return QUEST_BY_ID.get(id) ?? null; }
export function getDungeon(id) { return DUNGEON_BY_ID.get(id) ?? null; }

// ------------------------------------------------------------------ state
export function defaultWorldState() {
  return {
    regions: ['emerald'],       // discovered region ids
    quests: {},                  // id -> { status: 'active'|'completed', progress: { objectiveId: n } }
    completedQuests: [],         // quest ids, in completion order
    treasures: [],               // opened treasure ids
    collectibles: [],            // collected collectible ids
    unlocked: ['emerald'],       // fast-travel point / region ids unlocked
    npcsMet: [],                 // npc ids talked to
    dungeons: {},                // id -> { completed, solved, chestOpened }
    secrets: [],                 // free-form secret ids found
    // THE FALL OF THE DRAGON KINGDOM progression: regional story-boss ids
    // defeated, cinematic ids already played, final boss (Vharok) defeated.
    story: { bosses: [], cinematics: [], finalBoss: false },
  };
}

const ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;

function cleanIdList(value, allowed = null, cap = 200) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!ID_RE.test(id) || seen.has(id)) continue;
    if (allowed && !allowed.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= cap) break;
  }
  return out;
}

function clampCount(value, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, Math.floor(n));
}

function sanitizeQuests(rawQuests, completedSet) {
  const quests = {};
  const source = (rawQuests && typeof rawQuests === 'object' && !Array.isArray(rawQuests))
    ? rawQuests : {};
  for (const [id, entry] of Object.entries(source)) {
    const quest = QUEST_BY_ID.get(id);
    if (!quest) continue;
    let status = null;
    let rawProgress = {};
    if (typeof entry === 'string') {
      status = entry;
    } else if (entry === true) {
      status = 'completed';
    } else if (entry && typeof entry === 'object') {
      status = entry.status;
      if (entry.progress && typeof entry.progress === 'object') rawProgress = entry.progress;
      else if (entry.objectives && typeof entry.objectives === 'object') rawProgress = entry.objectives;
      else if (Number.isFinite(entry.progress) && quest.objectives[0]) {
        rawProgress = { [quest.objectives[0].id]: entry.progress };
      }
    } else {
      continue;
    }
    const progress = {};
    let anyProgress = false;
    for (const objective of quest.objectives) {
      progress[objective.id] = clampCount(rawProgress[objective.id], objective.count);
      if (progress[objective.id] > 0) anyProgress = true;
    }
    if (completedSet.has(id) || status === 'completed') {
      for (const objective of quest.objectives) progress[objective.id] = objective.count;
      quests[id] = { status: 'completed', progress };
      completedSet.add(id);
    } else if (status === 'active' || anyProgress) {
      quests[id] = { status: 'active', progress };
    }
    // 'available' / 'locked' / junk entries carry no state: status is derived.
  }
  // Completed quests recorded only in completedQuests get a full entry too.
  for (const id of completedSet) {
    if (!quests[id]) {
      const quest = QUEST_BY_ID.get(id);
      const progress = {};
      for (const objective of quest.objectives) progress[objective.id] = objective.count;
      quests[id] = { status: 'completed', progress };
    }
  }
  return quests;
}

function sanitizeDungeons(raw) {
  const dungeons = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return dungeons;
  for (const [id, entry] of Object.entries(raw)) {
    if (!DUNGEON_BY_ID.has(id)) continue;
    if (entry === true || entry === 'completed') {
      dungeons[id] = { completed: true, solved: true, chestOpened: false };
    } else if (entry && typeof entry === 'object') {
      const clean = {
        completed: entry.completed === true,
        solved: entry.solved === true || entry.completed === true,
        // `chest` was the pre-V9 runtime's field name for the main chest.
        chestOpened: entry.chestOpened === true || entry.opened === true ||
          entry.chest === true,
      };
      // V9 explorable-dungeon progress. Optional fields are only present
      // when meaningful, so pre-V9 saves sanitize to their exact old shape.
      if (entry.entered === true) clean.entered = true;
      if (entry.bossDefeated === true) clean.bossDefeated = true;
      const side = cleanIdList(entry.sideChests,
        new Set(['west', 'east', 'elite']));
      if (side.length) clean.sideChests = side;
      const clears = clampCount(entry.clears, 9999);
      if (clears > 0) clean.clears = clears;
      // V9 Stage 9: first-clear reward completion (anti-dupe). A dungeon
      // completed before Stage 9 counts as first-clear-claimed only when
      // the flag says so; the runtime backfills it from `completed`.
      if (entry.firstClearClaimed === true) clean.firstClearClaimed = true;
      if (entry.bossRewardClaimed === true) clean.bossRewardClaimed = true;
      const lastRun = clampCount(entry.lastRun, 999999);
      if (lastRun > 0) clean.lastRun = lastRun;
      dungeons[id] = clean;
    }
  }
  return dungeons;
}

const STORY_BOSS_IDS = new Set(STORY_BOSSES.map((b) => b.id));

function sanitizeStory(raw) {
  const story = { bosses: [], cinematics: [], finalBoss: false };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return story;
  story.bosses = cleanIdList(raw.bosses, STORY_BOSS_IDS);
  story.cinematics = cleanIdList(raw.cinematics);
  story.finalBoss = raw.finalBoss === true || story.bosses.includes('final-boss');
  if (story.finalBoss && !story.bosses.includes('final-boss')) {
    story.bosses.push('final-boss');
  }
  return story;
}

/**
 * Robustly normalize any saved / junk value into a valid world state.
 * Never throws. Unknown ids are dropped (except free-form `secrets` and
 * fast-travel `unlocked` point ids), duplicates removed, quest progress
 * clamped, completedQuests and quest entries kept in sync, and the
 * starting region is always discovered + unlocked. Discovering a region
 * unlocks its fast-travel hub and vice versa.
 */
export function sanitizeWorldState(value) {
  const state = defaultWorldState();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return state;

  const regionSet = new Set(REGION_IDS);
  state.regions = cleanIdList(value.regions, regionSet);
  state.unlocked = cleanIdList(value.unlocked);
  for (const region of state.regions) {
    if (!state.unlocked.includes(region)) state.unlocked.push(region);
  }
  for (const id of state.unlocked) {
    if (regionSet.has(id) && !state.regions.includes(id)) state.regions.push(id);
  }
  if (!state.regions.includes('emerald')) state.regions.unshift('emerald');
  if (!state.unlocked.includes('emerald')) state.unlocked.unshift('emerald');

  const completed = cleanIdList(value.completedQuests, new Set(QUEST_BY_ID.keys()));
  const completedSet = new Set(completed);
  state.quests = sanitizeQuests(value.quests, completedSet);
  state.completedQuests = [...completedSet];

  state.treasures = cleanIdList(value.treasures, TREASURE_IDS);
  state.collectibles = cleanIdList(value.collectibles, COLLECTIBLE_IDS);
  state.npcsMet = cleanIdList(value.npcsMet, new Set(NPC_BY_ID.keys()));
  state.secrets = cleanIdList(value.secrets);
  state.dungeons = sanitizeDungeons(value.dungeons);
  state.story = sanitizeStory(value.story);
  return state;
}

/** Normalize a mutable state object in place, preserving extra fields. */
function ensureState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  Object.assign(state, sanitizeWorldState(state));
  return state;
}

// ----------------------------------------------------------------- quests
/**
 * 'locked' | 'available' | 'active' | 'completed'.
 * Unknown quest ids report 'locked'. Read-only: does not mutate state.
 */
export function questStatus(state, id) {
  const quest = QUEST_BY_ID.get(id);
  if (!quest) return 'locked';
  const clean = sanitizeWorldState(state);
  const entry = clean.quests[id];
  if (entry?.status === 'completed' || clean.completedQuests.includes(id)) return 'completed';
  if (entry?.status === 'active') return 'active';
  if (quest.prereq && !clean.completedQuests.includes(quest.prereq)) return 'locked';
  return 'available';
}

/**
 * Accept an available quest. Mutates state.
 * Returns true only when the quest was available and is now active;
 * false for locked / already active / completed / unknown quests.
 * Quests are never auto-accepted by progressEvent.
 */
export function acceptQuest(state, id) {
  const quest = QUEST_BY_ID.get(id);
  if (!quest || !ensureState(state)) return false;
  if (questStatus(state, id) !== 'available') return false;
  const progress = {};
  for (const objective of quest.objectives) progress[objective.id] = 0;
  state.quests[id] = { status: 'active', progress };
  return true;
}

/**
 * Per-objective progress for a quest id or quest object:
 * [{ id, label, event, target, count, current, done }].
 * Unknown quests return []. Read-only.
 */
export function objectiveProgress(state, questOrId) {
  const quest = typeof questOrId === 'string' ? QUEST_BY_ID.get(questOrId) : questOrId;
  if (!quest || !Array.isArray(quest.objectives)) return [];
  const clean = sanitizeWorldState(state);
  const entry = clean.quests[quest.id];
  const completed = entry?.status === 'completed' || clean.completedQuests.includes(quest.id);
  return quest.objectives.map((objective) => {
    const current = completed
      ? objective.count
      : clampCount(entry?.progress?.[objective.id], objective.count);
    return {
      id: objective.id,
      label: objective.label,
      event: objective.event,
      target: objective.target,
      count: objective.count,
      current,
      done: current >= objective.count,
    };
  });
}

function eventMatches(objectiveEvent, event) {
  if (objectiveEvent === event) return true;
  const [oVerb, oTarget] = String(objectiveEvent).split(':');
  const [eVerb, eTarget] = String(event).split(':');
  if (!oVerb || oVerb !== eVerb) return false;
  return !oTarget || !eTarget || oTarget === 'any' || eTarget === 'any';
}

/** World bookkeeping that happens whether or not a quest is active. */
function trackWorldEvent(state, event) {
  const [verb, target] = event.split(':');
  if (!target || target === 'any') return;
  const add = (list, id) => { if (!list.includes(id)) list.push(id); };
  if (verb === 'talk' && NPC_BY_ID.has(target)) add(state.npcsMet, target);
  else if (verb === 'discover' && REGION_IDS.includes(target)) {
    add(state.regions, target);
    add(state.unlocked, target);
  } else if (verb === 'treasure' && TREASURE_IDS.has(target)) add(state.treasures, target);
  else if (verb === 'collect' && COLLECTIBLE_IDS.has(target)) add(state.collectibles, target);
  else if (verb === 'dungeon' && DUNGEON_BY_ID.has(target)) {
    const entry = state.dungeons[target] ?? { completed: false, solved: false, chestOpened: false };
    entry.completed = true;
    entry.solved = true;
    entry.entered = true;
    entry.bossDefeated = true;
    entry.clears = Math.max(1, clampCount(entry.clears, 9999));
    state.dungeons[target] = entry;
  } else if (verb === 'defeat' && STORY_BOSS_IDS.has(target)) {
    // Story bosses: "defeat:boss-<region>" and "defeat:final-boss" (Vharok).
    if (!state.story || typeof state.story !== 'object') {
      state.story = { bosses: [], cinematics: [], finalBoss: false };
    }
    if (!Array.isArray(state.story.bosses)) state.story.bosses = [];
    add(state.story.bosses, target);
    if (target === 'final-boss') state.story.finalBoss = true;
  }
}

/**
 * Feed a game event into active quests. Mutates state.
 * Only quests active at call time progress (no auto-accept; a quest
 * unlocked by this event does not also consume it). Completing every
 * objective completes the quest and unlocks its dependents.
 * Rewards are NOT granted here — they are returned for the caller.
 *
 * Returns {
 *   updated:   [questId, ...]        quests whose progress changed
 *   completed: [quest, ...]          copies of quests completed now
 *   rewards:   { xp, coins, crystals } summed rewards of `completed`
 * }
 * Also tracks world state from the event (talk -> npcsMet,
 * discover -> regions + unlocked, treasure/collect/dungeon records).
 */
export function progressEvent(state, event, amount = 1) {
  const result = { updated: [], completed: [], rewards: { xp: 0, coins: 0, crystals: 0 } };
  if (!ensureState(state)) return result;
  if (typeof event !== 'string' || !event.trim()) return result;
  const cleanEvent = event.trim();
  const step = Math.floor(Number(amount));
  if (!Number.isFinite(step) || step < 1) return result;

  trackWorldEvent(state, cleanEvent);

  const activeIds = Object.keys(state.quests)
    .filter((id) => state.quests[id].status === 'active');
  for (const id of activeIds) {
    const quest = QUEST_BY_ID.get(id);
    const entry = state.quests[id];
    let matched = false;
    let changed = false;
    for (const objective of quest.objectives) {
      if (!eventMatches(objective.event, cleanEvent)) continue;
      matched = true;
      const before = entry.progress[objective.id] ?? 0;
      const after = Math.min(objective.count, before + step);
      if (after !== before) {
        entry.progress[objective.id] = after;
        changed = true;
      }
    }
    if (!matched) continue;
    if (changed) result.updated.push(id);
    const done = quest.objectives.every(
      (objective) => (entry.progress[objective.id] ?? 0) >= objective.count,
    );
    if (done) {
      entry.status = 'completed';
      if (!state.completedQuests.includes(id)) state.completedQuests.push(id);
      result.completed.push({
        ...quest,
        objectives: quest.objectives.map((o) => ({ ...o })),
        reward: { ...quest.reward },
      });
      result.rewards.xp += quest.reward.xp;
      result.rewards.coins += quest.reward.coins;
      result.rewards.crystals += quest.reward.crystals;
    }
  }
  return result;
}

// ------------------------------------------------------------ fast travel
/**
 * Whether the player can fast-travel to a point id (region hub id, or any
 * id previously passed to unlockLocation) or a point object with an id /
 * region. Read-only.
 */
export function canFastTravel(state, pointId) {
  const id = pointId && typeof pointId === 'object' ? pointId.id : pointId;
  const region = pointId && typeof pointId === 'object' ? pointId.region : null;
  if (typeof id !== 'string' || !ID_RE.test(id)) return false;
  const clean = sanitizeWorldState(state);
  if (clean.unlocked.includes(id)) return true;
  const point = FAST_TRAVEL_POINTS.find((p) => p.id === id);
  const pointRegion = region ?? point?.region;
  return Boolean(pointRegion && clean.unlocked.includes(pointRegion));
}

/**
 * Unlock a fast-travel point / region id. Mutates state; unlocking a
 * region also marks it discovered. Returns true when the point is
 * unlocked after the call (idempotent), false for invalid ids / state.
 */
export function unlockLocation(state, id) {
  if (!ensureState(state)) return false;
  if (typeof id !== 'string' || !ID_RE.test(id.trim())) return false;
  const cleanId = id.trim();
  if (!state.unlocked.includes(cleanId)) state.unlocked.push(cleanId);
  if (REGION_IDS.includes(cleanId) && !state.regions.includes(cleanId)) {
    state.regions.push(cleanId);
  }
  return true;
}
