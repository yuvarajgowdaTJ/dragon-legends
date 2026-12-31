# Dragon Legends V11.0 — Final Integration & QA

V11.0 is the deployment-ready integration pass on V10.5 (massive
dungeons, grand palace, world polish, advanced lighting): Three.js
vendor code-splitting for cache reuse, a loading screen, throttled
per-frame proximity scans, and 264 automated tests covering flight,
combat, regions, quests, bosses, dungeons, palace, day/night,
rewards and legacy saves. No gameplay, progression or save changes.
Run on Windows: unzip, `cd dragon-legends`, `npm.cmd install`,
`npm.cmd test`, `npm.cmd run dev` (open the localhost URL in Chrome).

# Dragon Legends V10.4 — Main World Environment Polish

V10.4 adds a world-polish layer (src/world/world-polish*.js): 19 new
landmarks (towers, giant crystals, dragon statues, caves, shrines,
ruins), 8 stone pathways, 3 bridges, 5 wide dragon landing pads,
3 new sky islets, a distant mountain ring, ponds, and ~1,200 instanced
scatter items (glowing trees, palms, mushrooms, bushes, rock spires,
crystal clusters, lanterns) — all region-checked and clear of palace,
dungeon entrances, pads and travel corridors. Gameplay, quests, saves
and progression are unchanged. Tests: 253/253.

V10.3: Grand Dragon Palace — 104x48 dragon precinct north of the gate
(24-wide avenue, two 30-diameter landing/display pads), gate widened
to 22x16 (largest dragon wingspan 19.2), palace/sanctuary doors 10
wide, mega towers, sky bridges, dragon statues, gardens, waterfall
walls, floating islets, balconies/mezzanines, night-boosted magical
lighting. Rooms, progression, sanctuary, saves preserved.
V10.2: massive dragon dungeons. V10.1: dungeon encounter waves.

# Dragon Legends V10.2 — Massive Dragon Dungeons

V10.2: all five dungeons rebuilt at dragon scale — 20x18 cave-mouth
entrances with dragon statues, pillars, crystals and landing courtyards;
interiors 150x204 with 30-high vaulted ceilings, 18-wide flyable
corridors and 18x18 doors, central dragon arena with ancient skeleton,
boss arena 66x54, glowing streams, waterfalls, and three glowing exit
gates per dungeon (main gate, central sky shaft, boss sky gate).
Enemies, bosses, combat, rewards, progression and saves unchanged.

# Dragon Legends V10.3 — Grand Dragon Palace (history)

V9 is complete (Stages 1-13). Install/run on Windows:

    npm.cmd install
    npm.cmd run dev      # open the printed localhost URL in Chrome (Node 18+)

(Plain `npm` can fail on Windows PowerShell execution policy — use
`npm.cmd`. On macOS/Linux `npm install && npm run dev` works.
Production build: `npm.cmd run build`. Tests (after install): `npm.cmd test`.)

Stage 10 — palace progression: the Dragon Palace is restored wing by
wing (Levels 1-6: Ruined Palace → First Restoration → Treasure Wing →
Royal Restoration → Elemental Sanctuary → Grand Palace). Renown comes
mainly from dungeon bosses (120 each) topped up by achievements
(quests, treasures, dragons collected, legendaries, replay clears);
restore at the Mission Hall board (G) — or the Treasure vault — one
wing at a time. Level 2 unlocks the Equipment Room (forge opens your
inventory), Level 3 the Treasure Chamber; ruined wings are chained
shut with rubble/vines until restored. Sanctuary capacity expands
through the stable palaceLevel hook: 16 → 18 → 20 → 22 → 25 → 26
perches (extra wall perches, two raised sky roosts, elemental garden
cushions, grand perch). Level 4 improves the throne (dais, banners,
braziers) and strengthens the Healing Hall pool (7 → 12 → 16 HP/s);
Level 5 adds fire/ice/storm dragon areas in the Sanctuary; Level 6
adds the grand arch/halo throne. The five dungeon bosses each earn a
named trophy (Heartwood Crown, Rimeheart Shard, Forgemaster Core,
Sunken Scarab Seal, Tempest Feather) displayed on Throne Room
pedestals. Each restored level also has a one-time renown cache
(coins + crystals) claimed from the palace panel. Level, trophies and
claimed caches save; older saves migrate (trophies backfill from
defeated bosses, restoration waits at the board).
Stage 11 — UI polish: prompts, dragon commands, abilities, dungeon
tracker, boss/enemy health bars, toasts and reward panels share one
lane system (abilities → commands → prompt above the dock; centre
column width-capped so it never slides under side panels; dungeon
tracker pushes dragon/egg cards down instead of covering them).
Verified headless with zero overlaps/clipping at 800x600, 1024x640,
1366x768, 1600x900, 1920x1080 and 2560x1440.
Stage 12 — performance: collision broadphase is now a spatial hash
grid (dynamic dragon/sanctuary colliders checked separately; hot
paths reuse scratch arrays, zero per-frame allocation), distant
idle/patrol enemies tick at ~3-4 Hz with accumulated dt (open world
and dungeon rooms alike; bosses/engaged always full rate), dragon
assist context is distance-prefiltered and pooled, projectiles are
pooled and capped at 64, dungeon monsters capped at 12 (boss summons
revive, never add), drop meshes share assets, particles skip
scan/upload when idle and scale with quality, palace/sanctuary cull
when far, shadow anchor snaps to stop shimmer, and adaptive quality
steps pixel ratio / shadow map / particle density / bloom from
frame-time EMA with hysteresis. `window.__dragonLegends.perf` exposes
frame ms, quality, per-subsystem ms, draw calls and triangles.
Stage 13 — testing: full unit suite (progression/UI/perf tests added),
production build, and headless playthrough checks (palace enter/exit,
locked wings, restore flow, caches, trophies, sanctuary capacity,
stable switch, save/reload, dungeon enter/exit, UI overlap audit at
six resolutions, perf snapshot) with screenshots in v9-check/.

Known limitations: palace restoration is claimed manually at the
Mission Board (by design — renown alone does not rebuild wings);
extra sanctuary roosts are raised platforms, so large dragons rest
above the floor there; adaptive quality may briefly soften resolution
on slow devices (B still toggles bloom manually); dungeon interiors
are instance spaces, so the dragon's flight ceiling applies inside;
headless checks use software rendering, so absolute FPS there is not
representative of a real GPU.

V9 Stage 1 — bug fixes: duplicate owned-dragon ids in a stored save are
deduped on load (later entry wins, progression preserved); every main-loop
subsystem is isolated so one throw cannot kill the animation loop (errors
logged once per subsystem, never swallowed); player/camera/dragon/riding
collision scans are broadphased instead of walking the full collider
registry every step. Stage 2 — Dragon Palace: a real enterable white/pink
palace south of Emerald Village (centre 0,165) with a 14-wide openable
gate, colonnaded fountain courtyard, Mission Hall, Equipment Room,
Healing Hall (pool restores HP), Treasure Chamber, Throne Room and Dragon
Sanctuary. Doors open/close with G (also from dragonback at the wide
doors, so you can ride out through the gate); walls/doors use segment
colliders with sliding. Fast-travel shrine outside the gate, tracker +
map landmark included. Stage 3 — Dragon Sanctuary stable: owned dragons rest physically in
the sanctuary on auto-assigned nests/perches (6 adult + 10 baby = every
dragon that can be owned) with nameplates and idle/rest poses, using
their real models and palettes. Approach one and press G for its panel:
select any dragon, rename, level/XP/health/element/rarity, make active
companion (embodied beside you; the previous companion takes its perch —
the active dragon's perch shows a nameplate marker instead of a duplicated
body), or release from the sanctuary, which only frees the perch: the
dragon stays in your collection with all progression and can be assigned
back. Perch assignments, panel selection, releases and the active dragon
save and restore exactly; saves remain compatible. Stage 4 — accessible
dungeons: all five existing dungeons (Mossy Hollow/Emerald, Frostfall
Crypt/Frozen, Ember Forge/Volcanic, Sunken Tomb/Desert, Sky Temple/Sky)
are now physical places. Each has a themed stone entrance in the world
with the carved purple glowing door (eyes, teeth, keyhole, braziers,
stairs, name sign); press G at the door to cross into a real explorable
interior — entry hall, side chambers, central court, elite vault and
boss arena joined by dragon-wide corridors and swinging doors (G), with
themed lighting/atmosphere, traps (poison vents, frost runes, lava
vents, spike traps, storm runes), side/elite/main treasure chests, and
the existing rune/lever/pressure puzzle spread across the rooms to
unlock the boss door. Your dragon comes with you, mounted or following,
can be ridden inside, and flight is capped by the interior ceiling.
Stage 5 — dungeon monster AI: themed variants (skeletons, poison
slingers, ice/magma/moss/scarab/sand/storm overlays on the shared combat
models) idle, patrol, detect you and your dragon only with line of sight
(no attacks through walls), chase (pathfinding around corners), wind up
and strike, defend, stagger, retreat home and heal, and drop physical
coins/crystals/health orbs. Target choice is per type (wolves harry the
dragon, skeletons hunt the rider); elites are bigger with gold health
bars and guaranteed crystals; each dungeon ends in a basic boss
encounter (slam/volley/charge, enrage under 35% HP — full boss mechanics
are a later stage) guarding the main reward chest. An objective tracker,
entrance/door prompts and floating enemy health bars cover progress;
dragon HP inside a dungeon is dungeon-local (it retreats to the entrance
to rest instead of dying). Dungeon progress (entered/solved/side
chests/boss/clears) saves compatibly with older saves.

Stage 6 — dragon-assisted combat: mounted, W rides on the ground
(A/D turn, Shift trot, S brake/reverse) and Space takes off only where
the space allows it — dungeon corridors and low ceilings stay grounded,
flying into a narrow passage lands you, and the dungeon ceiling caps
flight. Q dodges (with i-frames) on the ground or in the air; 1-4 fire
the dragon's abilities with mounted targeting range. On foot your sword
is LMB/RMB while the dragon fights beside you on its own cooldowns
(bite, elemental breath, wing burst into clusters — never continuous
damage): it follows, detects threats with line of sight, protects you,
pathfinds around dungeon corners, steers around open-world obstacles,
and returns. Commands: F/5 Follow, X/6 Attack, Z/7 Stay, V/8 Return,
or click the command bar. Works in dungeons and the open world.
Stage 7 — elemental identity for every dragon: Fire burns with AoE
splash, Ice freezes/slows, Lightning chains and stuns, Nature roots
and heals, Shadow weakens (enemies deal less, take more) and
teleports, and Zephyra is Wind — knockback and AoE disruption that
breaks enemy windups and boss telegraphs. Shield abilities grant a
real shield plus an elemental burst. Bosses resist hard control.
Stage 8 — unique dungeon bosses: Briarheart, the Rime Revenant,
Magmorath, Khaemwaset and Astrael are large, distinctly silhouetted
encounters with a letterboxed intro cinematic (click/Enter skips),
health bar with phase readout, six telegraphed patterns each across
three phases (slams, volleys, spirals, ground zones, cones, charges,
leaps, summons, a phantom teleport), enrage under 35% HP, stagger
interrupts from heavy damage, damage reactions, a death animation
and line, and patterns that can hit you or your dragon. Every special
is telegraphed and cooldown-gated, so fights stay fair.
Stage 9 — rewards & inventory: boss kills and main/elite/side chests
pay gold, XP, dragon XP, crystals, equipment/accessories, dragon
gear, rare elemental eggs and legendary materials, scaled by dungeon
difficulty. First clear pays full with unique items; replays pay a
reduced rate and can rarely roll a material or egg, never a duplicate
unique. Every payout is claim-keyed in the save, so nothing can pay
twice. Inventory (I) shows combined equipment stats and lets you
equip/unequip weapon/armor/accessory/dragon gear (sword and ability
damage, cooldowns, max HP, damage taken, healing, dragon damage/HP/XP,
XP and coin gains are all functional), forge-upgrade items with
legendary materials + crystals, and hatch rare eggs into real baby
dragons for your collection.

# Dragon Legends V8.2

V8.2 — Realistic Legendary Dragons: all six dragons remodelled procedurally
from the reference sheet (Zephyra silver-white/gold antlers/cyan translucent
wings; Verdant mossy emerald/branch antlers/leaf wings; Inferno black volcanic/
magma cracks/orange membranes; Frostbane white-ice/crystal spikes; Stormwing
dark-blue sleek/gold-edged swept wings/lightning; Eclipse obsidian/violet
membranes/serpentine) with scale textures/plates, muscular anatomy, detailed
heads/teeth/claws, articulated tails and structured veined wings. 17 animation
modes per dragon (idle breathing, head turn/tilt, blink, jaw, neck, tail sway,
wing fold/stretch, walk, run, turn, roar, attack, takeoff, fly, hover, glide,
bank, dive, land, rest, sleep) with per-dragon personality; dragons look at
the player, react to nearby enemies and glance back at their rider. Abilities
(1-4) have distinct prep/charge-up, attack, impact and recovery per dragon
with individual sounds (scripts/make_dragon_audio.py): Verdant Nature Energy
Breath/Wing Gust/Forest Wrath/Aegis Shield; Inferno Magma Torrent/Cinder
Cyclone/Eruption Roar/Obsidian Aegis; Frostbane Glacial Breath/Ice Spikes/
Frozen Tempest/Crystal Barrier; Stormwing Thunder Breath/Lightning Dash/
Storm Roar/Thunder Shield; Eclipse Shadow Breath/Void Surge/Dark Roar/Shadow
Shield; Zephyra Ember Breath/Wing Gust/Fearsome Roar/Aegis Shield. Elemental
flight particles tint per dragon. V8 saves remain compatible.

V8 — Legendary Dragons & THE FALL OF THE DRAGON KINGDOM: five fully
functional legendary dragons, each a unique procedural model (not a
recolour) with its own proportions, wings, horns, tail, materials,
animations (idle/walk/run/fly/glide/hover/takeoff/land/attack) and four
elemental abilities on keys 1-4:
- Inferno (Fire, Volcanic Lands) — burn damage-over-time
- Frostbane (Ice, Frozen Kingdom) — freeze/slow
- Stormwing (Lightning, Sky Kingdom) — chain lightning + stun
- Verdant (Nature, Emerald Forest) — root + healing
- Eclipse (Shadow, Desert Kingdom) — void burst + shadowstep
Find each legendary egg (marked on the map, N), hatch it (Legendary
guaranteed), and it awakens rideable at once: press E to mount, fly with
the full V5 flight system, fight mounted with its elemental abilities.
Switch active companions any time in Dragons (C) — Zephyra and all babies
are preserved. Every dragon (Zephyra included) earns XP and levels up
from combat and ability use; ability damage scales with dragon level.

Storyline: 12 main quests (auto-tracked in the HUD) plus 5 legendary
discovery quests, 6 new NPCs (Aurelia's spirit + five regional wardens),
five regional bosses (Thornmaw, Rimefang, Magmor, Sirocco, Tempest
Herald) and a final boss, Vharok the Hollow King — distinct from the
Ancient Shadow Guardian. Cinematic letterboxed introductions play for
story beats, legendary awakenings and boss entrances (click/Enter/Esc to
skip). Bosses and story progress save; V7.1 saves migrate automatically.


V7.1 visual quality: responsive HUD with safe margins at 1366x768 / 1920x1080 / 2560x1440 (stats, quest tracker, controls, centred abilities, buttons never clipped), ambient + fill lighting and emissive floors so the player and trees stay readable at sunset, brighter terrain detail, wider softer shadows, farther fog for distant scenery. No gameplay changes.
Zephyra has a roar (volume slider on her card, M mutes). Regenerate it with `python3 scripts/make_roar.py`.
Phase 3: meet Zephyra the Azure Crestwing near the start. E interact, F follow/stop, C collection.
    npm install
    npm run dev      # open the printed localhost URL in Chrome (Node 18+)

Click to look around. WASD move, Shift sprint, Space jump, Q dodge roll
(Ctrl or double-tap W also roll), wheel zoom, B glow on/off (turn off if
slow), I inventory, C dragons, M mute, Esc free the mouse.

Phase 2 — advanced player system: procedural idle/walk/run/sprint/jump/fall/
land/roll animation (two-segment limbs, speed-based cadence and stride),
body bob/lean/banking, slope alignment, landing squash, Q dodge roll with
burst + cooldown (roll just before a hard landing to cancel fall damage),
smooth acceleration, collision with trees/rocks/crystals/mountains (sliding,
no tunnelling, cannot roll through objects), and a third-person camera with
follow lag, sprint FOV kick, roll dip, shoulder offset, smoothed zoom and
terrain/obstacle collision. Polish: footstep + landing dust, blob shadow,
crystal proximity sparkles, procedural movement sounds (no audio assets).

Phase 4 — eggs, hatching, rarity: six glowing dragon eggs hide around the
island (meadow, river, ember, grove, storm, dusk). Approach one and press E
to inspect its species and transparent rarity odds (Common 45%, Uncommon
28%, Rare 15%, Epic 8%, Legendary 3%, Mythic 1%), then hatch it in a
cinematic sequence — glow, cracks, shaking, shell opening, baby reveal.
The baby dragon follows you (F toggles follow when it is the active
companion), chirps, and reacts to your jumps and rolls. Press C for the
collection: 3D preview, rename, and switch the active companion between
Zephyra and your hatched babies. Discovered eggs, dragons, names and the
active companion save in localStorage and survive refresh.
Hatch sounds are original local WAVs in public/audio (regenerate with
python3 scripts/make_hatch_audio.py). Tests: node --test tests/

Phase 5 — riding and flight: befriend Zephyra, then press E near her to
mount (or use Ride on her card). W flies forward, S slows, A/D turn with
banking, Space ascends, Ctrl descends, Shift boosts, E dismounts when low
and slow (land first). Wing flaps sync to speed, gliding (release W) saves
stamina; powered flight drains it, grounded rest regenerates it — watch the
stamina bar. At zero stamina Zephyra must glide down and land. The five
floating islands now have glowing landing pads: land, dismount, and walk
around up there. Flight sounds (wing flaps, wind, take-off, landing, calls)
are original local WAVs in public/audio (regenerate with
python3 scripts/make_flight_audio.py). M mutes everything.

Phase 5.1 — flight polish: two-phase wingbeats with joint lag, asymmetric
wings in turns, hover (Space + S at low speed), momentum flight with
controlled dives that gain speed, cinematic low-stamina gliding with
warnings, landing flare with leg reach and unsafe-landing protection,
banking flight camera, wind particles / wingtip trails / dive streaks,
clouds and aerial mist, rebalanced stamina, and a discoverable landmark
on every floating island (Standing Stones, Violet Star shrine, Sky Arch,
Ancient Sky Nest, Beacon of First Light — +25 XP each, saved).

Phase 6 — dragon combat & enemy AI: you carry a starlight sword.
Left mouse = basic attack, right mouse = heavy attack, Q = dodge roll
(rolling through an enemy strike dodges it). Command Zephyra with
1 = fire breath, 2 = wing blast, 3 = fearsome roar (frightens foes),
4 = guardian shield (damage reduced) — on the ground and in flight,
each with its own animation, effects and cooldown shown in the ability
bar. Shadow Wolves, Forest Goblins, Stone Guardians and Flying Shadow
Creatures patrol the island: they notice you, chase, telegraph their
strikes, and give up if you run far enough. Defeating them awards XP,
coins and magical crystals; levelling up raises max health. In the
stone-ring arena in the north-west waits THE ANCIENT SHADOW GUARDIAN —
a three-phase boss (slam, charge, shadow volleys, minion summons) with
its own health bar and music. Victory grants the Shadow Crest.
Level, XP, coins, crystals, kills and boss progress save locally and
survive refresh. Combat sounds are original local WAVs in public/audio
(regenerate with python3 scripts/make_combat_audio.py). M mutes.

Phase 7 — open-world adventure: the island is now the Emerald Forest at
the heart of a much larger continent. Fly or walk the corridors to the
Frozen Kingdom (north: snow peaks, frozen lake, ice castle), Volcanic
Lands (west: lava rivers, glowing crystals), Desert Kingdom (east:
dunes, pyramids, temple) and the Sky Kingdom (floating islands, sky
temples, floating waterfalls). Press N for the world map and fast
travel between discovered region shrines, G to talk to NPCs (trainers,
merchants with a coin shop, villagers, scholars, royalty), open
treasure chests, enter dungeons and use shrines. 17 quests (main
story chain, side, exploration, dragon, boss) track in the HUD; five
dungeons (forest temple, frozen dungeon, volcanic cave, desert
pyramid, sky temple) hide rune puzzles and chests (now full explorable
interiors — see V9 Stage 4+5 above). Rare region eggs
(frost, magma, dune, sky) join the original six. Day/night cycle,
region weather (rain, snow, ash, sandstorm, sky mist), wildlife and
per-region ambience (public/audio/ambience-*.wav, regenerate with
python3 scripts/make_ambience_audio.py). Regions, quests, treasures,
collectibles, NPCs met, dungeons and unlocked shrines save locally;
V6.2 saves migrate automatically with progression intact.

Next: growing up, more species, more rideable dragons.
