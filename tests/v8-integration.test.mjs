// V8 integration: legendary dragons + THE FALL OF THE DRAGON KINGDOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {LEGENDARIES,legendaryById,createLegendaryModel,createLegendaryAnimator,
  applyDragonXp,ZEPHYRA_ABILITIES} from '../src/dragon/legendary.js';
import {QUESTS,STORY_BOSSES,defaultWorldState,acceptQuest,progressEvent,
  questStatus,sanitizeWorldState} from '../src/adventure/core.js';
import {createSave,defaultState,addDragon,setActive} from '../src/dragon/save.js';

test('five legendaries: unique elements, abilities, rideable data',()=>{
  assert.equal(LEGENDARIES.length,5);
  assert.deepEqual(LEGENDARIES.map(d=>d.name).sort(),
    ['Eclipse','Frostbane','Inferno','Stormwing','Verdant']);
  assert.equal(new Set(LEGENDARIES.map(d=>d.element)).size,5);
  for(const d of LEGENDARIES){
    assert.equal(d.abilities.length,4);
    assert.deepEqual(d.abilities.map(a=>a.slot),['breath','wing','roar','shield']);
    assert.ok(d.saddle&&d.eggPos&&d.lore&&d.region);
  }
  const effects=new Set(LEGENDARIES.flatMap(d=>d.abilities.map(a=>a.effect)));
  for(const e of ['burn','freeze','chain','root','weaken','shadowstep','shield'])assert.ok(effects.has(e),e);
  assert.equal(ZEPHYRA_ABILITIES.length,4);
});

test('legendary models are distinct geometry, not recolours',()=>{
  const dims=[],counts=[];
  for(const d of LEGENDARIES){
    const m=createLegendaryModel(d);
    const box=new THREE.Box3().setFromObject(m.root);
    const size=box.getSize(new THREE.Vector3());
    dims.push([size.x,size.y,size.z].map(v=>v.toFixed(2)).join(','));
    let n=0;m.root.traverse(o=>{if(o.isMesh)n++});counts.push(n);
    for(const b of ['hips','chest','head','jaw','tail5','waL','waR','fuL','huR'])
      assert.ok(m.bones[b],d.id+' missing '+b);
  }
  assert.ok(new Set(dims).size>=4,'bounding boxes differ: '+dims.join(' | '));
  assert.ok(new Set(counts).size>=3,'part counts differ: '+counts.join(','));
});

test('every legendary animates fly/walk/breath distinctly',()=>{
  for(const d of LEGENDARIES){
    const m=createLegendaryModel(d),a=createLegendaryAnimator(m,d);
    a.play('fly');const z0=m.bones.waL.rotation.z;
    let moved=0;for(let i=0;i<40;i++){a.mixer.update(1/30);
      moved=Math.max(moved,Math.abs(m.bones.waL.rotation.z-z0))}
    assert.ok(moved>.15,d.id+' wings flap '+moved);
    a.play('walk');let leg=0;const l0=m.bones.fuL.rotation.x;
    for(let i=0;i<40;i++){a.mixer.update(1/30);
      leg=Math.max(leg,Math.abs(m.bones.fuL.rotation.x-l0))}
    assert.ok(leg>.1,d.id+' legs walk '+leg);
    a.play('breath');let jaw=0;
    for(let i=0;i<40;i++){a.mixer.update(1/30);jaw=Math.max(jaw,Math.abs(m.bones.jaw.rotation.x))}
    assert.ok(jaw>.15,d.id+' jaw opens '+jaw);
    for(const mode of ['idle','run','glide','hover','takeoff','land','roar','wingblast','shield','sleep']){
      a.play(mode);a.mixer.update(1/30);assert.equal(a.current,mode)}
  }
});

test('dragon levels/XP',()=>{
  const rec={level:1,xp:0};
  assert.equal(applyDragonXp(rec,50),0);
  assert.ok(applyDragonXp(rec,500)>=1);
  assert.ok(rec.level>=2);
});

test('storyline: 12 main quests completable in chain + 5 discovery quests',()=>{
  const story=QUESTS.filter(q=>q.id.startsWith('story-'));
  assert.equal(story.length,12);
  const legend=QUESTS.filter(q=>q.id.startsWith('legend-'));
  assert.equal(legend.length,5);
  const W=defaultWorldState();
  // complete prerequisite main-01
  assert.ok(acceptQuest(W,'main-01-meet-trainer'));
  progressEvent(W,'talk:mira');
  for(const q of story){
    assert.equal(questStatus(W,q.id),'available',q.id+' available');
    assert.ok(acceptQuest(W,q.id),q.id+' accepts');
    for(const o of q.objectives)
      for(let i=0;i<o.count;i++)progressEvent(W,o.event);
    assert.equal(questStatus(W,q.id),'completed',q.id+' completes');
  }
  for(const q of legend){
    if(questStatus(W,q.id)==='available'){
      assert.ok(acceptQuest(W,q.id));
      for(const o of q.objectives)for(let i=0;i<o.count;i++)progressEvent(W,o.event);
      assert.equal(questStatus(W,q.id),'completed',q.id);
    }
  }
});

test('five regional bosses + distinct final boss',()=>{
  assert.equal(STORY_BOSSES.length,6);
  assert.equal(STORY_BOSSES.filter(b=>b.final).length,1);
  assert.equal(new Set(STORY_BOSSES.map(b=>b.region)).size,5);
  const W=defaultWorldState();
  progressEvent(W,'defeat:boss-frozen');
  assert.ok(W.story.bosses.includes('boss-frozen'));
  progressEvent(W,'defeat:final-boss');
  assert.equal(W.story.finalBoss,true);
});

test('save: V7 save migrates, legendary + story persist',()=>{
  const store={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};
  const save=createSave(store);
  store.v=JSON.stringify({discovered:['meadow'],dragons:[{id:'d1',name:'Pip',species:'Sproutwing',rarity:'Rare',level:1}],
    activeId:'d1',zephyraFriend:true,combat:{level:3,xp:10,coins:50},
    world:{regions:['emerald','frozen'],completedQuests:['main-01-meet-trainer'],quests:{},unlocked:['emerald','frozen']}});
  const st=save.load();
  assert.equal(st.combat.level,3);
  assert.ok(st.world.story&&Array.isArray(st.world.story.bosses));
  assert.ok(st.zephyraProg&&st.zephyraProg.level>=1);
  addDragon(st,{id:'legend-inferno',name:'Inferno',species:legendaryById('inferno').species,
    rarity:'Legendary',level:2,xp:30,legendaryId:'inferno',eggId:'inferno-egg'});
  setActive(st,'legend-inferno');
  st.world.story.bosses.push('boss-volcanic');
  assert.ok(save.persist(st));
  const st2=save.load();
  assert.equal(st2.activeId,'legend-inferno');
  assert.equal(st2.dragons.find(d=>d.id==='legend-inferno').level,2);
  assert.ok(st2.world.story.bosses.includes('boss-volcanic'));
  assert.ok(sanitizeWorldState(st2.world).story.bosses.includes('boss-volcanic'));
});
