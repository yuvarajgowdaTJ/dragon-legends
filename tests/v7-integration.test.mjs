import {test} from 'node:test';import assert from 'node:assert/strict';
import {createSave,SAVE_KEY} from '../src/dragon/save.js';
import {regionAt,FAST_TRAVEL_POINTS} from '../src/world/regions.js';
import {heightAt} from '../src/world/terrain.js';
import {NPCS,QUESTS,DUNGEONS,TREASURES,acceptQuest,progressEvent,questStatus,canFastTravel,unlockLocation} from '../src/adventure/core.js';
const fake=init=>{const m=new Map(Object.entries(init||{}));return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),map:m}};
test('V6.2 save migrates: progression kept, world defaults added, reload persists quests',()=>{
  const st=fake({[SAVE_KEY]:JSON.stringify({dragons:[{id:'d1',name:'Pip'}],activeId:'d1',zephyraFriend:true,combat:{level:4,xp:20,coins:99,crystals:3,kills:7,bossDefeated:true,rareRewards:1,rareItems:['dragon-scale']}})});
  const save=createSave(st),s=save.load();
  assert.equal(s.combat.coins,99);assert.equal(s.dragons[0].name,'Pip');assert.deepEqual(s.world.regions,['emerald']);
  assert.equal(acceptQuest(s.world,'main-01-meet-trainer'),true);
  progressEvent(s.world,'talk:mira');
  assert.equal(questStatus(s.world,'main-01-meet-trainer'),'completed');
  assert.equal(questStatus(s.world,'main-02-frozen-discovery'),'available');
  save.persist(s);const r=save.load();
  assert.equal(questStatus(r.world,'main-01-meet-trainer'),'completed');assert.equal(r.combat.level,4);
});
test('five regions reachable, fast travel unlocks on discovery',()=>{
  assert.equal(regionAt(0,0,5).id,'emerald');assert.equal(regionAt(0,-235,5).id,'frozen');
  assert.equal(regionAt(-235,30,5).id,'volcanic');assert.equal(regionAt(235,40,5).id,'desert');
  assert.equal(regionAt(5,-150,64).id,'sky');
  for(const p of FAST_TRAVEL_POINTS){assert.ok(Math.hypot(p.x,p.z)<410);assert.ok(Number.isFinite(heightAt(p.x,p.z)))}
  const s=createSave(fake()).load();
  assert.equal(canFastTravel(s.world,'frozen'),false);
  unlockLocation(s.world,'frozen');assert.equal(canFastTravel(s.world,'frozen'),true);
});
test('treasures, npcs and quest data wired',()=>{
  assert.equal(DUNGEONS.length,5);assert.ok(NPCS.length>=10);assert.ok(QUESTS.length>=12);assert.ok(TREASURES.length>=10);
  const roles=new Set(NPCS.map(n=>n.role));
  for(const r of['trainer','merchant','villager','scholar','royal'])assert.ok(roles.has(r),r);
});
