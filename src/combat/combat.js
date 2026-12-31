import * as THREE from 'three';
import {ENEMY_TYPES,ATTACKS,ABILITIES,xpForLevel,applyRewards,inArc,
  createCooldowns,createEnemyAI,bossPhase,bossAttackForPhase,damageAfterShield} from './core.js';
import {createEnemyModel} from './models.js';
import {createCombatFx} from './fx.js';
import {createCombatAudio} from './audio.js';
import {heightAt} from '../world/terrain.js';
import {nearCollidersInto,resolveColliders} from '../world/collision.js';
const nearScratch=[]; // Stage 12: reused broadphase scratch
import {dungeonAt,interiorBounds,hasLineOfSight,findPath,nearestWalkable} from '../dungeon/core.js';
import {DRAGON_COMMANDS,createDragonAssist,elementalProfile,applyElementalStatus,
  statusModifiers,steerAround} from './dragon-core.js';
import {ITEMS,MATERIALS,RARE_EGGS,sanitizeInventory,equipmentStats,equipItem,
  upgradeItem,dungeonReward,claimReward,rewardSummary} from './rewards-core.js';
// Namespace import (not a named one) so a missing/late STORY_BOSSES export
// degrades to "no story bosses" instead of failing to link the module.
import * as adventureCore from '../adventure/core.js';
const STORY_BOSSES=Array.isArray(adventureCore.STORY_BOSSES)?adventureCore.STORY_BOSSES:[];

// V6 — Dragon Combat & Enemy AI. V7.1 — elemental legendary abilities,
// dragon XP, and story bosses on top of the same engine.
// Player: LMB basic / RMB heavy sword attacks, Q dodge (existing roll).
// Dragon commands 1-4 come from eggs.activeDragonDef().abilities (Zephyra
// or the active legendary); without it they fall back to the original
// Zephyra set: 1 fire breath, 2 wing blast, 3 roar, 4 guardian shield
// (ground and flight). Enemies patrol/detect/chase/attack/return with
// leashes and windups; the Ancient Shadow Guardian waits in its arena and
// STORY_BOSSES wait in theirs. Progression (level/XP/coins/crystals/kills/
// boss/story) persists in the shared save state owned by the egg system,
// so V4/V5 data is never clobbered.
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SLOTS=['breath','wing','roar','shield'];
const CLIP={breath:'breath',wing:'wingblast',roar:'roar',shield:'shield'};
const SLOT_AUDIO={breath:'breath',wing:'wingblast',roar:'roar-ability',shield:'shield'};
const SLOT_ICON={breath:'🔥',wing:'🪽',roar:'🦖',shield:'🛡️'};
// Element presentation + default status durations (ability.duration wins).
const EFFECT_COLOR={burn:'#ff8a3d',freeze:'#8fe8ff',chain:'#ffe14d',stun:'#ffd85a',
  root:'#7dd87d',void:'#b45cff',shadowstep:'#8a5cff',dash:'#ffe14d',fear:'#ffcf4d',
  shield:'#7ff6ff',heal:'#8dff9a',weaken:'#c89aff',wind:'#a8e8ff',disrupt:'#a8e8ff',none:'#ffd85a'};
const EFFECT_ICON={burn:'🔥',freeze:'❄️',chain:'⚡',stun:'💫',root:'🌿',void:'🌀',
  shadowstep:'🌑',dash:'🌩️',fear:'💨',shield:'🛡️',heal:'💚',weaken:'🌑',wind:'💨',disrupt:'💨',none:''};
// Fallback charge-up (prep) seconds per slot when an ability def omits prep.
const SLOT_PREP={breath:.45,wing:.3,roar:.55,shield:.48};
const STATUS_TIME={burn:3.5,freeze:3,stun:1.6,root:2.5,fear:2.5,weaken:5,disrupt:1.2,wind:1.2};
const MODEL_KINDS=['wolf','goblin','guardian','shade','boss'];
const SPAWNS=[
  ['wolf',-35,8],['wolf',36,28],['wolf',-18,-42],
  ['goblin',20,-16],['goblin',-16,-28],['goblin',48,8],
  ['guardian',55,-35],['guardian',-48,34],
  ['shade',6,-58],['shade',-58,-8],
  // V7 region creatures (fire shades, frost wolves, desert goblins, sky shades)
  ['wolf',20,-220],['wolf',-35,-255],['guardian',-15,-205],
  ['shade',-215,55],['shade',-255,-25],['guardian',-205,5],
  ['goblin',215,70],['goblin',260,55],['wolf',240,5],
  ['shade',35,-105],['shade',-75,32],
];
export const BOSS_POS=[-58,58];

export function createCombat(scene,{hero,dragon,hud,view,riding,sfx,eggs,world=null}){
  const state=eggs.state,progress=state.combat;
  progress.inventory=sanitizeInventory(progress.inventory);
  let equipStats=equipmentStats(progress.inventory);
  const refreshEquip=()=>{equipStats=equipmentStats(progress.inventory);return equipStats};
  const fx=createCombatFx(scene),audio=createCombatAudio();
  const cds=createCooldowns();
  let now=0,attack=null,shieldUntil=-9,shieldMesh=null,hurtCd=0,dead=false;
  let boss=null,bossMusicOn=false,eventHandler=null,deathHandler=null;
  const assist=createDragonAssist();let assistTarget=null,lastMotion=null;
  const zones=[]; // boss ground telegraphs {mesh,x,z,r,t,dmg,status,color,dungeon}
  const projectiles=[]; // {mesh,vel,life,dmg,friendly,radius,effect,color,ability,scaleMul}
  const pending=[]; // abilities charging up: {slot,ab,def,mul,dragonName,target,t,prep,fxT,color}
  let dash=null; // Lightning Dash in flight: {from,dest,t,dur,color,onDone}
  const projGeo=new THREE.SphereGeometry(.32,10,8);
  const projMats={fire:new THREE.MeshBasicMaterial({color:new THREE.Color('#ff8a3d').multiplyScalar(2)}),
    shadow:new THREE.MeshBasicMaterial({color:new THREE.Color('#b45cff').multiplyScalar(1.8)})};
  const projMatCache=new Map();
  // Stage 12: projectile meshes are pooled (shared geometry + cached
  // materials) and live projectiles are capped; the oldest is recycled.
  const projPool=[],MAX_PROJECTILES=64;
  function getProjMesh(mat){
    if(projectiles.length>=MAX_PROJECTILES){
      const old=projectiles.shift();scene.remove(old.mesh);projPool.push(old.mesh);
    }
    const mesh=projPool.pop()||new THREE.Mesh(projGeo,mat);
    mesh.material=mat;mesh.visible=true;scene.add(mesh);return mesh;
  }
  function releaseProjMesh(mesh){scene.remove(mesh);mesh.visible=false;projPool.push(mesh)}
  function projMat(color){
    let m=projMatCache.get(color);
    if(!m){m=new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(1.9)});
      projMatCache.set(color,m)}
    return m;
  }
  function emit(ev){try{eventHandler?.(ev)}catch(err){console.error('Combat event handler error',err)}}

  // --- story-boss save state (eggs.state.world.story) ---
  // Adventure creates state.world after combat in main.js, so until it
  // exists a local record is kept and merged in once the world appears.
  let localStory={bosses:[],finalBoss:false};
  function storyState(){
    if(state.world&&typeof state.world==='object'){
      if(!state.world.story||typeof state.world.story!=='object')state.world.story=localStory;
      else if(localStory!==state.world.story){
        const s=state.world.story;
        if(!Array.isArray(s.bosses))s.bosses=[];
        for(const id of localStory.bosses)if(!s.bosses.includes(id))s.bosses.push(id);
        if(localStory.finalBoss&&!s.finalBoss)s.finalBoss=localStory.finalBoss;
        localStory=s;
      }
      if(!Array.isArray(state.world.story.bosses))state.world.story.bosses=[];
      return state.world.story;
    }
    return localStory;
  }
  const storyDefeated=def=>{
    const s=storyState();
    return s.bosses.includes(def.id)||s.finalBoss===def.id||(!!def.final&&!!s.finalBoss);
  };

  // --- active dragon + elemental abilities ---
  function activeDef(){
    try{return eggs.activeDragonDef?.()||null}catch{return null}
  }
  // Normalized ability for a slot: the active dragon's own ability when it
  // has one, else the original Zephyra ability (effect 'none' + _fallback
  // keeps her exact pre-V7.1 behaviour: no DoT, no splash, fear-only roar).
  function abilityFor(slot,def=activeDef()){
    const own=Array.isArray(def?.abilities)?def.abilities.find(a=>a&&a.slot===slot):null;
    if(own)return{...own,slot,effect:own.effect||'none',
      cooldown:own.cooldown??ABILITIES[slot].cooldown,
      prep:Number.isFinite(own.prep)?Math.min(.7,Math.max(.25,own.prep)):SLOT_PREP[slot],
      color:own.color||EFFECT_COLOR[own.effect]||EFFECT_COLOR.none};
    const base=ABILITIES[slot];
    const effect=slot==='roar'?'fear':slot==='shield'?'shield':'wind';
    return{...base,slot,effect,icon:SLOT_ICON[slot],_fallback:true,prep:SLOT_PREP[slot],
      elementEffect:'wind',color:EFFECT_COLOR[effect]};
  }
  const dragonLevel=def=>Math.max(1,Math.floor(def?.level)||1);
  const damageScale=def=>1+(dragonLevel(def)-1)*.08; // +(level-1)*8%
  function dragonXp(amount){
    if(!(amount>0))return;
    let gained=0;
    try{const r=eggs.gainDragonXp?.(amount*equipStats.dragonXpMul);
      gained=typeof r==='number'?r:(r?.levelsGained||0)}catch{gained=0}
    if(gained>0){
      const def=activeDef();
      hud.toast(`🐉 ${def?.name||'Zephyra'} reached level ${dragonLevel(def)}!`,4200,'discovery');
      fx.ring(dragon.pos,'#ffcf4d',3.4);
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,2.6,0)),'#ffcf4d',44);
      audio.play('victory',{gain:.55});
      syncAbilityBar(true);
    }
  }

  // --- progression / HUD sync ---
  const maxHp=()=>100+(progress.level-1)*10+equipStats.maxHp;
  function syncHud(){
    hud.state.level=progress.level;hud.state.xp=progress.xp;
    hud.state.xpMax=xpForLevel(progress.level);hud.state.coins=progress.coins;hud.state.crystals=progress.crystals;
    hud.state.maxHp=maxHp();hud.state.hp=Math.min(hud.state.hp,maxHp());
    hud.update();
  }
  function grant(reward,label){
    const before=progress.level;
    reward={...reward,
      xp:reward.xp?Math.round(reward.xp*equipStats.xpMul):reward.xp,
      coins:reward.coins?Math.round(reward.coins*equipStats.coinMul):reward.coins};
    const res=applyRewards(progress,reward);
    if(label)hud.toast(label,3600,'discovery');
    if(progress.level>before){
      hud.state.hp=maxHp();
      hud.toast(`⭐ Level ${progress.level}! Health restored`,4200,'discovery');
      fx.ring(hero.root.position,'#ffcf4d',3.2);
      fx.burst(hero.root.position.clone().add(new THREE.Vector3(0,1.4,0)),'#ffcf4d',42);
      audio.play('victory',{gain:.6});
    }
    eggs.persist();syncHud();
    return res;
  }
  hud.state.onXp=amt=>grant({xp:amt});
  syncHud();

  // --- DOM: ability bar, enemy/boss bars, hurt vignette, damage numbers ---
  const bar=document.createElement('div');bar.id='combatbar';document.body.append(bar);
  const abilEls={};
  SLOTS.forEach((slot,i)=>{
    const el=document.createElement('div');el.className='ability ready';
    bar.append(el);abilEls[slot]=el;
  });
  let currentAbilities=SLOTS.map(s=>abilityFor(s)),abilitySig='',abilitySyncT=0;
  function syncAbilityBar(force=false){
    const def=activeDef();
    const list=SLOTS.map(s=>abilityFor(s,def));
    const sig=(def?.id||'zephyra')+'|'+dragonLevel(def)+'|'+
      list.map(a=>[a.name,a.icon,a.cooldown].join(':')).join('|');
    currentAbilities=list;
    if(!force&&sig===abilitySig)return;
    abilitySig=sig;
    list.forEach((ab,i)=>{
      const el=abilEls[ab.slot],name=ab.name||ABILITIES[ab.slot].name;
      el.innerHTML=`<span class="key">${esc(ab.icon||SLOT_ICON[ab.slot])}</span>${i+1} ${esc(name)}<div class="cd"></div>`;
      el.title=`${def?.name||'Zephyra'} Lv${dragonLevel(def)} — ${name}`;
      el.style.fontSize=name.length>11?'.62em':'';
      el.style.lineHeight=name.length>11?'1.05':'';
    });
  }
  syncAbilityBar(true);
  const enemyBar=document.createElement('div');enemyBar.className='box';enemyBar.id='enemybar';enemyBar.hidden=true;
  enemyBar.innerHTML='<b id="enemyname"></b><div class="bar"><i id="enemyfill"></i></div>';
  document.body.append(enemyBar);
  const bossBar=document.createElement('div');bossBar.className='box';bossBar.id='bossbar';bossBar.hidden=true;
  bossBar.innerHTML='<b id="bosstitle">☠ THE ANCIENT SHADOW GUARDIAN ☠</b><div class="bar"><i id="bossfill"></i></div><div id="bossphase"></div>';
  document.body.append(bossBar);
  // V9 Stage 6: dragon command bar (Follow/Attack/Stay/Return, keys+UI)
  const cmdBar=document.createElement('div');cmdBar.id='commandbar';document.body.append(cmdBar);
  const cmdEls={};
  for(const cmd of Object.values(DRAGON_COMMANDS)){
    const b=document.createElement('button');b.className='command';b.dataset.cmd=cmd.id;
    b.innerHTML=`<span>${cmd.icon}</span>${cmd.label}<small>${esc(cmd.key)}</small>`;
    b.title=cmd.hint;b.onclick=()=>{setDragonCommand(cmd.id);b.blur()};
    cmdBar.append(b);cmdEls[cmd.id]=b;
  }
  const cmdLabel=document.createElement('div');cmdLabel.id='commandlabel';cmdBar.append(cmdLabel);
  // V9 Stage 8: boss intro cinematic (letterbox title card, skippable)
  const bossIntro=document.createElement('div');bossIntro.id='bossintro';bossIntro.hidden=true;
  document.body.append(bossIntro);
  let bossIntroT=0;
  function showBossIntro(design){
    if(!design)return;
    bossIntro.innerHTML=`<div class="cinebar top"></div><div class="bossintrobody">
      <div class="bossintrotitle">☠ ${esc(design.title)} ☠</div>
      ${design.intro.map(l=>`<p>${esc(l)}</p>`).join('')}
      <small>Click / Enter / Esc to skip</small></div><div class="cinebar bottom"></div>`;
    bossIntro.hidden=false;bossIntroT=3.4;
    view.shake(.8);audio.play('roar-ability',{rate:.6,gain:1});
  }
  bossIntro.addEventListener('pointerdown',()=>{bossIntro.hidden=true;bossIntroT=0});
  // Target ring under the dragon's current mark / nearest threat
  const targetRing=new THREE.Mesh(new THREE.TorusGeometry(1.5,.09,8,36).rotateX(Math.PI/2),
    new THREE.MeshBasicMaterial({color:new THREE.Color('#ffcf4d').multiplyScalar(1.5),
      transparent:true,opacity:.9,depthWrite:false}));
  targetRing.visible=false;scene.add(targetRing);
  const vignette=document.createElement('div');vignette.id='hurtvignette';document.body.append(vignette);
  const dmgPool=[];
  for(let i=0;i<14;i++){const el=document.createElement('div');el.className='dmgnum';el.hidden=true;
    document.body.append(el);dmgPool.push({el,t:0,pos:new THREE.Vector3()})}
  let dmgHead=0;
  const tmpV=new THREE.Vector3();
  function dmgNumber(pos,text,color='#ffd85a',big=false){
    const d=dmgPool[dmgHead];dmgHead=(dmgHead+1)%dmgPool.length;
    d.pos.copy(pos);d.t=1;d.el.textContent=text;d.el.style.color=color;
    d.el.style.fontSize=big?'1.7em':'1.15em';d.el.hidden=false;
  }
  const enemyTop=e=>e.pos.clone().add(new THREE.Vector3(0,(e.displayHeight||e.model.height||2)+.5,0));

  // --- boss arena: ring of standing stones + rune circle ---
  {
    const[bx,bz]=BOSS_POS,by=heightAt(bx,bz);
    const stoneMat=new THREE.MeshLambertMaterial({color:'#4a3a63',flatShading:true});
    const runeMat=new THREE.MeshBasicMaterial({color:new THREE.Color('#b45cff').multiplyScalar(1.4)});
    for(let i=0;i<10;i++){
      const a=i/10*Math.PI*2,x=bx+Math.cos(a)*17,z=bz+Math.sin(a)*17;
      const s=new THREE.Mesh(new THREE.CylinderGeometry(.7,1.1,5.5+(i%3),6),stoneMat);
      s.position.set(x,heightAt(x,z)+2.4,z);s.rotation.z=Math.sin(i*7)*.08;s.castShadow=true;scene.add(s);
      const rune=new THREE.Mesh(new THREE.OctahedronGeometry(.32),runeMat);
      rune.position.set(x,heightAt(x,z)+5.6+(i%3),z);scene.add(rune);
    }
    const ring=new THREE.Mesh(new THREE.TorusGeometry(15,.14,8,64).rotateX(Math.PI/2),runeMat);
    ring.position.set(bx,by+.25,bz);scene.add(ring);
  }

  // --- enemies ---
  const enemies=[];let enemySeq=0;
  function spawnEnemy(kind,x,z,opts={}){
    if(typeof opts==='boolean')opts={isBoss:opts};
    const modelKind=MODEL_KINDS.includes(kind)?kind:'boss';
    const type=opts.type||ENEMY_TYPES[kind]||ENEMY_TYPES.boss;
    const model=createEnemyModel(modelKind);
    const scale=opts.scale||1;
    if(scale!==1)model.root.scale.setScalar(scale);
    const home=new THREE.Vector3(x,opts.y??heightAt(x,z),z);
    model.root.position.copy(home);scene.add(model.root);
    const e={id:'e'+(++enemySeq),kind,type,model,ai:opts.ai||createEnemyAI(type,home),home,
      dungeon:opts.dungeon||null,displayName:opts.displayName||type.name,
      path:null,pathT:0,pathGoal:null,
      pos:model.root.position,yaw:Math.random()*6.28,patrolYaw:Math.random()*6.28,
      speed:0,attackAnimT:1,defeatT:0,respawnT:0,flashT:0,
      isBoss:!!opts.isBoss,isStoryBoss:!!opts.storyDef,bossId:opts.storyDef?.id||null,
      storyDef:opts.storyDef||null,color:opts.color||'#b45cff',scale,
      displayHeight:(model.height||2)*scale,fixedY:Number.isFinite(opts.y)?opts.y:null,
      status:{},statusIconT:0,burnAcc:0,burnTickT:0,
      phase:1,abilityCd:4,entered:false,engaged:false,chargeT:0,chargeDir:null};
    if(opts.color){ // tint the (per-instance) materials toward the boss colour
      const tint=new THREE.Color(opts.color),seen=new Set();
      model.root.traverse(o=>{
        if(o.isMesh&&o.material?.color&&!seen.has(o.material)){
          seen.add(o.material);o.material.color.lerp(tint,.42);
        }
      });
      const aura=new THREE.Mesh(new THREE.TorusGeometry((type.radius||1)*1.35/Math.max(scale,.01),.07,8,40).rotateX(Math.PI/2),
        new THREE.MeshBasicMaterial({color:new THREE.Color(opts.color).multiplyScalar(1.5),
          transparent:true,opacity:.75,depthWrite:false,blending:THREE.AdditiveBlending}));
      aura.position.y=.18;model.root.add(aura);e.aura=aura;
    }
    enemies.push(e);return e;
  }
  for(const[k,x,z]of SPAWNS)spawnEnemy(k,x,z);
  boss=spawnEnemy('boss',BOSS_POS[0],BOSS_POS[1],{isBoss:true});
  if(progress.bossDefeated){boss.ai.takeDamage(99999);boss.model.root.visible=false}
  // Story bosses: scaled-up models of their kind with merged custom stats.
  // Already-defeated ones spawn hidden/defeated (like the guardian) so a
  // later save-state merge can never resurrect them mid-session.
  for(const def of STORY_BOSSES){
    if(!def||!def.id||!Number.isFinite(def.x)||!Number.isFinite(def.z))continue;
    const base=ENEMY_TYPES[def.kind]||ENEMY_TYPES.boss;
    const scale=def.scale||1.8;
    const type={...base,id:def.id,name:def.name||base.name,
      hp:def.hp??base.hp,damage:def.damage??base.damage,
      speed:def.speed??base.speed,xp:def.xp??base.xp,
      coins:def.coins??base.coins,crystals:def.crystals??base.crystals,
      detect:Math.max(base.detect,36),leash:Math.max(base.leash,80),
      windup:Math.max(base.windup,.7),attackCooldown:Math.max(base.attackCooldown,1.8),
      range:base.range*Math.min(scale,2),radius:base.radius*scale,
      height:base.height*scale,respawn:0};
    const e=spawnEnemy(def.kind,def.x,def.z,{isBoss:true,storyDef:def,type,
      y:Number.isFinite(def.y)?def.y:undefined,scale,color:def.color||'#b45cff'});
    if(storyDefeated(def)){e.ai.takeDamage(99999);e.model.root.visible=false}
  }

  const playerPos=()=>hero.root.position;
  const dist2D=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  const anyBossEngaged=()=>enemies.some(e=>e.isBoss&&e.engaged&&e.ai.state!=='defeated');

  function hurtPlayer(amount,fromPos,opts={}){
    if(dead||(hurtCd>0&&!opts.bypassCooldown))return;
    if((lastMotion?.rolling||lastMotion?.dodging)&&!opts.bypassCooldown){
      dmgNumber(playerPos().clone().add(new THREE.Vector3(0,2.6,0)),'💨 dodged','#7ff6ff');
      return;
    }
    const shielded=now<shieldUntil;
    const dmg=damageAfterShield(amount*equipStats.damageTakenMul,shielded);
    hurtCd=.55;
    hud.state.hp=Math.max(0,hud.state.hp-dmg);hud.update();
    vignette.style.opacity=shielded?.25:.85;
    view.shake(shielded?.25:.65);
    audio.play('player-hurt',{gain:.7});
    dmgNumber(playerPos().clone().add(new THREE.Vector3(0,2.6,0)),
      shielded?`🛡 -${Math.round(dmg)}`:`-${Math.round(dmg)}`,'#ff7a9a',true);
    if(shielded)fx.ring(playerPos(),'#7ff6ff',2.4);
    if(hud.state.hp<=0&&!dead){
      dead=true;
      hud.toast('💫 You fainted… Zephyra carries you back to the meadow',5200,'warning');
      audio.play('victory',{rate:.6,gain:.5});
      setTimeout(()=>{
        hud.state.hp=maxHp();hud.update();dead=false;
        // V9: a dungeon run respawns at its entrance (handler returns
        // true when it placed the hero itself).
        if(!deathHandler?.())hero.root.position.set(-8,heightAt(-8,25),25);
        for(const e of enemies)if(e.ai.state==='chase'||e.ai.state==='windup')e.ai.forceState('return');
        for(const e of enemies)if(e.engaged)endBoss(false,e);
      },1600);
    }
  }

  function defeatEnemy(e){
    e.defeatT=e.dungeon?.boss?3.4:1.4;progress.kills++;
    e.dungeon?.bossBrain?.markDefeated();
    if(e.dungeon?.boss)endBoss(true,e);
    const t=e.type;
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,1.4,0)),e.isBoss?'#ffcf4d':'#c9a8ff',e.isBoss?130:44);
    fx.ring(e.pos,e.isBoss?'#ffcf4d':'#b45cff',e.isBoss?7:2.6);
    audio.play('enemy-defeat',{gain:e.isBoss?1:.7,rate:e.isBoss?.7:1});
    if(e.dungeon){ // V9 dungeon monster: XP/drops/objective via callback
      dragonXp(t.xp/3);
      e.dungeon.onDefeat?.(e);
      emit('defeat:'+e.kind);
      return;
    }
    if(e.isStoryBoss){storyVictory(e);return}
    if(e.isBoss){victory();return}
    const rare=Math.random()<.06;
    grant({xp:t.xp,coins:t.coins,crystals:t.crystals},
      `✨ ${t.name} defeated  +${t.xp} XP · 🪙${t.coins}${t.crystals?` · 💎${t.crystals}`:''}${rare?' · 🌟 Rare dragon scale!':''}`);
    if(rare&&!progress.rareItems.includes('dragon-scale')){
      progress.rareItems.push('dragon-scale');eggs.persist();
    }
    dragonXp(t.xp/3);
    emit('defeat:'+e.kind);
    e.respawnT=t.respawn||45;
  }
  function damageEnemy(e,amount,opts={}){
    if(e.ai.state==='defeated')return false;
    if(opts.source)e.lastSource=opts.source;
    amount*=statusModifiers(e.status).damageTakenMul;
    const res=e.ai.takeDamage(amount,{heavy:!!opts.heavy,
      source:opts.source||e.lastSource});
    if(e.dungeon?.bossBrain){
      const react=e.dungeon.bossBrain.onDamage(res.actual??amount,
        {heavy:!!opts.heavy,source:opts.source||e.lastSource});
      if(react.interrupted)dmgNumber(enemyTop(e),'💨 interrupted!','#a8e8ff',true);
      if(react.staggered&&e.ai.state!=='stagger')e.ai.forceState('stagger');
    }
    const actual=res.actual??amount;
    e.model.flash();e.flashT=.18;
    dmgNumber(enemyTop(e),res.blocked?`🛡 -${Math.round(actual)}`:`-${Math.round(actual)}`,
      opts.color&&opts.dot?opts.color:opts.crit?'#ffcf4d':'#fff2a8',opts.crit);
    if(res.staggered)dmgNumber(enemyTop(e),'💫 staggered','#ffd85a',true);
    if(e.dungeon)e.dungeon.onDamaged?.(e,res,opts);
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,1.2,0)),opts.color||'#ffd85a',opts.n||12);
    if(!opts.dot)audio.play('hit',{gain:.65,rate:.9+Math.random()*.25});
    if(e.isBoss&&!e.dungeon&&!e.engaged&&!res.defeated)startBoss(e);
    if(res.defeated)defeatEnemy(e);
    return true;
  }

  // --- status effects (burn/freeze/stun/root/fear) ---
  const hasStatus=(e,name)=>(e.status[name]?.t||0)>0;
  function applyEffect(e,ab,hitDamage=0){
    const effect=ab?.effect;
    if(!effect||e.ai.state==='defeated')return;
    const applied=applyElementalStatus(e.status,effect,{
      duration:ab.duration||STATUS_TIME[effect],damage:hitDamage,
      boss:!!(e.isBoss||e.dungeon?.boss),color:ab.color});
    if(!applied)return;
    if(applied==='fear')e.ai.forceState('return');
    if(applied==='disrupt'&&e.ai.state==='windup'){
      e.ai.forceState('chase'); // wind gust breaks the telegraphed strike
      dmgNumber(enemyTop(e),'💨 disrupted!','#a8e8ff',true);
    }
    if(applied==='disrupt'&&e.dungeon?.bossBrain?.interrupt())
      dmgNumber(enemyTop(e),'💨 boss pattern disrupted!','#a8e8ff',true);
    dmgNumber(enemyTop(e),applied==='fear'?'💨 frightened':EFFECT_ICON[applied]||EFFECT_ICON[effect],
      ab.color||EFFECT_COLOR[applied]);
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,1.3,0)),ab.color||EFFECT_COLOR[applied],14);
  }
  // Damage + elemental effect in one hit (effect skipped if the hit killed).
  function hitEnemy(e,amount,ab,opts={}){
    damageEnemy(e,amount,{color:ab?.color,n:opts.n??16,crit:opts.crit,
      source:opts.source||'dragon',heavy:opts.heavy});
    if(e.ai.state!=='defeated')applyEffect(e,ab,amount);
  }
  function tickStatus(e,dt){
    let icon=null;
    for(const[name,s]of Object.entries(e.status)){
      if(s.t<=0)continue;
      s.t-=dt;icon=icon||name;
      if(name==='burn'&&s.dps>0){
        e.burnAcc+=s.dps*dt;e.burnTickT-=dt;
        if(e.burnTickT<=0&&e.burnAcc>=1){
          const dmg=e.burnAcc;e.burnAcc=0;e.burnTickT=.5;
          fx.burst(e.pos.clone().add(new THREE.Vector3(0,1.1,0)),s.color||EFFECT_COLOR.burn,5);
          damageEnemy(e,dmg,{color:s.color||EFFECT_COLOR.burn,n:4,dot:true});
          if(e.ai.state==='defeated')return;
        }
      }
      if(s.t<=0)delete e.status[name];
    }
    e.statusIconT-=dt;
    if(icon&&e.statusIconT<=0){ // occasional status icon over the enemy
      e.statusIconT=.95;
      dmgNumber(enemyTop(e),EFFECT_ICON[icon],EFFECT_COLOR[icon]);
    }
  }
  const statusSpeedMul=e=>statusModifiers(e.status).speedMul;
  const attackSuppressed=e=>statusModifiers(e.status).attackSuppressed||
    (hasStatus(e,'freeze')&&e.status.freeze.t>(e.status.freeze.total||3)-.8);

  // --- player attacks ---
  function tryAttack(type){
    if(dead||attack)return;
    const a=ATTACKS[type];
    if(!cds.ready('atk-'+type,now))return;
    cds.trigger('atk-'+type,now,a.cooldown);
    attack={type,t:0,dur:type==='heavy'?.62:.42,hitDone:false};
    audio.play(type==='heavy'?'heavy':'swing',{gain:.7,rate:.95+Math.random()*.15});
  }
  addEventListener('contextmenu',e=>{if(e.target.tagName==='CANVAS')e.preventDefault()});
  addEventListener('pointerdown',e=>{
    if(e.target.tagName!=='CANVAS'||!hud.panel.hidden)return;
    if(document.pointerLockElement==null&&e.button!==0)return; // first click = pointer lock
    if(e.button===0)tryAttack('basic');
    else if(e.button===2)tryAttack('heavy');
  });

  // --- dragon abilities (keys 1-4, elemental per active dragon) ---
  function dragonReady(){
    return dragon.friend||riding.mounted;
  }
  function nearestEnemy(from,maxDist,exclude=null){
    let best=null,bd=maxDist;
    const fromDungeon=dungeonAt(from.x,from.z);
    for(const e of enemies){
      if(e.ai.state==='defeated'||exclude?.has(e))continue;
      // Dungeon monsters only exist for their own interior, and
      // overworld enemies never leak into a dungeon (or vice versa).
      if(e.dungeon){
        if(!e.dungeon.active||fromDungeon?.id!==e.dungeon.defId)continue;
        if(!hasLineOfSight(e.dungeon.layout,from,e.pos,e.dungeon.doorStates))continue;
      }else if(fromDungeon)continue;
      const d=dist2D(from,e.pos);if(d<bd){bd=d;best=e}
    }
    return best;
  }
  const dungeonContext=(defId)=>enemies.find(e=>e.dungeon?.defId===defId)?.dungeon||null;
  const enemyVisibleFrom=(e,from)=>{
    if(!e.dungeon)return !dungeonAt(from.x,from.z);
    return e.dungeon.active&&dungeonAt(from.x,from.z)?.id===e.dungeon.defId&&
      hasLineOfSight(e.dungeon.layout,from,e.pos,e.dungeon.doorStates);
  };
  function healPlayer(amount,color=EFFECT_COLOR.heal){
    if(!(amount>0))return 0;
    amount*=equipStats.healMul;const healed=Math.min(amount,maxHp()-hud.state.hp);
    hud.state.hp=Math.min(maxHp(),hud.state.hp+amount);hud.update();
    fx.ring(playerPos(),color,2.6);
    fx.burst(playerPos().clone().add(new THREE.Vector3(0,1.5,0)),color,30);
    if(healed>0)dmgNumber(playerPos().clone().add(new THREE.Vector3(0,2.7,0)),
      `💚 +${Math.round(healed)}`,color,true);
    return healed;
  }
  // Dragon-specific ability/charge sound ('<id>-<slot>' / '<id>-charge'
  // in combat/audio.js), falling back to the generic slot sound.
  function playDragonSound(def,slot,kind){
    const name=`${def?.id||'zephyra'}-${kind}`;
    if(audio.has?.(name))audio.play(name,{gain:kind==='charge'?.65:.95});
    else audio.play(SLOT_AUDIO[slot],kind==='charge'?{gain:.4,rate:.7}:{gain:.9});
  }
  const dragonHead=()=>{
    const yaw=dragon.model.root.rotation.y;
    return dragon.pos.clone().add(new THREE.Vector3(Math.sin(yaw)*3.2,3.4,Math.cos(yaw)*3.2));
  };
  // Charge-up VFX: elemental streams converge on the head (breath/roar) or
  // chest (wing/shield), with a tightening ring as the release approaches.
  function chargeFx(entry,intensity=0){
    const yaw=dragon.model.root.rotation.y;
    const center=(entry.slot==='breath'||entry.slot==='roar')?dragonHead()
      :dragon.pos.clone().add(new THREE.Vector3(Math.sin(yaw)*1.2,2.3,Math.cos(yaw)*1.2));
    const r=3.4-intensity*1.5;
    for(let k=0;k<4;k++){
      const a=Math.random()*Math.PI*2;
      const from=center.clone().add(new THREE.Vector3(Math.cos(a)*r,(Math.random()-.3)*2.2,Math.sin(a)*r));
      fx.stream(from,center,entry.color,7,{life:.3});
    }
    fx.burst(center,entry.color,6+Math.round(intensity*10),{speed:1.6,life:.35});
    fx.ring(dragon.pos,entry.color,3.2-intensity*1.2,{life:.4});
  }
  // Press: whiff-free targeting + cooldown + clip start immediately, then
  // the ability charges for ab.prep seconds (charge sound + converging
  // VFX) before releaseAbility fires the actual effect. The clip tail is
  // the recovery. Switching dragon / dying mid-charge still releases.
  function useAbility(id){
    const slot=SLOTS.includes(id)?id:null;
    if(!slot||dead)return;
    const def=activeDef(),ab=abilityFor(slot,def),mul=damageScale(def);
    const dragonName=def?.name||'Zephyra';
    if(!dragonReady()){hud.toast(`Befriend ${dragonName} first — press E near her`,3000,'warning');return}
    if(!cds.ready('ab-'+slot,now)){
      hud.toast(`${ab.name} ready in ${Math.ceil(cds.remaining('ab-'+slot,now))}s`,1600,'warning');return;
    }
    // Targeted effects whiff-free: no enemy in range = no cooldown spent.
    const needsTarget=ab.effect==='chain'||ab.effect==='shadowstep';
    const target=needsTarget?nearestEnemy(dragon.pos,36):null;
    if(needsTarget&&!target){hud.toast(`${ab.name}: no enemy in range`,1800,'warning');return}
    cds.trigger('ab-'+slot,now,ab.cooldown*equipStats.abilityCooldownMul); // cooldown starts at press
    dragon.ability(CLIP[slot]);
    playDragonSound(def,slot,'charge');
    const entry={slot,ab,def,mul,dragonName,target,
      t:ab.prep,prep:ab.prep,fxT:0,
      color:ab.color||EFFECT_COLOR[ab.effect]||EFFECT_COLOR.none};
    pending.push(entry);
    chargeFx(entry,0);
    syncAbilityBar();
  }
  // Release: impact VFX/sound + the effect itself, prep seconds after press.
  function releaseAbility(entry){
    const {slot,ab,def,mul,dragonName,color}=entry;
    let target=entry.target;
    playDragonSound(def,slot,slot);
    let dmg=(ab.damage||0)*mul*equipStats.abilityDamageMul;
    if(ab.effect==='freeze'&&dmg<=0)dmg=6*mul; // freeze always bites a little
    const radius=ab.radius||(slot==='roar'?10:6);
    const head=dragonHead();
    const aoe=(center,r,amount,opts={},ability=ab)=>{
      for(const e of[...enemies]){
        if(e.ai.state==='defeated'||dist2D(center,e.pos)>=r)continue;
        if(!enemyVisibleFrom(e,center))continue; // no AoE through walls
        if(opts.knockback&&!e.isBoss&&!e.dungeon?.boss){
          const push=e.pos.clone().sub(center).setY(0);
          if(push.lengthSq()>0){
            e.pos.add(push.normalize().multiplyScalar(opts.knockback));
            if(e.dungeon&&world?.colliders)resolveColliders(e.pos,
              Math.min(.95,e.type.radius*.75),
              nearCollidersInto(world.colliders,e.pos.x,e.pos.z,3,nearScratch),e.pos.y,null,{skipOwn:true});
          }
        }
        if(amount>0)hitEnemy(e,amount,ability,{n:18});
        else applyEffect(e,ability,0);
        if(opts.fearNonBoss&&!e.isBoss&&e.ai.state!=='defeated')
          applyEffect(e,{...ability,effect:'fear',duration:ability.duration||2.5},0);
      }
    };
    // A targeted ability whose mark died during the charge re-acquires.
    if((ab.effect==='chain'||ab.effect==='shadowstep')&&
       (!target||target.ai.state==='defeated'))
      target=nearestEnemy(dragon.pos,36);

    if(ab.effect==='heal'){
      healPlayer(ab.heal??ab.damage??30,color);
      hud.toast(`${ab.icon||'💚'} ${ab.name} — health restored`,2600,'discovery');
    }else if(ab.effect==='shield'||slot==='shield'&&ab._fallback){
      shieldUntil=now+(ab.duration||6);
      if(!shieldMesh){
        shieldMesh=new THREE.Mesh(new THREE.SphereGeometry(2.6,20,14),
          new THREE.MeshBasicMaterial({color:'#7ff6ff',transparent:true,opacity:.16,
            side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending}));
        scene.add(shieldMesh);
      }
      shieldMesh.material.color.set(color);
      shieldMesh.visible=true;
      if(ab.heal)healPlayer(ab.heal,color);
      // Elemental aegis: the shield also bursts with its element
      // (burn/freeze/stun/weaken/wind-disrupt) around the dragon.
      if(dmg>0||ab.elementEffect){
        fx.ring(dragon.pos,color,radius);
        fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.8,0)),color,52);
        aoe(dragon.pos,radius,dmg,{knockback:ab.elementEffect==='wind'?4:0},
          {...ab,effect:ab.elementEffect||ab.effect});
      }
      hud.toast(`${ab.icon||'🛡️'} ${ab.name} — damage reduced`,2800,'discovery');
    }else if(ab.effect==='chain'&&target){
      // Instant lightning: nearest enemy, then chain to up to 3 more,
      // each within 9 of the previous, with falling damage.
      audio.play('hit',{gain:.8,rate:1.9});
      const hit=new Set();let from=head,current=target;
      for(let i=0;current&&i<4;i++){
        hit.add(current);
        fx.stream(from,current.pos.clone().add(new THREE.Vector3(0,1.4,0)),color,30);
        fx.burst(current.pos.clone().add(new THREE.Vector3(0,1.4,0)),color,22);
        from=current.pos.clone().add(new THREE.Vector3(0,1.4,0));
        hitEnemy(current,dmg*[1,.75,.55,.4][i],ab,{n:10});
        current=nearestEnemy(from,9,hit);
      }
    }else if(ab.effect==='dash'){
      // Lightning Dash: surge forward (toward the nearest enemy, else the
      // dragon's heading; hero rides along when mounted) leaving a
      // lightning trail, then an AoE stun where the dash ends. Movement
      // itself is animated in update() via the `dash` state.
      const near=nearestEnemy(dragon.pos,36);
      const yaw=dragon.model.root.rotation.y;
      let dir,dist=12;
      if(near){
        dir=near.pos.clone().sub(dragon.pos).setY(0);
        const d=dir.length();dir.normalize();
        dist=Math.min(15,Math.max(8,d+2.5)); // land just past the mark
      }else dir=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
      const from=dragon.pos.clone();
      const dest=from.clone().addScaledVector(dir,dist);
      const dgDash=dungeonAt(from.x,from.z);
      if(dgDash){ // dash stays inside the interior, on walkable floor
        const ctx=dungeonContext(dgDash.id);
        if(ctx){const cell=nearestWalkable(ctx.layout,dest,ctx.doorStates);
          if(cell){dest.x=cell.x;dest.z=cell.z}}
        dest.y=interiorBounds(dgDash).floorY;
      }else{
        // Keep flight altitude; on the ground follow the terrain.
        dest.y=from.y>heightAt(from.x,from.z)+2.5?from.y:heightAt(dest.x,dest.z);
      }
      dragon.model.root.rotation.y=Math.atan2(dir.x,dir.z);
      fx.ring(from,color,3);
      fx.burst(from.clone().add(new THREE.Vector3(0,1.8,0)),color,40);
      dash={from,dest,t:0,dur:Math.max(.22,dist/46),color,
        onDone:()=>{
          fx.ring(dest,color,radius);
          fx.burst(dest.clone().add(new THREE.Vector3(0,1.6,0)),color,64);
          view.shake(.3);
          aoe(dest,radius,dmg,{knockback:3},{...ab,effect:'stun'});
          hud.toast(`${ab.icon||'🌩️'} ${ab.name}!`,2200,'discovery');
        }};
    }else if(ab.effect==='shadowstep'&&target){
      // Teleport behind the nearest enemy and burst. Mounted: hero and
      // dragon move together; unmounted: just the dragon.
      const fwd=new THREE.Vector3(Math.sin(target.yaw),0,Math.cos(target.yaw));
      const dest=target.pos.clone().addScaledVector(fwd,-3.4);
      if(target.dungeon){const cell=nearestWalkable(target.dungeon.layout,dest,
        target.dungeon.doorStates);if(cell){dest.x=cell.x;dest.z=cell.z}}
      dest.y=target.fixedY??heightAt(dest.x,dest.z);
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.8,0)),color,40);
      fx.ring(dragon.pos,color,3);
      dragon.pos.copy(dest);
      dragon.model.root.rotation.y=Math.atan2(target.pos.x-dest.x,target.pos.z-dest.z);
      if(riding.mounted){
        hero.root.position.copy(dest);
        hero.root.rotation.y=dragon.model.root.rotation.y;
      }
      fx.burst(dest.clone().add(new THREE.Vector3(0,1.8,0)),color,52);
      fx.ring(dest,color,radius);
      aoe(dest,radius,dmg,{},{...ab,effect:'weaken',duration:5});
      hud.toast(`${ab.icon||'🌑'} ${ab.name}!`,2200,'discovery');
    }else if(ab.effect==='void'){
      // Void burst centred on the nearest enemy (or the dragon): AoE
      // damage, a slight pull, and non-bosses are frightened off.
      const near=nearestEnemy(dragon.pos,30);
      const center=near?near.pos.clone():dragon.pos.clone();
      fx.ring(center,color,radius);
      fx.burst(center.clone().add(new THREE.Vector3(0,1.6,0)),color,70);
      view.shake(.35);
      for(const e of enemies){
        if(e.ai.state==='defeated'||e.isBoss||e.dungeon?.boss||dist2D(center,e.pos)>=radius)continue;
        if(!enemyVisibleFrom(e,center))continue;
        const pull=center.clone().sub(e.pos).setY(0);
        if(pull.lengthSq()>1){
          e.pos.add(pull.normalize().multiplyScalar(1.6));
          if(e.dungeon&&world?.colliders)resolveColliders(e.pos,
            Math.min(.95,e.type.radius*.75),
            nearCollidersInto(world.colliders,e.pos.x,e.pos.z,3,nearScratch),e.pos.y,null,{skipOwn:true});
        }
      }
      aoe(center,radius,dmg,{fearNonBoss:true});
    }else if(slot==='breath'){
      const aim=nearestEnemy(dragon.pos,riding.mounted?38:30);
      const dir=aim?aim.pos.clone().add(new THREE.Vector3(0,1.2,0)).sub(head).normalize()
        :new THREE.Vector3(Math.sin(dragon.model.root.rotation.y),-.12,Math.cos(dragon.model.root.rotation.y));
      for(let i=0;i<7;i++){
        const mesh=getProjMesh(projMat(color));mesh.position.copy(head);
        const vel=dir.clone().multiplyScalar(24);
        vel.x+=(Math.random()-.5)*3.4;vel.y+=(Math.random()-.5)*2.2;vel.z+=(Math.random()-.5)*3.4;
        projectiles.push({mesh,vel,life:1.5,dmg:dmg/2,friendly:true,
          radius:ab._fallback?2.2:Math.min(3,1.7+radius*.12),
          effect:ab.effect,color,ability:ab,fire:ab.effect==='burn',
          dungeon:aim?.dungeon||dungeonContext(dungeonAt(head.x,head.z)?.id)});
      }
      fx.stream(head,head.clone().addScaledVector(dir,9),color,46);
    }else if(slot==='wing'){
      fx.ring(dragon.pos,color,radius);
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.6,0)),color,60);
      aoe(dragon.pos,radius,dmg,{knockback:4.5});
    }else if(slot==='roar'){
      fx.ring(dragon.pos,color,radius);
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,2,0)),color,44);
      if(dmg>0)aoe(dragon.pos,radius,dmg,{knockback:ab.effect==='wind'?4:0});
      else{ // Zephyra's wind roar: disrupt every windup, frighten non-bosses
        for(const e of enemies){
          if(e.ai.state==='defeated')continue;
          if(dist2D(dragon.pos,e.pos)>=radius||!enemyVisibleFrom(e,dragon.pos))continue;
          applyEffect(e,{...ab,effect:'wind',duration:1.2},0);
          if(!e.isBoss&&!e.dungeon?.boss)
            applyEffect(e,{...ab,effect:'fear',duration:ab.duration||2.5},0);
        }
        fx.ring(dragon.pos,color,radius);
      }
      if(ab.heal)healPlayer(ab.heal,color); // Verdant's Forest Wrath mends too
      hud.toast(`${ab.icon||'🦖'} ${dragonName} roars! Nearby foes flee`,2600,'discovery');
    }else if(slot==='shield'){
      // Offensive shield-slot ability (Inferno/Frostbane/Stormwing bursts):
      // treat as a burst around the dragon rather than silently doing nothing.
      fx.ring(dragon.pos,color,radius);
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.8,0)),color,52);
      aoe(dragon.pos,radius,dmg);
      if(ab.heal)healPlayer(ab.heal,color);
    }
    dragonXp(4);
    syncAbilityBar();
  }
  // --- V9 Stage 6 dragon commands (keys + command bar UI) ---
  function setDragonCommand(cmd){
    if(!DRAGON_COMMANDS[cmd])return false;
    if(riding.mounted){hud.toast('🐉 Commands are for when your dragon fights beside you — dismount first.',2600,'warning');return false}
    if(!dragon.friend){hud.toast(`Befriend ${activeDef()?.name||'Zephyra'} first — press E near her`,3000,'warning');return false}
    const target=cmd==='attack'?nearestEnemy(dragon.pos,44):null;
    assist.setCommand(cmd,{dragon:dragon.pos,targetId:target?.id??null});
    if(cmd==='follow'||cmd==='attack'||cmd==='return')dragon.command('follow-on');
    if(cmd==='stay')dragon.command('follow-off');
    const c=DRAGON_COMMANDS[cmd];
    hud.toast(`${c.icon} ${activeDef()?.name||'Zephyra'}: ${c.label} — ${c.hint}`,2400,'discovery');
    syncCommandBar();
    return true;
  }
  function syncCommandBar(){
    for(const [id,el] of Object.entries(cmdEls))
      el.classList.toggle('active',assist.command===id);
    cmdBar.classList.toggle('dim',riding.mounted||!dragon.friend);
    const label=riding.mounted?'Mounted — 1-4 abilities · Q dodge'
      :assistTarget?`🎯 ${assistTarget.displayName||assistTarget.type.name}`
      :DRAGON_COMMANDS[assist.command].label;
    if(cmdLabel.textContent!==label)cmdLabel.textContent=label;
  }
  addEventListener('keydown',e=>{
    if(e.repeat||e.target.tagName==='INPUT')return;
    if(!bossIntro.hidden&&(e.code==='Enter'||e.code==='Escape')){
      bossIntro.hidden=true;bossIntroT=0;return;
    }
    const map={Digit1:'breath',Digit2:'wing',Digit3:'roar',Digit4:'shield'};
    if(map[e.code])useAbility(map[e.code]);
    const babyActive=eggs.activeId&&eggs.activeId!=='zephyra'&&!dragon.legendary;
    const cmdMap={KeyF:'follow',Digit5:'follow',KeyX:'attack',Digit6:'attack',
      KeyZ:'stay',Digit7:'stay',KeyV:'return',Digit8:'return'};
    if(cmdMap[e.code]&&!(e.code==='KeyF'&&babyActive))setDragonCommand(cmdMap[e.code]);
  });


  // --- V9 Stage 6: unmounted dragon assist execution ---
  function executeAssistAction(action){
    const target=enemies.find(e=>e.id===action.targetId)||assistTarget;
    if(!target||target.ai.state==='defeated')return;
    if(!enemyVisibleFrom(target,dragon.pos))return; // never through walls
    const def=activeDef(),profile=elementalProfile(def?.element||action.element);
    const dmg=action.damage*damageScale(def)*equipStats.dragonDamageMul;
    const ab={effect:profile.effect,duration:STATUS_TIME[profile.status]||3,
      color:profile.color,name:action.kind};
    dragon.model.root.rotation.y=Math.atan2(target.pos.x-dragon.pos.x,target.pos.z-dragon.pos.z);
    if(action.kind==='bite'){
      dragon.ability('breath');
      fx.burst(target.pos.clone().add(new THREE.Vector3(0,1.3,0)),profile.color,22);
      audio.play('hit',{gain:.7,rate:.8});
      hitEnemy(target,dmg,ab,{n:16,source:'dragon'});
    }else if(action.kind==='breath'){
      dragon.ability('breath');
      const head=dragonHead();
      fx.stream(head,target.pos.clone().add(new THREE.Vector3(0,1.2,0)),profile.color,42);
      audio.play('breath',{gain:.65});
      for(const e of [...enemies]){
        if(e.ai.state==='defeated'||dist2D(target.pos,e.pos)>action.radius)continue;
        if(!enemyVisibleFrom(e,target.pos))continue;
        hitEnemy(e,e===target?dmg:dmg*.55,ab,{n:16,source:'dragon'});
        if(profile.element==='Wind'&&!e.isBoss&&!e.dungeon?.boss){
          const push=e.pos.clone().sub(dragon.pos).setY(0);
          if(push.lengthSq()>0)e.pos.add(push.normalize().multiplyScalar(3.5));
        }
      }
      if(profile.element==='Nature')healPlayer(10,profile.color);
    }else if(action.kind==='wing'){
      dragon.ability('wingblast');
      fx.ring(dragon.pos,profile.color,action.radius);
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.6,0)),profile.color,54);
      audio.play('wingblast',{gain:.7});
      for(const e of [...enemies]){
        if(e.ai.state==='defeated'||dist2D(dragon.pos,e.pos)>action.radius)continue;
        if(!enemyVisibleFrom(e,dragon.pos))continue;
        if(!e.isBoss&&!e.dungeon?.boss){
          const push=e.pos.clone().sub(dragon.pos).setY(0);
          if(push.lengthSq()>0){e.pos.add(push.normalize().multiplyScalar(4.5));
            if(e.dungeon&&world?.colliders)resolveColliders(e.pos,
              Math.min(.95,e.type.radius*.75),
              nearCollidersInto(world.colliders,e.pos.x,e.pos.z,3,nearScratch),e.pos.y,null,{skipOwn:true});}
        }
        hitEnemy(e,dmg,ab,{n:16,source:'dragon'});
      }
    }
    dragonXp(3);
  }
  let assistPath=null,assistPathT=0,assistPathGoal=null;
  const ctxEnemies=[],ctxPool=[]; // Stage 12 pooled assist context
  function updateAssist(dt){
    const babyActive=eggs.activeId&&eggs.activeId!=='zephyra'&&!dragon.legendary;
    if(riding.mounted||dead||!dragon.friend||babyActive){
      dragon.setAssist(null);assistTarget=null;targetRing.visible=false;
      syncCommandBar();return;
    }
    const p=playerPos();
    // Stage 12: only enemies that could matter (leash 46 / detect 44)
    // get LOS checks; context objects are pooled, not re-allocated.
    ctxEnemies.length=0;
    for(const e of enemies){
      if(e.ai.state==='defeated')continue;
      const distToPlayer=dist2D(e.pos,p),distToDragon=dist2D(e.pos,dragon.pos);
      if(distToPlayer>50&&distToDragon>50)continue;
      const o=ctxPool[ctxEnemies.length]||(ctxPool[ctxEnemies.length]={});
      o.id=e.id;o.x=e.pos.x;o.z=e.pos.z;o.alive=true;
      o.boss=!!(e.isBoss||e.dungeon?.boss);
      o.visible=enemyVisibleFrom(e,dragon.pos)||enemyVisibleFrom(e,p);
      o.threatening=e.ai.state==='windup'||e.ai.state==='attack';
      o.targetKind=e.ai.targetKind||null;
      o.distToPlayer=distToPlayer;o.distToDragon=distToDragon;o.ref=e;
      ctxEnemies.push(o);
    }
    const res=assist.update(dt,{dragon:dragon.pos,player:p,playerAlive:!dead,
      enemies:ctxEnemies,element:activeDef()?.element||'Wind'});
    assistTarget=res.targetId?enemies.find(e=>e.id===res.targetId)||null:null;
    if(res.action)executeAssistAction(res.action);
    if(res.move){
      let goal={x:res.move.x,z:res.move.z};
      const dg=dungeonAt(dragon.pos.x,dragon.pos.z);
      if(dg){
        const ctx=dungeonContext(dg.id);
        if(ctx&&!hasLineOfSight(ctx.layout,dragon.pos,goal,ctx.doorStates)){
          assistPathT-=dt;
          const moved=!assistPathGoal||Math.hypot(assistPathGoal.x-goal.x,assistPathGoal.z-goal.z)>3.5;
          if(assistPathT<=0||moved||!assistPath?.length){
            assistPath=findPath(ctx.layout,dragon.pos,goal,ctx.doorStates);
            assistPathT=.5;assistPathGoal={...goal};
          }
          while(assistPath?.length&&Math.hypot(assistPath[0].x-dragon.pos.x,assistPath[0].z-dragon.pos.z)<1.4)
            assistPath.shift();
          if(assistPath?.length)goal=assistPath[0];
        }else assistPath=null;
      }else if(world?.colliders){
        goal=steerAround(dragon.pos,goal,
          nearCollidersInto(world.colliders,dragon.pos.x,dragon.pos.z,10,nearScratch),1.2,dragon.pos.y);
      }
      dragon.setAssist({x:goal.x,z:goal.z,speed:res.move.speed,
        faceYaw:res.faceYaw,ttl:.4});
    }else{
      dragon.setAssist(res.faceYaw!==null&&res.faceYaw!==undefined
        ?{x:dragon.pos.x,z:dragon.pos.z,speed:0,faceYaw:res.faceYaw,ttl:.4}:null);
    }
    if(assistTarget){
      targetRing.visible=true;
      targetRing.position.set(assistTarget.pos.x,assistTarget.pos.y+.25,assistTarget.pos.z);
      const sc=Math.max(1,(assistTarget.type.radius||1)*1.15);
      targetRing.scale.setScalar(sc*(1+Math.sin(now*6)*.06));
    }else targetRing.visible=false;
    syncCommandBar();
  }

  // --- V9 Stage 9: inventory / equipment / reward claiming ---
  function claimDungeonReward(def,source,firstClear,claimKey){
    const reward=dungeonReward(def,{source,firstClear});
    const applied=claimReward(progress,claimKey,reward);
    if(!applied)return null; // already claimed: anti-dupe
    refreshEquip();
    if(applied.xp||applied.coins||applied.crystals)
      grant({xp:applied.xp,coins:applied.coins,crystals:applied.crystals});
    if(applied.dragonXp)dragonXp(applied.dragonXp);
    hud.toast(`🎁 ${def.name} ${firstClear?'first clear':'replay'} reward: ${rewardSummary(applied)}`,
      6200,'discovery');
    eggs.persist();syncHud();
    return applied;
  }
  function renderInventory(panel,refresh){
    progress.inventory=sanitizeInventory(progress.inventory);refreshEquip();
    const inv=progress.inventory,st=equipStats;
    const slotName={weapon:'⚔️ Weapon',armor:'🛡️ Armour',accessory:'✨ Accessory',dragon:'🐉 Dragon'};
    const owned=Object.keys(inv.items);
    panel.innerHTML=`<h3>🎒 Inventory</h3>
      <p>🪙 ${progress.coins} gold · 💎 ${progress.crystals} crystals · ⭐ Lv${progress.level}</p>
      <p class="lore">Sword ×${st.swordDamageMul.toFixed(2)} · Abilities ×${st.abilityDamageMul.toFixed(2)} (recharge ×${st.abilityCooldownMul.toFixed(2)}) · +${st.maxHp} HP · damage taken ×${st.damageTakenMul.toFixed(2)} · Dragon ×${st.dragonDamageMul.toFixed(2)} dmg / ×${st.dragonHpMul.toFixed(2)} HP</p>
      ${owned.length?owned.map(id=>{const it=ITEMS[id],eq=inv.equipment[it.slot]===id;
        return `<div class="questbox"><b>${it.icon} ${esc(it.name)}</b> <span class="rarity">${it.rarity}</span>${inv.upgrades[id]?` +${inv.upgrades[id]}`:''}<br>
        <small>${slotName[it.slot]} — ${esc(it.blurb)}</small><br>
        <button data-equip="${id}">${eq?'Unequip':'Equip'}</button>
        <button data-upgrade="${id}" ${(inv.upgrades[id]||0)>=3?'disabled':''}>🔨 Upgrade (2 materials + 2💎)</button></div>`}).join('')
        :'<p>Your bag is empty. Clear a dungeon (🚪 on the map) for equipment.</p>'}
      ${Object.keys(inv.materials).length?`<h4>Legendary materials</h4><p>${Object.entries(inv.materials)
        .map(([id,n])=>`${MATERIALS[id].icon} ${MATERIALS[id].name} ×${n}`).join(' · ')}</p>`:''}
      ${Object.keys(inv.eggs).length?`<h4>Rare eggs</h4>${Object.entries(inv.eggs)
        .map(([id,n])=>`<div class="questbox"><b>${RARE_EGGS[id].icon} ${RARE_EGGS[id].name} ×${n}</b><br>
        <small>Hatches a ${RARE_EGGS[id].rarity} ${RARE_EGGS[id].element} baby dragon into your collection.</small><br>
        <button data-hatch="${id}">✨ Hatch</button></div>`).join('')}`:''}
      ${progress.rareItems.length?`<p>🌟 ${progress.rareItems.map(esc).join(' · ')}</p>`:''}`;
    panel.querySelectorAll('[data-equip]').forEach(b=>b.onclick=()=>{
      const r=equipItem(progress.inventory,b.dataset.equip);
      if(r.ok){progress.inventory=r.inventory;refreshEquip();eggs.persist();syncHud();
        hud.toast(`${ITEMS[b.dataset.equip].icon} ${ITEMS[b.dataset.equip].name} ${r.equipped?'equipped':'unequipped'}`,2400)}
      refresh();
    });
    panel.querySelectorAll('[data-upgrade]').forEach(b=>b.onclick=()=>{
      const r=upgradeItem(progress,b.dataset.upgrade);
      if(r.ok){refreshEquip();eggs.persist();syncHud();
        hud.toast(`🔨 ${ITEMS[b.dataset.upgrade].name} upgraded to +${r.level}!`,3200,'discovery')}
      else hud.toast(r.reason==='need-materials'?'Need 2 legendary materials (dungeon bosses drop them)'
        :r.reason==='need-crystals'?'Need 2 crystals':'Cannot upgrade that',3000,'warning');
      refresh();
    });
    panel.querySelectorAll('[data-hatch]').forEach(b=>b.onclick=()=>{
      const id=b.dataset.hatch;
      if(!(progress.inventory.eggs[id]>0))return;
      const rec=eggs.grantRewardEgg?.(RARE_EGGS[id]);
      if(rec){progress.inventory.eggs[id]--;
        if(progress.inventory.eggs[id]<=0)delete progress.inventory.eggs[id];
        eggs.persist()}
      refresh();
    });
  }
  hud.setInventoryView?.(renderInventory);

  // --- bosses (Ancient Shadow Guardian + story bosses, one engine) ---
  function startBoss(e=boss){
    if(!e||e.engaged||e.ai.state==='defeated')return;
    if(e===boss&&progress.bossDefeated)return;
    if(e.isStoryBoss&&storyDefeated(e.storyDef)){
      e.ai.takeDamage(99999);e.model.root.visible=false;return;
    }
    e.engaged=true;e.entered=true;e.phase=bossPhase(e.ai.hp,e.ai.maxHp);
    bossBar.hidden=false;
    bossBar.querySelector('#bosstitle').textContent=`☠ ${e.type.name.toUpperCase()} ☠`;
    const intro=Array.isArray(e.storyDef?.intro)?e.storyDef.intro[0]:e.storyDef?.intro;
    hud.toast(intro||(e===boss?'☠ THE ANCIENT SHADOW GUARDIAN AWAKENS ☠':
      `☠ ${e.type.name.toUpperCase()} ☠`),5200,'warning');
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,3*e.scale,0)),e.color,130);
    fx.ring(e.pos,e.color,e===boss?16:Math.max(9,e.type.radius*6));
    view.shake(.9);audio.play('roar-ability',{rate:.62,gain:1});
    if(!bossMusicOn){audio.startBossMusic();bossMusicOn=true}
    if(e.isStoryBoss)emit('boss-start:'+e.bossId);
  }
  function endBoss(won,e=boss){
    if(!e)return;
    e.engaged=false;
    if(!won&&e.ai.state!=='defeated'){
      e.ai.reset();e.pos.copy(e.home);e.phase=1;e.chargeT=0;e.status={};
    }
    if(!anyBossEngaged()){
      bossBar.hidden=true;
      if(bossMusicOn){audio.stopBossMusic();bossMusicOn=false}
    }
  }
  function victory(){
    endBoss(true,boss);
    progress.bossDefeated=true;
    if(!progress.rareItems.includes('shadow-crest'))progress.rareItems.push('shadow-crest');
    fx.burst(boss.pos.clone().add(new THREE.Vector3(0,3,0)),'#ffcf4d',160);
    fx.ring(boss.pos,'#ffcf4d',18);fx.ring(playerPos(),'#7ff6ff',5);
    audio.play('victory',{gain:1});
    grant({xp:boss.type.xp,coins:boss.type.coins,crystals:boss.type.crystals},
      `🏆 ANCIENT SHADOW GUARDIAN DEFEATED! +${boss.type.xp} XP · 🪙${boss.type.coins} · 💎${boss.type.crystals} · 🌟 Shadow Crest`);
    eggs.persist();
    dragonXp(80);
    emit('defeat:boss');
  }
  function storyVictory(e){
    const def=e.storyDef,t=e.type;
    endBoss(true,e);
    const s=storyState();
    if(!s.bosses.includes(def.id))s.bosses.push(def.id);
    if(def.final)s.finalBoss=true;
    if(def.rewardItem&&!progress.rareItems.includes(def.rewardItem))
      progress.rareItems.push(def.rewardItem);
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,3*e.scale,0)),'#ffcf4d',170);
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,2*e.scale,0)),e.color,90);
    fx.ring(e.pos,'#ffcf4d',Math.max(10,e.type.radius*7));
    fx.ring(playerPos(),'#7ff6ff',5);
    audio.play('victory',{gain:1});
    grant({xp:t.xp,coins:t.coins,crystals:t.crystals},
      `🏆 ${t.name.toUpperCase()} DEFEATED! +${t.xp} XP · 🪙${t.coins}${t.crystals?` · 💎${t.crystals}`:''}${def.rewardItem?` · 🌟 ${def.rewardItem}`:''}`);
    eggs.persist();
    dragonXp(80);
    emit('defeat:'+def.id);
  }
  function bossAttack(kind,e=boss){
    const p=playerPos();
    if(kind==='summon'&&e!==boss&&!e.storyDef?.final)kind='volley'; // final/guardian only
    if(kind==='slam'){
      const r=Math.max(10,e.type.radius*2.4);
      fx.ring(e.pos,e.color,r);view.shake(.8);
      audio.play('hit',{rate:.55,gain:1});
      if(dist2D(e.pos,p)<r)hurtPlayer(e.type.damage*1.4,e.pos);
    }else if(kind==='volley'){
      audio.play('breath',{rate:.7,gain:.8});
      for(let i=0;i<5;i++){
        const mesh=getProjMesh(e===boss?projMats.shadow:projMat(e.color));
        mesh.position.copy(e.pos).add(tmpV.set(0,2.6*e.scale,0));
        const vel=p.clone().add(new THREE.Vector3((Math.random()-.5)*5,1.4,(Math.random()-.5)*5))
          .sub(mesh.position).normalize().multiplyScalar(17);
        projectiles.push({mesh,vel,life:3.2,dmg:e.type.damage*.8,friendly:false,radius:1.7,color:e.color});
      }
    }else if(kind==='charge'){
      e.chargeT=.85;
      e.chargeDir=p.clone().sub(e.pos).setY(0).normalize();
      audio.play('roar-ability',{rate:.8,gain:.8});
    }else if(kind==='summon'){
      audio.play('enemy-defeat',{rate:.6,gain:.8});
      let summoned=0;
      for(const m of enemies){
        if(m.isBoss||m.ai.state!=='defeated'||summoned>=2)continue;
        m.ai.reset();m.defeatT=0;m.status={};m.model.setDissolve(0);m.model.root.visible=true;
        m.pos.set(e.pos.x+(Math.random()-.5)*14,0,e.pos.z+(Math.random()-.5)*14);
        m.pos.y=heightAt(m.pos.x,m.pos.z);m.home.copy(m.pos);m.ai.forceState('chase');
        fx.burst(m.pos.clone().add(new THREE.Vector3(0,1.4,0)),e.color,36);
        summoned++;
      }
      if(summoned)hud.toast(`☠ ${e.type.name} summons shadow minions!`,3200,'warning');
    }
  }


  // --- V9 dungeon enemies: same engine, dungeon AI + layout rules ---
  function spawnEnemyProjectile(e,targetPos,{speed=18,dmg,radius=1.6,color,targetKind='player',spread=0,vel:velOverride=null,status=null}={}){
    const mesh=getProjMesh(projMat(color||e.dungeon?.projectileColor||'#b45cff'));
    mesh.position.copy(e.pos).add(tmpV.set(0,(e.displayHeight||2)*.72,0));
    const aim=targetPos.clone().add(new THREE.Vector3(
      (Math.random()-.5)*spread,1.3,(Math.random()-.5)*spread));
    const vel=velOverride||aim.sub(mesh.position).normalize().multiplyScalar(speed);
    projectiles.push({mesh,vel,life:2.6,dmg:dmg??e.type.damage,friendly:false,
      radius,color:color||e.dungeon?.projectileColor||'#b45cff',
      dungeon:e.dungeon,targetKind,fromEnemy:e,
      onHit:(hitKind)=>{e.dungeon?.onAttackHit?.(e,hitKind||targetKind);
        if(status)e.dungeon?.onBossStatus?.(status,hitKind||targetKind)}});
  }


  // --- V9 Stage 8: unique dungeon boss patterns ---
  function bossHit(e,o,dmg,status,motion,knockback=0){
    if(!o||!o.los)return;
    dmg*=statusModifiers(e.status).damageDealtMul;
    if(o.kind==='dragon'){
      e.dungeon.hurtDragon?.(dmg,e);e.dungeon.onAttackHit?.(e,'dragon');
      if(status)e.dungeon.onBossStatus?.(status,'dragon');
      if(knockback){const push=dragon.pos.clone().sub(e.pos).setY(0);
        if(push.lengthSq()>0)dragon.pos.add(push.normalize().multiplyScalar(knockback*.6))}
    }else{
      if(motion?.rolling||motion?.dodging){
        dmgNumber(playerPos().clone().add(new THREE.Vector3(0,2.6,0)),'💨 dodged','#7ff6ff');return;
      }
      hurtPlayer(dmg,e.pos);e.dungeon.onAttackHit?.(e,'player');
      if(status)e.dungeon.onBossStatus?.(status,'player');
      if(knockback&&!riding.mounted){const push=playerPos().clone().sub(e.pos).setY(0);
        if(push.lengthSq()>0)playerPos().add(push.normalize().multiplyScalar(knockback*.55))}
    }
  }
  function executeBossPattern(e,pattern,targets,motion){
    const d=e.dungeon,color=d.bossDesign?.color||d.projectileColor||'#b45cff';
    const dmg=e.type.damage*pattern.damageMul;
    const tgt=targets.find(o=>o.kind===e.ai.targetKind)||targets[0];
    e.attackAnimT=0;
    hud.toast(`☠ ${pattern.name}!`,2200,'warning');
    d.onEvent?.(e,'boss-'+pattern.kind,{pattern});
    fx.ring(e.pos,color,Math.min(14,pattern.radius||8));
    fx.burst(e.pos.clone().add(new THREE.Vector3(0,2,0)),color,64);
    view.shake(.55);audio.play('hit',{rate:.6,gain:.9});
    if(pattern.kind==='slam'||pattern.kind==='nova'){
      for(const o of targets)if(o.dist<pattern.radius)bossHit(e,o,dmg,pattern.status,motion,pattern.knockback);
    }else if(pattern.kind==='cone'&&tgt){
      const yaw=Math.atan2(tgt.x-e.pos.x,tgt.z-e.pos.z);e.yaw=yaw;
      fx.stream(e.pos.clone().add(new THREE.Vector3(0,2.4,0)),
        e.pos.clone().add(new THREE.Vector3(Math.sin(yaw)*pattern.radius,1,Math.cos(yaw)*pattern.radius)),color,60);
      for(const o of targets){
        const ang=Math.abs(Math.atan2(Math.sin(Math.atan2(o.x-e.pos.x,o.z-e.pos.z)-yaw),
          Math.cos(Math.atan2(o.x-e.pos.x,o.z-e.pos.z)-yaw)));
        if(o.dist<pattern.radius&&ang<.62)bossHit(e,o,dmg,pattern.status,motion,pattern.knockback);
      }
    }else if(pattern.kind==='volley'&&tgt){
      audio.play('breath',{rate:.7,gain:.75});
      for(let i=0;i<(pattern.projectiles||5);i++){
        const o=targets[i%targets.length];
        spawnEnemyProjectile(e,new THREE.Vector3(o.x,o.y??e.pos.y,o.z),
          {speed:16.5,dmg:dmg*.72,targetKind:o.kind,spread:4.5,color,status:pattern.status});
      }
    }else if(pattern.kind==='spiral'){
      audio.play('breath',{rate:.85,gain:.75});
      const n=pattern.projectiles||14;
      for(let i=0;i<n;i++){
        const a=i/n*Math.PI*2+now;
        spawnEnemyProjectile(e,e.pos.clone(),{dmg:dmg*.62,targetKind:'any',color,
          status:pattern.status,vel:new THREE.Vector3(Math.sin(a)*14.5,.4,Math.cos(a)*14.5)});
      }
    }else if(pattern.kind==='zones'){
      const spots=[];
      for(const o of targets)spots.push({x:o.x,z:o.z});
      for(let i=0;i<4;i++){const a=Math.random()*Math.PI*2,r=4+Math.random()*8;
        spots.push({x:e.pos.x+Math.cos(a)*r,z:e.pos.z+Math.sin(a)*r})}
      for(const spot of spots){
        const cell=nearestWalkable(d.layout,spot,d.doorStates);
        const x=cell?cell.x:spot.x,z=cell?cell.z:spot.z;
        const mesh=new THREE.Mesh(new THREE.TorusGeometry(pattern.radius,.14,8,36).rotateX(Math.PI/2),
          new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(1.6),
            transparent:true,opacity:.9,depthWrite:false}));
        mesh.position.set(x,d.layout.floorY+.22,z);scene.add(mesh);
        zones.push({mesh,x,z,r:pattern.radius,t:1.05,dmg,status:pattern.status,color,dungeon:d,from:e});
      }
    }else if(pattern.kind==='charge'&&tgt){
      const dir=new THREE.Vector3(tgt.x-e.pos.x,0,tgt.z-e.pos.z).normalize();
      e.bossMove={kind:'charge',t:.85,dir,targetKind:tgt.kind,hitDone:false,pattern};
      audio.play('roar-ability',{rate:.8,gain:.8});
    }else if(pattern.kind==='leap'&&tgt){
      e.bossMove={kind:'leap',t:0,dur:.72,from:e.pos.clone(),
        to:new THREE.Vector3(tgt.x,e.pos.y,tgt.z),pattern,hitDone:false};
      audio.play('roar-ability',{rate:.75,gain:.85});
    }else if(pattern.kind==='teleport'&&tgt){
      fx.burst(e.pos.clone().add(new THREE.Vector3(0,2,0)),color,70);
      const dest=new THREE.Vector3(tgt.x-Math.sin(e.yaw)*3.6,e.pos.y,tgt.z-Math.cos(e.yaw)*3.6);
      const cell=nearestWalkable(d.layout,dest,d.doorStates);
      if(cell){dest.x=cell.x;dest.z=cell.z}
      e.pos.copy(dest);e.yaw=Math.atan2(tgt.x-dest.x,tgt.z-dest.z);
      fx.burst(dest.clone().add(new THREE.Vector3(0,2,0)),color,80);
      fx.ring(dest,color,7);
      for(const o of targets)if(Math.hypot(o.x-dest.x,o.z-dest.z)<7)
        bossHit(e,{...o,dist:Math.hypot(o.x-dest.x,o.z-dest.z)},dmg,pattern.status,motion,3);
    }else if(pattern.kind==='summon'){
      const n=d.onBossSummon?.(e)||0;
      hud.toast(n?`☠ ${e.displayName} calls its servants!`:`☠ ${e.displayName} calls — but none answer.`,
        3200,'warning');
    }
  }
  function updateBossZones(dt,motion){
    for(let i=zones.length-1;i>=0;i--){
      const z=zones[i];z.t-=dt;
      z.mesh.scale.setScalar(1+Math.sin(now*18)*.05);
      z.mesh.material.opacity=.55+Math.abs(Math.sin(now*10))*.45;
      if(z.t>0)continue;
      scene.remove(z.mesh);z.mesh.geometry.dispose();z.mesh.material.dispose();
      zones.splice(i,1);
      fx.ring(new THREE.Vector3(z.x,z.dungeon.layout.floorY,z.z),z.color,z.r);
      fx.burst(new THREE.Vector3(z.x,z.dungeon.layout.floorY+1,z.z),z.color,54);
      view.shake(.35);audio.play('hit',{rate:.7,gain:.8});
      const p=playerPos();
      const mk=(kind,pos,y)=>({kind,x:pos.x,z:pos.z,y,
        dist:Math.hypot(pos.x-z.x,pos.z-z.z),
        los:hasLineOfSight(z.dungeon.layout,{x:z.x,z:z.z},pos,z.dungeon.doorStates)});
      const po=mk('player',p,p.y);
      if(po.dist<z.r&&p.y<z.dungeon.layout.floorY+3.2)bossHit(z.from,po,z.dmg,z.status,motion);
      const dg=z.dungeon.getDragonTarget?.();
      if(dg){const dgo=mk('dragon',dg,dg.y);
        if(dgo.dist<z.r&&dg.y<z.dungeon.layout.floorY+3.2)bossHit(z.from,dgo,z.dmg,z.status,motion)}
    }
  }

  function updateDungeonEnemy(e,dt,t,motion){
    const d=e.dungeon,ai=e.ai,p=playerPos();
    if(!d.active){e.model.root.visible=false;return Infinity}
    e.model.root.visible=true;
    // Stage 12: idle/patrolling monsters far from the rider (other
    // rooms) tick at 4 Hz with accumulated dt — no LOS/path/animate
    // cost every frame. Bosses and engaged monsters always tick fully.
    if(!d.boss&&(ai.state==='idle'||ai.state==='patrol')&&
       dist2D(e.pos,p)>42){
      e.farT=(e.farT||0)+dt;
      if(e.farT<.25)return dist2D(e.pos,p);
      dt=e.farT;e.farT=0;
    } else e.farT=0;
    const targets=[{kind:'player',x:p.x,z:p.z,y:p.y,dist:dist2D(e.pos,p),
      los:hasLineOfSight(d.layout,e.pos,p,d.doorStates),alive:!dead,present:true}];
    const dgTarget=d.getDragonTarget?.();
    if(dgTarget)targets.push({...dgTarget,dist:dist2D(e.pos,dgTarget),
      los:hasLineOfSight(d.layout,e.pos,dgTarget,d.doorStates)});
    const res=ai.update(dt,{pos:e.pos,targets});
    for(const ev of res.events){
      if(ev==='detected'){
        audio.play('enemy-hit',{rate:.8,gain:.5});
        dmgNumber(enemyTop(e),'!','#ff7a9a',true);
      }else if(ev==='windup')audio.play('enemy-hit',{rate:.65,gain:.35});
      else if(ev==='attack'){
        e.attackAnimT=0;
        const tk=ai.attackTarget||res.targetKind||'player';
        const tgt=targets.find(o=>o.kind===tk);
        if(attackSuppressed(e)){
          dmgNumber(enemyTop(e),hasStatus(e,'stun')?'💫 stunned':'🌿 rooted','#ffd85a');
        }else if(e.type.ranged&&tgt){
          audio.play('breath',{rate:.85,gain:.55});
          spawnEnemyProjectile(e,new THREE.Vector3(tgt.x,tgt.y??e.pos.y,tgt.z),
            {targetKind:tk,color:d.projectileColor});
        }else if(tk==='dragon'){
          d.hurtDragon?.(e.type.damage*statusModifiers(e.status).damageDealtMul,e);
          d.onAttackHit?.(e,'dragon');
          audio.play('enemy-hit',{gain:.6,rate:.9});
        }else{
          if(motion?.rolling){
            dmgNumber(p.clone().add(new THREE.Vector3(0,2.6,0)),'💨 dodged','#7ff6ff');
          }else{
            hurtPlayer(e.type.damage*statusModifiers(e.status).damageDealtMul,e.pos);
            d.onAttackHit?.(e,'player');
          }
          audio.play('enemy-hit',{gain:.65});
        }
      }
      d.onEvent?.(e,ev,res);
    }

    // V9 Stage 8: unique boss brain — intro cinematic, phases,
    // telegraphed patterns, enrage. Fair: every special winds up first.
    let chargeMove=null;
    if(d.boss&&ai.state!=='defeated'&&d.bossBrain){
      const brain=d.bossBrain;
      const tgt=targets.find(o=>o.kind===ai.targetKind)||targets[0];
      const engaged=!!tgt&&tgt.los&&(tgt.dist<24||ai.hp<ai.maxHp);
      const minionsAlive=enemies.filter(o=>o.dungeon?.defId===d.defId&&
        !o.dungeon.boss&&o.ai.state!=='defeated').length;
      const out=attackSuppressed(e)&&!brain.telegraphing
        ?{events:[],telegraphing:null}
        :brain.update(dt,{hpFrac:ai.hp/ai.maxHp,dist:tgt?.dist??999,
          los:!!tgt?.los,engaged,targetKind:tgt?.kind,minionsAlive});
      e.phase=brain.phase;e.dungeonEnraged=brain.enraged;
      for(const ev of out.events){
        if(ev.type==='intro'){
          e.engaged=true;e.entered=true;
          showBossIntro(d.bossDesign);
          fx.burst(e.pos.clone().add(new THREE.Vector3(0,3,0)),d.bossDesign?.color||'#f0567a',130);
          fx.ring(e.pos,d.bossDesign?.color||'#f0567a',15);
          if(!bossMusicOn){audio.startBossMusic();bossMusicOn=true}
          d.onEvent?.(e,'boss-intro',res);
        }else if(ev.type==='phase'){
          hud.toast(`☠ ${e.displayName} — PHASE ${ev.phase}! New attacks unleashed.`,4200,'warning');
          fx.burst(e.pos.clone().add(new THREE.Vector3(0,3,0)),'#f0567a',110);
          fx.ring(e.pos,'#f0567a',13);view.shake(.8);
          audio.play('roar-ability',{rate:.65,gain:1});
          d.onEvent?.(e,'boss-phase',res);
        }else if(ev.type==='enrage'){
          hud.toast(`☠ ${e.displayName} is ENRAGED!`,3800,'warning');
          fx.burst(e.pos.clone().add(new THREE.Vector3(0,3,0)),'#ff4466',90);
          d.onEvent?.(e,'enrage',res);
        }else if(ev.type==='telegraph'){
          dmgNumber(enemyTop(e),`⚠ ${ev.pattern.name}`,'#ffd85a',true);
          audio.play('enemy-hit',{rate:.55,gain:.6});
          d.onEvent?.(e,'boss-telegraph',res);
        }else if(ev.type==='execute'){
          executeBossPattern(e,ev.pattern,targets,motion);
        }
      }
      // Telegraph ring: where/how big the incoming pattern is.
      const tele=brain.telegraphing;
      if(tele){
        if(!e.bossTeleMesh){
          e.bossTeleMesh=new THREE.Mesh(new THREE.TorusGeometry(1,.07,8,44).rotateX(Math.PI/2),
            new THREE.MeshBasicMaterial({color:new THREE.Color('#ffd85a').multiplyScalar(1.6),
              transparent:true,opacity:.9,depthWrite:false}));
          scene.add(e.bossTeleMesh);
        }
        const at=(tele.kind==='leap'||tele.kind==='zones')&&tgt
          ?{x:tgt.x,z:tgt.z}:e.pos;
        e.bossTeleMesh.visible=true;
        e.bossTeleMesh.position.set(at.x,d.layout.floorY+.25,at.z);
        e.bossTeleMesh.scale.setScalar(Math.max(2,tele.radius||7)*(1+Math.sin(now*14)*.04));
        e.bossTeleMesh.material.opacity=.6+Math.abs(Math.sin(now*9))*.4;
        if(tgt)e.yaw+=wrap(Math.atan2(tgt.x-e.pos.x,tgt.z-e.pos.z)-e.yaw)*Math.min(1,dt*2.2);
      }else if(e.bossTeleMesh)e.bossTeleMesh.visible=false;
      // Charge / leap movement states.
      if(e.bossMove?.kind==='charge'){
        const ch=e.bossMove;ch.t-=dt;
        chargeMove={x:e.pos.x+ch.dir.x*14,z:e.pos.z+ch.dir.z*14,speedMul:4.6,mode:'charge'};
        fx.burst(e.pos.clone().add(new THREE.Vector3(0,1,0)),d.bossDesign?.color||'#b45cff',3);
        const ct=targets.find(o=>o.kind===ch.targetKind);
        if(ct&&!ch.hitDone&&ct.dist<e.type.radius+1.8&&ct.los){
          ch.hitDone=true;
          bossHit(e,ct,e.type.damage*ch.pattern.damageMul,ch.pattern.status,motion,ch.pattern.knockback);
        }
        if(ch.t<=0)e.bossMove=null;
      }else if(e.bossMove?.kind==='leap'){
        const lp=e.bossMove;lp.t+=dt/lp.dur;
        const u=Math.min(1,lp.t);
        e.pos.lerpVectors(lp.from,lp.to,u);
        e.pos.y=lp.from.y+Math.sin(u*Math.PI)*5.5;
        chargeMove={x:lp.to.x,z:lp.to.z,speedMul:0,mode:'leap'};
        if(u>=1&&!lp.hitDone){
          lp.hitDone=true;e.pos.y=lp.from.y;e.bossMove=null;
          fx.ring(e.pos,d.bossDesign?.color||'#b45cff',lp.pattern.radius);
          fx.burst(e.pos.clone().add(new THREE.Vector3(0,1,0)),d.bossDesign?.color||'#b45cff',90);
          view.shake(.8);audio.play('hit',{rate:.5,gain:1});
          for(const o of targets){
            const dd=Math.hypot(o.x-e.pos.x,o.z-e.pos.z);
            if(dd<lp.pattern.radius)bossHit(e,{...o,dist:dd},
              e.type.damage*lp.pattern.damageMul,lp.pattern.status,motion,4);
          }
        }
      }
    }

    // Movement: direct when the goal is visible, A* waypoints otherwise.
    const moveGoal=chargeMove||res.move;
    let wantSpeed=0,faceYaw=res.faceYaw??e.yaw;
    if(moveGoal&&ai.state!=='windup'&&ai.state!=='defend'&&ai.state!=='stagger'){
      let goal=moveGoal;
      const direct=hasLineOfSight(d.layout,e.pos,moveGoal,d.doorStates);
      if(!direct){
        e.pathT-=dt;
        const goalMoved=!e.pathGoal||Math.hypot(e.pathGoal.x-moveGoal.x,e.pathGoal.z-moveGoal.z)>3.2;
        if(e.pathT<=0||goalMoved||!e.path?.length){
          e.path=findPath(d.layout,e.pos,moveGoal,d.doorStates);
          e.pathT=.45;e.pathGoal={x:moveGoal.x,z:moveGoal.z};
        }
        while(e.path?.length&&Math.hypot(e.path[0].x-e.pos.x,e.path[0].z-e.pos.z)<1.1)e.path.shift();
        if(e.path?.length)goal=e.path[0];
      }else e.path=null;
      const dx=goal.x-e.pos.x,dz=goal.z-e.pos.z,dd=Math.hypot(dx,dz);
      if(dd>.25){
        wantSpeed=e.type.speed*(moveGoal.speedMul??1)*(e.dungeonEnraged?1.22:1);
        faceYaw=Math.atan2(dx,dz);
      }
    }
    wantSpeed*=statusSpeedMul(e);
    e.speed=THREE.MathUtils.damp(e.speed,wantSpeed,attackSuppressed(e)?14:5,dt);
    e.yaw+=wrap(faceYaw-e.yaw)*Math.min(1,dt*3.4*(attackSuppressed(e)?.25:1));
    if(e.speed>.05&&ai.state!=='windup'){
      const prevX=e.pos.x,prevZ=e.pos.z;
      e.pos.x+=Math.sin(e.yaw)*e.speed*dt;
      e.pos.z+=Math.cos(e.yaw)*e.speed*dt;
      // Separation from sibling dungeon monsters (no stacking).
      for(const o of enemies){
        if(o===e||!o.dungeon||o.dungeon.defId!==d.defId||o.ai.state==='defeated')continue;
        const dx=e.pos.x-o.pos.x,dz=e.pos.z-o.pos.z,dd=Math.hypot(dx,dz);
        const min=(e.type.radius+o.type.radius)*.85;
        if(dd>0.01&&dd<min){e.pos.x+=dx/dd*(min-dd)*.5;e.pos.z+=dz/dd*(min-dd)*.5}
      }
      if(world?.colliders)resolveColliders(e.pos,Math.min(.95,e.type.radius*.75),
        nearCollidersInto(world.colliders,e.pos.x,e.pos.z,3.4,nearScratch),e.pos.y,null,{skipOwn:true});
      // Never end a step inside a wall cell (door shut on us, knockback…).
      const cell=nearestWalkable(d.layout,e.pos,d.doorStates);
      if(cell&&Math.hypot(cell.x-e.pos.x,cell.z-e.pos.z)>2.6){e.pos.x=prevX;e.pos.z=prevZ}
    }
    const hover=e.kind==='shade'?1.35:d.boss?.25:0;
    const groundY=(e.fixedY??d.layout.floorY)+hover+
      (e.kind==='shade'?Math.sin(t*2.2+e.home.x)*.3:0);
    e.pos.y=THREE.MathUtils.damp(e.pos.y,groundY,8,dt);
    e.model.root.rotation.y=e.yaw;
    if(e.aura)e.aura.material.opacity=.55+Math.sin(t*3+e.home.x)*.25;
    e.attackAnimT=Math.min(1,(e.attackAnimT??1)+dt*2.4);
    const mode=d.bossBrain?.telegraphing?'windup'
      :e.bossMove?'attack'
      :ai.state==='windup'?'windup'
      :ai.state==='attack'?'attack'
      :ai.state==='defend'?'idle'
      :ai.state==='stagger'?'attack'
      :ai.state;
    e.model.animate(dt,t,{mode,speed:e.speed,
      attackT:d.bossBrain?.telegraphing?.65:ai.state==='windup'?1-ai.windupRemaining/Math.max(.05,e.type.windup)
        :ai.state==='stagger'?.25:e.attackAnimT,
      hpFrac:ai.hp/ai.maxHp});
    d.onFrame?.(e,dt,t);
    return dist2D(e.pos,p);
  }

  // --- per-frame update ---
  function update(dt,t,motion){
    now=t;hurtCd-=dt;lastMotion=motion;
    if(bossIntroT>0){bossIntroT-=dt;if(bossIntroT<=0)bossIntro.hidden=true}
    updateAssist(dt);updateBossZones(dt,motion);
    audio.setMuted(sfx.muted);
    vignette.style.opacity=Math.max(0,(parseFloat(vignette.style.opacity)||0)-dt*1.6);
    const p=playerPos();
    abilitySyncT-=dt;
    if(abilitySyncT<=0){abilitySyncT=.25;syncAbilityBar()} // active dragon may switch
    // V8.2: dragon personality — react to nearest living enemy
    if(dragon.setThreat){const th=nearestEnemy(dragon.pos,26);dragon.setThreat(th?th.pos:null)}

    // charging abilities: converging VFX while prep runs down, then release
    for(let i=pending.length-1;i>=0;i--){
      const e=pending[i];e.t-=dt;e.fxT-=dt;
      if(e.t>0){
        if(e.fxT<=0){e.fxT=.07;chargeFx(e,1-e.t/e.prep)}
        continue;
      }
      pending.splice(i,1);
      releaseAbility(e);
    }
    // Lightning Dash movement: eased surge with a lightning trail; the
    // AoE stun lands on arrival. Mounted hero travels with the dragon.
    if(dash){
      const prev=dragon.pos.clone();
      dash.t+=dt/dash.dur;
      const u=Math.min(1,dash.t),ease=1-Math.pow(1-u,2);
      dragon.pos.lerpVectors(dash.from,dash.dest,ease);
      if(riding.mounted){
        hero.root.position.copy(dragon.pos);
        hero.root.rotation.y=dragon.model.root.rotation.y;
      }
      fx.stream(prev.clone().add(new THREE.Vector3(0,1.8,0)),
        dragon.pos.clone().add(new THREE.Vector3(0,1.8,0)),dash.color,18,{life:.35});
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.6,0)),dash.color,8,
        {speed:2.4,life:.4});
      if(u>=1){const done=dash.onDone;dash=null;done()}
    }

    // player attack timeline: hit lands at the swing's contact point
    if(attack){
      attack.t+=dt/attack.dur;
      const a=ATTACKS[attack.type];
      if(!attack.hitDone&&attack.t>=.42){
        attack.hitDone=true;
        const yaw=riding.mounted?dragon.model.root.rotation.y:hero.root.rotation.y;
        const from=riding.mounted?dragon.pos:p;
        const range=a.range+(riding.mounted?3.4:0);
        let hits=0;
        for(const e of enemies){
          if(e.ai.state==='defeated')continue;
          if(Math.abs(e.pos.y-from.y)>6)continue;
          if(!enemyVisibleFrom(e,from))continue; // no sword through walls
          if(inArc(from,yaw,e.pos,range+e.type.radius,a.arc)){
            const crit=Math.random()<.15;
            damageEnemy(e,a.damage*(crit?1.7:1)*(1+(progress.level-1)*.06)*equipStats.swordDamageMul,
              {crit,source:'player',heavy:type==='heavy'});
            hits++;
          }
        }
        fx.burst(from.clone().add(new THREE.Vector3(Math.sin(yaw)*2,1.6,Math.cos(yaw)*2)),
          attack.type==='heavy'?'#c9a8ff':'#9be8ff',attack.type==='heavy'?26:14);
        if(hits&&attack.type==='heavy')view.shake(.3);
      }
      if(attack.t>=1)attack=null;
    }
    if(motion)motion.attack=attack?{t:Math.min(1,attack.t),type:attack.type}:null;

    // shield bubble follows the hero
    if(shieldMesh){
      const active=now<shieldUntil;
      shieldMesh.visible=active;
      if(active){
        shieldMesh.position.copy(p).add(tmpV.set(0,1.5,0));
        shieldMesh.material.opacity=.12+Math.sin(t*5)*.05;
        shieldMesh.rotation.y=t*.8;
      }
    }

    // projectiles (friendly ones carry their element effect + colour)
    for(let i=projectiles.length-1;i>=0;i--){
      const pr=projectiles[i];pr.life-=dt;
      const prevProj=pr.mesh.position.clone();
      pr.mesh.position.addScaledVector(pr.vel,dt);
      if(pr.fire)fx.burst(pr.mesh.position,pr.color||'#ff8a3d',2);
      else if(pr.friendly)fx.burst(pr.mesh.position,pr.color||'#ffd85a',1);
      const dgProj=dungeonAt(pr.mesh.position.x,pr.mesh.position.z);
      const projFloor=dgProj?interiorBounds(dgProj).floorY
        :heightAt(pr.mesh.position.x,pr.mesh.position.z);
      let deadProj=pr.life<=0||pr.mesh.position.y<projFloor;
      // Dungeon walls stop projectiles (both directions).
      if(!deadProj&&pr.dungeon&&!hasLineOfSight(pr.dungeon.layout,
        prevProj,pr.mesh.position,pr.dungeon.doorStates))deadProj=true;
      if(!deadProj&&pr.friendly){
        for(const e of enemies){
          if(e.ai.state==='defeated')continue;
          if(pr.mesh.position.distanceTo(tmpV.copy(e.pos).add(new THREE.Vector3(0,1.2,0)))<pr.radius+e.type.radius){
            if(pr.ability){
              hitEnemy(e,pr.dmg,pr.ability,{n:16});
              if(pr.ability.effect==='wind'&&!e.isBoss&&!e.dungeon?.boss){
                const push=e.pos.clone().sub(dragon.pos).setY(0);
                if(push.lengthSq()>0)e.pos.add(push.normalize().multiplyScalar(3.5));
              }
              // elemental splash: nearby foes take 40% + the effect
              const splash=Math.min(4,(pr.ability.radius||0)*.6);
              if(splash>0)for(const o of[...enemies]){
                if(o===e||o.ai.state==='defeated')continue;
                if(dist2D(e.pos,o.pos)<splash&&enemyVisibleFrom(o,e.pos))
                  hitEnemy(o,pr.dmg*.4,pr.ability,{n:8});
              }
            }else damageEnemy(e,pr.dmg,{color:pr.color||'#ff8a3d',n:16});
            deadProj=true;break;
          }
        }
      }else if(!deadProj&&!pr.friendly){
        const dmgMul=pr.fromEnemy?statusModifiers(pr.fromEnemy.status).damageDealtMul:1;
        if((pr.targetKind==='dragon'||pr.targetKind==='any')&&pr.dungeon&&!riding.mounted&&
          pr.mesh.position.distanceTo(tmpV.copy(dragon.pos).add(new THREE.Vector3(0,1.8,0)))<pr.radius+1.1){
          pr.dungeon.hurtDragon?.(pr.dmg*dmgMul,pr.fromEnemy);
          pr.onHit?.('dragon');deadProj=true;
        }else if(pr.targetKind!=='dragon'&&
          pr.mesh.position.distanceTo(tmpV.copy(p).add(new THREE.Vector3(0,1.3,0)))<pr.radius){
          if(motion?.rolling||motion?.dodging)dmgNumber(p.clone().add(new THREE.Vector3(0,2.6,0)),'💨 dodged','#7ff6ff');
          else{hurtPlayer(pr.dmg*dmgMul,pr.mesh.position);pr.onHit?.('player')}
          deadProj=true;
        }
      }
      if(deadProj){
        fx.burst(pr.mesh.position,pr.friendly?(pr.color||'#ff8a3d'):(pr.color||'#b45cff'),10);
        releaseProjMesh(pr.mesh);projectiles.splice(i,1);
      }
    }

    // enemies
    let target=null,targetDist=1e9;
    for(const e of enemies){
      const ai=e.ai;
      if(ai.state==='defeated'){
        if(e.defeatT>0){
          e.defeatT-=dt;
          e.model.setDissolve(1-Math.max(0,e.defeatT/(e.dungeon?.boss?3.4:1.4)));
          e.model.animate(dt,t,{mode:'defeated',speed:0,attackT:0,hpFrac:0});
          if(e.defeatT<=0)e.model.root.visible=false;
        }else if(!e.isBoss&&e.respawnT>0){
          e.respawnT-=dt;
          if(e.respawnT<=0){
            ai.reset();e.pos.copy(e.home);e.status={};e.model.setDissolve(0);e.model.root.visible=true;
            fx.burst(e.pos.clone().add(new THREE.Vector3(0,1.2,0)),'#c9a8ff',22);
          }
        }
        continue;
      }
      // A story boss recorded defeated elsewhere (save merge / handler)
      // disappears instead of being fightable twice.
      if(e.isStoryBoss&&!e.engaged&&storyDefeated(e.storyDef)){
        ai.takeDamage(99999);e.model.root.visible=false;continue;
      }
      tickStatus(e,dt);
      if(ai.state==='defeated')continue; // burn finished it
      if(e.dungeon){ // V9 dungeon monster (own AI/layout/targets)
        const dd=updateDungeonEnemy(e,dt,t,motion);
        if(dd<targetDist&&dd<30&&ai.state!=='idle'&&ai.state!=='patrol'){
          target=e;targetDist=dd;
        }
        continue;
      }
      const d=dist2D(e.pos,p),dy=Math.abs(e.pos.y-p.y);
      // Stage 12: far open-world enemies don't render (or cast shadows).
      e.model.root.visible=d<115||e.engaged;
      if(e.isBoss&&!e.engaged&&!dead){
        if(e.isStoryBoss?d<22&&dy<16:d<20&&dy<14)startBoss(e); // entrance
      }
      // Stage 12: distant idle/patrol/return enemies tick at ~3 Hz
      // with accumulated dt (AI, movement and animation together), so
      // the far side of the continent costs almost nothing per frame.
      let stepDt=dt;
      if(!e.engaged&&d>75&&(ai.state==='idle'||ai.state==='patrol'||ai.state==='return')){
        e.farT=(e.farT||0)+dt;
        if(e.farT<.3)continue;
        stepDt=e.farT;e.farT=0;
      } else e.farT=0;
      const events=ai.update(stepDt,dy>16?999:d,{distFromHome:dist2D(e.pos,e.home),playerAlive:!dead});
      let wantSpeed=0,faceYaw=e.yaw;
      const toPlayer=Math.atan2(p.x-e.pos.x,p.z-e.pos.z);
      if(ai.state==='patrol'){
        if(Math.random()<stepDt*.25)e.patrolYaw+=(Math.random()-.5)*1.8;
        wantSpeed=e.type.speed*.32;faceYaw=e.patrolYaw;
        if(dist2D(e.pos,e.home)>e.type.leash*.55)faceYaw=Math.atan2(e.home.x-e.pos.x,e.home.z-e.pos.z);
      }else if(ai.state==='chase'){
        wantSpeed=e.type.speed;faceYaw=toPlayer;
      }else if(ai.state==='windup'||ai.state==='attack'){
        faceYaw=toPlayer;
      }else if(ai.state==='return'){
        wantSpeed=e.type.speed*.85;
        faceYaw=Math.atan2(e.home.x-e.pos.x,e.home.z-e.pos.z);
      }
      if(e.chargeT>0){ // boss charge overrides steering
        e.chargeT-=stepDt;wantSpeed=21;faceYaw=Math.atan2(e.chargeDir.x,e.chargeDir.z);
        fx.burst(e.pos.clone().add(new THREE.Vector3(0,1,0)),e.color,3);
        if(d<Math.max(3.6,e.type.radius+1.4)&&dy<5&&!attackSuppressed(e)){hurtPlayer(e.type.damage*1.2,e.pos);e.chargeT=0}
      }
      wantSpeed*=statusSpeedMul(e); // freeze slows; root/stun stop
      e.speed=THREE.MathUtils.damp(e.speed,wantSpeed,attackSuppressed(e)?14:4,stepDt);
      e.yaw+=wrap(faceYaw-e.yaw)*Math.min(1,stepDt*(e.isBoss?1.6:3.2)*(attackSuppressed(e)?.25:1));
      if(e.speed>.05&&ai.state!=='windup'){
        e.pos.x+=Math.sin(e.yaw)*e.speed*stepDt;
        e.pos.z+=Math.cos(e.yaw)*e.speed*stepDt;
      }
      const hover=e.kind==='shade'?2.6:e.isBoss?.4:0;
      const groundY=(e.fixedY??heightAt(e.pos.x,e.pos.z))+hover+(e.kind==='shade'?Math.sin(t*2.2+e.home.x)*.35:0);
      e.pos.y=THREE.MathUtils.damp(e.pos.y,groundY,8,stepDt);
      e.model.root.rotation.y=e.yaw;
      if(e.aura)e.aura.material.opacity=.55+Math.sin(t*3+e.home.x)*.25;
      if(events.includes('detected')){
        audio.play('enemy-hit',{rate:.8,gain:.5});
        dmgNumber(enemyTop(e),'!','#ff7a9a',true);
      }
      if(events.includes('attack')){
        e.attackAnimT=0;
        if(attackSuppressed(e)){
          dmgNumber(enemyTop(e),hasStatus(e,'stun')?'💫 stunned':'🌿 rooted','#ffd85a');
        }else{
          audio.play('enemy-hit',{gain:.65,rate:e.isBoss?.65:1});
          if(e.isBoss){
            const kind=bossAttackForPhase(e.phase,Math.random());
            bossAttack(kind,e);
          }else if(d<e.type.range+1.3&&dy<4){
            if(motion?.rolling){
              dmgNumber(p.clone().add(new THREE.Vector3(0,2.6,0)),'💨 dodged','#7ff6ff');
            }else hurtPlayer(e.type.damage*statusModifiers(e.status).damageDealtMul,e.pos);
          }
        }
      }
      e.attackAnimT=Math.min(1,e.attackAnimT+stepDt*2.4);
      const mode=ai.state==='windup'?'windup':e.attackAnimT<1?'attack':ai.state;
      e.model.animate(stepDt,t,{mode,speed:e.speed,
        attackT:ai.state==='windup'?1-ai.windupRemaining/e.type.windup:e.attackAnimT,
        hpFrac:ai.hp/ai.maxHp});
      if(d<targetDist&&d<26&&ai.state!=='idle'){target=e;targetDist=d}
      // boss phase tracking + fleeing the arena
      if(e.isBoss&&e.engaged){
        const ph=bossPhase(ai.hp,ai.maxHp);
        if(ph!==e.phase){
          e.phase=ph;
          hud.toast(e===boss
            ?(ph===2?'☠ The Guardian\'s runes ignite — it grows faster!':'☠ FINAL PHASE — the Guardian is enraged!')
            :(ph===2?`☠ ${e.type.name} grows faster!`:`☠ FINAL PHASE — ${e.type.name} is enraged!`),
            4200,'warning');
          fx.burst(e.pos.clone().add(new THREE.Vector3(0,3*e.scale,0)),'#f0567a',90);
          view.shake(.7);audio.play('roar-ability',{rate:.7,gain:1});
        }
        if(d>(e.isStoryBoss?55:46))endBoss(false,e); // fled: boss resets
      }
    }

    // generic boss bar: nearest engaged boss (story boss or guardian)
    let barBoss=null,barDist=1e9;
    for(const e of enemies){
      if(!e.isBoss||!e.engaged||e.ai.state==='defeated')continue;
      const d=dist2D(e.pos,p);if(d<barDist){barDist=d;barBoss=e}
    }
    if(barBoss){
      bossBar.hidden=false;
      bossBar.querySelector('#bosstitle').textContent=`☠ ${barBoss.type.name.toUpperCase()} ☠`;
      bossBar.querySelector('#bossfill').style.width=Math.max(0,barBoss.ai.hp/barBoss.ai.maxHp*100)+'%';
      const tele=barBoss.dungeon?.bossBrain?.telegraphing;
      bossBar.querySelector('#bossphase').textContent=
        `Phase ${barBoss.phase} · ${Math.ceil(barBoss.ai.hp)} / ${barBoss.ai.maxHp}`+
        (barBoss.dungeonEnraged?' · ENRAGED':'')+(tele?` · ⚠ ${tele.name}`:'');
    }else if(!anyBossEngaged())bossBar.hidden=true;

    // target enemy bar (non-boss)
    if(target&&!target.isBoss){
      enemyBar.hidden=false;
      enemyBar.querySelector('#enemyname').textContent=target.displayName||target.type.name;
      enemyBar.querySelector('#enemyfill').style.width=Math.max(0,target.ai.hp/target.ai.maxHp*100)+'%';
    }else enemyBar.hidden=true;

    // ability cooldown UI (cooldowns are per-slot, shared across dragons)
    for(const ab of currentAbilities){
      const el=abilEls[ab.slot];
      const rem=cds.remaining('ab-'+ab.slot,now);
      el.querySelector('.cd').style.height=(rem>0?rem/(ab.cooldown*equipStats.abilityCooldownMul)*100:0)+'%';
      el.classList.toggle('ready',rem<=0&&dragonReady());
      el.classList.toggle('dim',!dragonReady());
    }
    bar.style.opacity=dead?.35:1;

    // damage numbers float up and fade (projected each frame)
    for(const d of dmgPool){
      if(d.t<=0)continue;
      d.t-=dt*.85;d.pos.y+=dt*1.5;
      tmpV.copy(d.pos).project(view.cam);
      if(tmpV.z>1||d.t<=0){d.el.hidden=true;continue}
      d.el.hidden=false;
      d.el.style.left=(tmpV.x*.5+.5)*innerWidth+'px';
      d.el.style.top=(-tmpV.y*.5+.5)*innerHeight+'px';
      d.el.style.opacity=Math.min(1,d.t*1.6);
    }
    fx.update(dt);
  }

  return{update,grant,syncHud,useAbility,tryAttack,hurtPlayer,healPlayer,
    setFxQuality(q){fx.setQuality(q)},get fxAlive(){return fx.alive},
    setDragonCommand,claimDungeonReward,renderInventory,
    clearBossEngagement(){for(const e of enemies)if(e.dungeon?.boss&&e.engaged){
      e.engaged=false;if(e.bossTeleMesh)e.bossTeleMesh.visible=false}
      if(!anyBossEngaged()){bossBar.hidden=true;
        if(bossMusicOn){audio.stopBossMusic();bossMusicOn=false}}
      bossIntro.hidden=true;bossIntroT=0},
    get dragonCommand(){return assist.command},
    get assistTarget(){return assistTarget},
    get equipmentStats(){return equipStats},
    refreshEquipment(){refreshEquip();syncHud();return equipStats},
    registerEnemy:spawnEnemy,
    removeEnemy(e){
      const i=enemies.indexOf(e);if(i>=0)enemies.splice(i,1);
      scene.remove(e.model.root);e.model.dispose();
      if(e.bossTeleMesh){scene.remove(e.bossTeleMesh);e.bossTeleMesh.geometry.dispose();e.bossTeleMesh.material.dispose()}
      for(let zi=zones.length-1;zi>=0;zi--)if(zones[zi].from===e){
        scene.remove(zones[zi].mesh);zones[zi].mesh.geometry.dispose();
        zones[zi].mesh.material.dispose();zones.splice(zi,1)}
      if(e.aura){e.aura.geometry.dispose();e.aura.material.dispose()}
    },
    get enemies(){return enemies},
    setEventHandler(fn){eventHandler=typeof fn==='function'?fn:null},
    setDeathHandler(fn){deathHandler=typeof fn==='function'?fn:null},
    get progress(){return progress},
    get bossActive(){return anyBossEngaged()},
    get shieldActive(){return now<shieldUntil},
    get pendingAbilities(){return pending.length},
    get dashing(){return !!dash},
    dispose(){
      pending.length=0;dash=null;
      fx.dispose();audio.stopBossMusic();
      for(const e of enemies){scene.remove(e.model.root);e.model.dispose();
        if(e.aura){e.aura.geometry.dispose();e.aura.material.dispose()}}
      for(const pr of projectiles)scene.remove(pr.mesh);projectiles.length=0;projPool.length=0;
      projGeo.dispose();Object.values(projMats).forEach(m=>m.dispose());
      projMatCache.forEach(m=>m.dispose());
      bar.remove();enemyBar.remove();bossBar.remove();vignette.remove();cmdBar.remove();bossIntro.remove();scene.remove(targetRing);
      for(const z of zones){scene.remove(z.mesh);z.mesh.geometry.dispose();z.mesh.material.dispose()}zones.length=0;
      dmgPool.forEach(d=>d.el.remove());
    }};
}
