
import * as THREE from 'three';
import {NPCS,QUESTS,DUNGEONS,TREASURES,COLLECTIBLES,SHOP_ITEMS,STORY_BOSSES,acceptQuest,progressEvent,questStatus,objectiveProgress,canFastTravel,unlockLocation} from './core.js';
import {dungeonAt} from '../dungeon/core.js';
import {LEGENDARIES} from '../dragon/legendary.js';
import {REGIONS,regionAt,FAST_TRAVEL_POINTS} from '../world/regions.js';
import {heightAt} from '../world/terrain.js';
import {glowPoints,tint,merge} from '../world/noise.js';

// V7 runtime: NPCs, dialogue/shop, quests, map/fast travel, treasures,
// collectibles, region discovery. Dungeons themselves are real explorable
// interiors now (src/dungeon/dungeons.js, V9 Stage 4); this module only
// feeds their quest events. Pure data and
// quest logic live in core.js; progression persists in eggs.state.world.
const mat=c=>new THREE.MeshLambertMaterial({color:c,flatShading:true});
function label(text,color='#fff6dd'){
  const cv=document.createElement('canvas');cv.width=256;cv.height=56;const g=cv.getContext('2d');
  g.font='bold 25px Trebuchet MS';g.textAlign='center';g.shadowColor='#000';g.shadowBlur=6;g.fillStyle=color;
  g.fillText(text,128,36);const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));
  s.scale.set(4.4,.96,1);return s;
}
function npcModel(n){
  const root=new THREE.Group(),c=n.colors||{};
  const robe=new THREE.Mesh(new THREE.CylinderGeometry(.34,.72,1.55,10),mat(c.robe||'#5a3fd6'));
  robe.position.y=.82;robe.castShadow=true;root.add(robe);
  const chest=new THREE.Mesh(new THREE.SphereGeometry(.42,10,8),mat(c.accent||'#e8b94f'));
  chest.position.y=1.62;chest.scale.set(1,.82,.78);root.add(chest);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.34,14,12),mat(c.skin||'#e8b48c'));
  head.position.y=2.18;head.castShadow=true;root.add(head);
  for(const s of[-1,1]){const eye=new THREE.Mesh(new THREE.SphereGeometry(.045,6,5),mat('#20142e'));
    eye.position.set(.12*s,2.24,.31);root.add(eye);
    const arm=new THREE.Group();arm.position.set(.46*s,1.72,0);
    const a=new THREE.Mesh(new THREE.CylinderGeometry(.1,.13,.82,7),mat(c.robe||'#5a3fd6'));
    a.position.y=-.36;a.castShadow=true;arm.add(a);root.add(arm);root.userData[s<0?'armL':'armR']=arm;}
  // role headgear: crown / scholar cap / trainer hood / merchant turban / villager hair
  let hat;
  if(n.role==='royal'){hat=new THREE.Mesh(new THREE.CylinderGeometry(.36,.3,.28,8),mat('#ffcf4d'));
    for(let i=0;i<5;i++){const a=i/5*6.28,sp=new THREE.Mesh(new THREE.ConeGeometry(.07,.3,5),mat('#ffcf4d'));
      sp.position.set(Math.cos(a)*.3,.24,Math.sin(a)*.3);hat.add(sp)}}
  else if(n.role==='scholar')hat=new THREE.Mesh(new THREE.ConeGeometry(.46,.85,9),mat(c.accent||'#3d6ad6'));
  else if(n.role==='merchant')hat=new THREE.Mesh(new THREE.TorusGeometry(.3,.16,8,16),mat(c.accent||'#ff8a5c'));
  else if(n.role==='trainer')hat=new THREE.Mesh(new THREE.ConeGeometry(.44,.7,9),mat(c.hair||'#2e6b4f'));
  else hat=new THREE.Mesh(new THREE.SphereGeometry(.36,12,8,0,6.3,0,1.5),mat(c.hair||'#5a3a22'));
  hat.position.y=n.role==='scholar'||n.role==='trainer'?2.72:2.48;if(n.role==='merchant')hat.rotation.x=Math.PI/2;
  hat.castShadow=true;root.add(hat);
  if(n.role==='trainer'||n.role==='royal'){const staff=new THREE.Mesh(new THREE.CylinderGeometry(.035,.045,2.1,6),mat('#765034'));
    staff.position.set(.62,1.25,.1);staff.rotation.z=.12;root.add(staff);
    const orb=new THREE.Mesh(new THREE.OctahedronGeometry(.16),new THREE.MeshStandardMaterial({color:c.accent||'#7ff6ff',emissive:c.accent||'#7ff6ff',emissiveIntensity:1.6}));
    orb.position.set(.75,2.38,.1);root.add(orb)}
  if(n.role==='merchant'){const pack=new THREE.Mesh(new THREE.BoxGeometry(.62,.7,.34),mat('#8a5a34'));
    pack.position.set(0,1.45,-.48);root.add(pack)}
  const tag=label(n.name);tag.position.y=3.15;root.add(tag);
  const mark=label('!','#ffcf4d');mark.position.y=3.75;mark.scale.set(.7,.7,1);root.add(mark);
  root.userData.mark=mark;return root;
}

export function createAdventure(scene,{hero,hud,eggs,combat,dragon,move,riding,sfx,world}){
  const state=eggs.state;if(!state.world)state.world={regions:['emerald'],quests:{},completedQuests:[],treasures:[],collectibles:[],unlocked:['emerald'],npcsMet:[],dungeons:{},secrets:[],story:{bosses:[],cinematics:[],finalBoss:false}};
  const W=state.world,progress=state.combat;
  W.story=W.story||{bosses:[],cinematics:[],finalBoss:false};
  const group=new THREE.Group();scene.add(group);
  const yAt=(x,z,region)=>region==='sky'?Math.max(...(world.islands||[]).map(i=>Math.hypot(x-i.x,z-i.z)<i.r+8?i.topY():-99),heightAt(x,z)):heightAt(x,z);
  // --- DOM ---
  const prompt=document.createElement('div');prompt.className='box';prompt.id='advprompt';prompt.hidden=true;document.body.append(prompt);
  const panel=document.createElement('div');panel.className='box';panel.id='advpanel';panel.hidden=true;document.body.append(panel);
  const tracker=document.createElement('div');tracker.className='box';tracker.id='questtracker';document.body.append(tracker);
  const mapEl=document.createElement('div');mapEl.className='box';mapEl.id='worldmap';mapEl.hidden=true;document.body.append(mapEl);
  let panelOpen=false,mapOpen=false;
  // V8 cinematic introductions: letterboxed title cards, skippable.
  const cine=document.createElement('div');cine.id='cinematic';cine.hidden=true;document.body.append(cine);
  const cineQueue=[];let cineActive=null;
  function showCinematic(id,title,lines){
    if(!id||W.story.cinematics.includes(id)||cineQueue.some(c=>c.id===id)||cineActive?.id===id)return;
    cineQueue.push({id,title,lines:Array.isArray(lines)?lines:[lines]});
    if(!cineActive)nextCinematic();
  }
  function nextCinematic(){
    cineActive=cineQueue.shift()||null;
    if(!cineActive){cine.hidden=true;return}
    W.story.cinematics.push(cineActive.id);eggs.persist();
    cine.innerHTML=`<div class="cinebar top"></div><div class="cinebody">
      <div class="cinetitle">${cineActive.title}</div>
      ${cineActive.lines.map(l=>`<p>${l}</p>`).join('')}
      <button>Continue ▸</button><small>Click / Enter / Esc to skip</small></div>
      <div class="cinebar bottom"></div>`;
    cine.hidden=false;document.exitPointerLock();
    cine.querySelector('button').onclick=nextCinematic;
  }
  cine.addEventListener('pointerdown',e=>{if(e.target.tagName!=='BUTTON')nextCinematic()});
  addEventListener('keydown',e=>{
    if(cineActive&&(e.code==='Enter'||e.code==='Escape'||e.code==='Space')){e.preventDefault();nextCinematic()}
  });
  const closePanel=()=>{panel.hidden=true;panelOpen=false};
  function showPanel(html){panel.innerHTML=html;panel.hidden=false;panelOpen=true;document.exitPointerLock();
    panel.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>b.blur()));}
  function refreshTracker(){
    const active=QUESTS.filter(q=>questStatus(W,q.id)==='active').sort((a,b)=>(b.story?1:0)-(a.story?1:0));
    const avail=QUESTS.filter(q=>questStatus(W,q.id)==='available');
    tracker.innerHTML='<b>📜 Quests</b>'+(active.length?active.slice(0,3).map(q=>`<div>${q.title}<br><small>${objectiveProgress(W,q).map(o=>`${o.label} ${o.current}/${o.count}`).join(' · ')}</small></div>`).join('')
      :avail.length?`<div>Talk to ${NPCS.find(n=>n.questId===avail[0].id)?.name||'the islanders'}: ${avail[0].title}</div>`:'<div>All quests complete — legend!</div>');
  }
  function grantReward(r,labelText){if(r&&(r.xp||r.coins||r.crystals))combat.grant(r,labelText);else if(labelText)hud.toast(labelText,3800)}
  function autoAcceptStory(){
    for(const q of QUESTS){
      if(!(q.story||q.id.startsWith('legend-')))continue;
      if(questStatus(W,q.id)==='available'&&acceptQuest(W,q.id)){
        eggs.persist();hud.toast('📜 '+(q.story?'THE FALL OF THE DRAGON KINGDOM':'Legendary discovery')+': '+q.title,4600);
        if(q.cinematic)showCinematic('quest-'+q.id,q.title,q.cinematic);
        refreshTracker();
      }
    }
  }
  function fireEvent(ev,amt=1){
    const res=progressEvent(W,ev,amt)||{};
    for(const q of res.completed||[]){grantReward(q.reward,`🏆 Quest complete: ${q.title}`)}
    if((res.updated||[]).length||(res.completed||[]).length){eggs.persist();refreshTracker()}
    for(const q of res.completed||[])if(q.id==='story-12')showCinematic('ending','THE KINGDOM RESTORED',
      ['Five legendary dragons circle the Sky Temple as dawn breaks.','The Hollow King is gone. The Dragon Kingdom breathes again — because a rider chose to wake it.','Thank you for playing Dragon Legends.']);
    autoAcceptStory();
    return res;
  }
  // --- NPCs ---
  const npcs=NPCS.map((n,i)=>{
    const root=npcModel(n),y=n.y??yAt(n.x,n.z,n.region);
    root.position.set(n.x,y,n.z);group.add(root);
    return{def:n,root,home:new THREE.Vector3(n.x,y,n.z),phase:i*1.7,walk:n.role==='villager'||n.role==='merchant'};
  });
  function talk(npc){
    const n=npc.def,first=!W.npcsMet.includes(n.id);
    if(first){W.npcsMet.push(n.id);eggs.persist()}
    fireEvent('talk:'+n.id);
    const q=n.questId?QUESTS.find(x=>x.id===n.questId):null;
    const status=q?questStatus(W,q.id):null;
    const lines=(n.dialogue||[]).join('</p><p>');
    showPanel(`<h3>${n.name}</h3><p class="role">${n.role} · ${REGIONS.find(r=>r.id===n.region)?.name||n.region}</p>
      <p>${n.description||''}</p><p>“${lines}”</p>
      ${q?`<div class="questbox"><b>${q.title}</b><p>${q.description}</p><p>Reward: ${q.reward?.xp||0} XP · 🪙${q.reward?.coins||0}</p>
      ${status==='available'?'<button data-a="accept">Accept quest</button>':status==='active'?'<p>Quest in progress — check your tracker.</p>':status==='completed'?'<p>✓ Quest complete. Thank you!</p>':'<p>Come back when you are ready.</p>'}</div>`:''}
      ${n.shop?`<div class="questbox"><b>Shop</b> · 🪙${progress.coins}${SHOP_ITEMS.filter(it=>!Array.isArray(n.shop)||n.shop.includes(it.id)).map(it=>`<div class="shoprow"><span>${it.name} — ${it.description}</span><button data-buy="${it.id}">🪙${it.price}</button></div>`).join('')}</div>`:''}
      <div class="actions"><button data-a="close">Farewell</button></div>`);
    panel.querySelector('[data-a="close"]').onclick=closePanel;
    const acc=panel.querySelector('[data-a="accept"]');
    if(acc)acc.onclick=()=>{if(acceptQuest(W,q.id)){eggs.persist();refreshTracker();hud.toast('📜 Quest accepted: '+q.title,3800)}closePanel()};
    panel.querySelectorAll('[data-buy]').forEach(b=>b.onclick=()=>{
      const it=SHOP_ITEMS.find(x=>x.id===b.dataset.buy);
      if(!it||progress.coins<it.price){hud.toast('Not enough coins',2600,'warning');return}
      progress.coins-=it.price;
      if(it.effect?.type==='heal'||it.effect?.type==='revive'){hud.state.hp=Math.min(hud.state.maxHp,hud.state.hp+(it.effect.amount||60));hud.update();hud.toast('🧪 '+it.name+' used — health restored',3200)}
      else if(it.effect?.type==='crystals')combat.grant({crystals:it.effect.amount||1},'💎 Magical crystal purchased');
      else combat.grant({xp:it.effect?.amount||40},'🍬 '+it.name+' shared with Zephyra');
      eggs.persist();combat.syncHud();talk(npc);
    });
  }
  // --- treasures & collectibles ---
  const treasureMeshes=TREASURES.map(tr=>{
    const g=new THREE.Group(),y=tr.y??yAt(tr.x,tr.z,tr.region);
    const base=new THREE.Mesh(new THREE.BoxGeometry(1.15,.62,.78),mat('#7a4a26'));base.position.y=.34;base.castShadow=true;g.add(base);
    const lid=new THREE.Mesh(new THREE.CylinderGeometry(.4,.4,1.15,10,1,false,0,Math.PI),mat('#9a642f'));
    lid.rotation.z=Math.PI/2;lid.rotation.y=Math.PI/2;lid.position.y=.65;g.add(lid);
    const band=new THREE.Mesh(new THREE.BoxGeometry(.18,.7,.84),mat('#ffcf4d'));band.position.y=.42;g.add(band);
    g.add(glowPoints([0,1,0],'#ffcf4d',3.2,.55));
    g.position.set(tr.x,y,tr.z);g.rotation.y=tr.x*.7;g.visible=!W.treasures.includes(tr.id);group.add(g);
    return{def:tr,root:g,y};
  });
  const collectMeshes=COLLECTIBLES.map(c=>{
    const y=(c.y??yAt(c.x,c.z,c.region))+1.3;
    const m=new THREE.Mesh(new THREE.OctahedronGeometry(.42),
      new THREE.MeshStandardMaterial({color:'#b45cff',emissive:'#b45cff',emissiveIntensity:1.5,flatShading:true}));
    m.scale.y=1.8;m.position.set(c.x,y,c.z);m.visible=!W.collectibles.includes(c.id);group.add(m);
    return{def:c,root:m,y};
  });
  // --- fast travel shrines ---
  const shrines=FAST_TRAVEL_POINTS.map(p=>{
    const y=p.y??yAt(p.x,p.z,p.region),g=new THREE.Group();
    const ring=new THREE.Mesh(new THREE.TorusGeometry(1.7,.14,8,36).rotateX(Math.PI/2),
      new THREE.MeshBasicMaterial({color:new THREE.Color('#7ff6ff').multiplyScalar(1.3)}));
    ring.position.y=.25;g.add(ring);
    for(let i=0;i<4;i++){const a=i/4*6.28,pil=new THREE.Mesh(new THREE.CylinderGeometry(.2,.3,2.6,7),mat('#8d89a0'));
      pil.position.set(Math.cos(a)*1.9,1.3,Math.sin(a)*1.9);pil.castShadow=true;g.add(pil)}
    const orb=new THREE.Mesh(new THREE.OctahedronGeometry(.4),
      new THREE.MeshStandardMaterial({color:'#7ff6ff',emissive:'#35e8ff',emissiveIntensity:1.8,flatShading:true}));
    orb.position.y=2.9;g.add(orb);g.position.set(p.x,y,p.z);group.add(g);
    return{def:p,root:g,orb,y};
  });
  function fastTravel(p){
    if(riding?.mounted){hud.toast('Land and dismount before fast travel',3200,'warning');return}
    const y=(p.y??yAt(p.x,p.z,p.region))+.2;
    move.teleport(p.x,y,p.z);
    dragon.pos.set(p.x+5,yAt(p.x+5,p.z+3,p.region),p.z+3);
    hud.toast('✨ Fast travel: '+p.name,3400);mapEl.hidden=true;mapOpen=false;
    fireEvent('discover:'+p.region);
  }
  function drawMap(){
    const active=QUESTS.filter(q=>questStatus(W,q.id)==='active').sort((a,b)=>(b.story?1:0)-(a.story?1:0));
    mapEl.innerHTML=`<h3>🗺 Dragon Legends</h3><canvas id="mapcv" width="520" height="420"></canvas>
      <div class="actions">${FAST_TRAVEL_POINTS.map(p=>{
        const ok=canFastTravel(W,p.id)||W.unlocked.includes(p.region)||W.regions.includes(p.region);
        return `<button data-ft="${p.id}" ${ok?'':'disabled'}>${ok?'✨':'🔒'} ${p.name}</button>`}).join('')}
      <button data-a="close">Close (N)</button></div>
      <p><small>Discover a region to unlock its shrine. Gold ! = quest · ☠ = story boss · 🥚 = legendary egg · 🚪 = dungeon · 🏰 = landmark · T = tracker.</small></p>`;
    const cv=mapEl.querySelector('#mapcv'),g=cv.getContext('2d');
    const S=v=>260+v*.58,T=v=>210+v*.58;
    g.fillStyle='#173a5e';g.fillRect(0,0,520,420);
    for(const r of REGIONS){
      const known=W.regions.includes(r.id);
      g.beginPath();g.arc(S(r.center[0]),T(r.center[1]),r.id==='sky'?52:74,0,7);
      g.fillStyle=known?(r.color||'#3f9a3c'):'#334';g.globalAlpha=known?.85:.5;g.fill();g.globalAlpha=1;
      g.fillStyle='#fff';g.font='bold 14px Trebuchet MS';g.textAlign='center';
      g.fillText(known?r.name:'???',S(r.center[0]),T(r.center[1]));
    }
    for(const p of FAST_TRAVEL_POINTS){g.fillStyle='#7ff6ff';g.beginPath();g.arc(S(p.x),T(p.z),4,0,7);g.fill()}
    for(const b of STORY_BOSSES||[]){if(W.story.bosses.includes(b.id))continue;
      g.fillStyle=b.final?'#ff3860':'#f0567a';g.font='bold 15px sans-serif';g.fillText('☠',S(b.x),T(b.z))}
    for(const d of LEGENDARIES){if(state.dragons.some(x=>x.legendaryId===d.id))continue;
      g.fillStyle=d.colors.glow;g.font='bold 14px sans-serif';g.fillText('🥚',S(d.eggPos[0]),T(d.eggPos[1]))}
    for(const q of active){const n=NPCS.find(x=>x.questId===q.id);if(n){g.fillStyle='#ffcf4d';g.font='bold 18px sans-serif';g.fillText('!',S(n.x),T(n.z)-8)}}
    g.font='16px sans-serif';for(const d of DUNGEONS)g.fillText('🚪',S(d.x),T(d.z));
    for(const m of world.landmarks||[])g.fillText(m.name==='Purple Gate'?'🟣':'🏰',S(m.x),T(m.z));
    const hp=hero.root.position;g.fillStyle='#fff';g.strokeStyle='#b45cff';g.lineWidth=3;
    g.beginPath();g.arc(S(hp.x),T(hp.z),6,0,7);g.fill();g.stroke();
    mapEl.querySelector('[data-a="close"]').onclick=()=>{mapEl.hidden=true;mapOpen=false};
    mapEl.querySelectorAll('[data-ft]').forEach(b=>b.onclick=()=>{const p=FAST_TRAVEL_POINTS.find(x=>x.id===b.dataset.ft);if(p)fastTravel(p)});
  }
  let currentRegion='emerald',near=null,lastKills=progress.kills,lastBoss=progress.bossDefeated,lastDragons=state.dragons.length;
  addEventListener('keydown',e=>{
    if(e.repeat||e.target?.tagName==='INPUT')return;
    if(e.code==='KeyN'){mapOpen=!mapOpen;mapEl.hidden=!mapOpen;if(mapOpen){document.exitPointerLock();drawMap()}}
    if(e.code==='Escape'){closePanel();mapEl.hidden=true;mapOpen=false}
    if(e.code==='KeyG'&&near&&!riding?.mounted){
      if(near.kind==='npc')talk(near.ref);
      else if(near.kind==='treasure'){const tr=near.ref.def;W.treasures.push(tr.id);near.ref.root.visible=false;eggs.persist();
        grantReward(tr.reward,'💰 Treasure: '+tr.name);fireEvent('treasure:any');fireEvent('collect:'+tr.id)}
      else if(near.kind==='shrine'){unlockLocation(W,near.ref.def.id);eggs.persist();mapOpen=true;mapEl.hidden=false;document.exitPointerLock();drawMap()}
    }
  });
  refreshTracker();autoAcceptStory();
  // V8: hatch + boss events feed quests and cinematics
  eggs.onEvent?.(ev=>{
    fireEvent(ev);
    if(ev.startsWith('hatch:')&&ev!=='hatch:any'){
      const d=LEGENDARIES.find(x=>x.id===ev.slice(6));
      if(d)showCinematic('hatch-'+d.id,d.name.toUpperCase()+' AWAKENS',
        [d.lore,'The '+d.element+' legendary has chosen you, rider. Press E to ride; abilities 1–4 now carry '+d.element.toLowerCase()+' power.']);
    }
  });
  combat.setEventHandler?.(ev=>{
    if(ev.startsWith('boss-start:')){
      const b=(STORY_BOSSES||[]).find(x=>x.id===ev.slice(11));
      if(b)showCinematic('boss-'+b.id,b.name.toUpperCase(),b.intro||['An ancient foe stirs…']);
    }else fireEvent(ev);
  });
  let tick=0;
  return{group,fireEvent,grantReward,refreshTracker,get region(){return currentRegion},
    update(dt,t){
      const p=hero.root.position;
      // NPC idle/walk animation + quest markers
      for(const npc of npcs){
        const d=Math.hypot(p.x-npc.root.position.x,p.z-npc.root.position.z);
        npc.root.visible=d<190;
        if(!npc.root.visible)continue;
        const q=npc.def.questId;
        npc.root.userData.mark.visible=!!q&&questStatus(W,q)==='available';
        if(npc.walk&&d>6){const a=t*.12+npc.phase;
          npc.root.position.x=npc.home.x+Math.cos(a)*4;npc.root.position.z=npc.home.z+Math.sin(a)*4;
          npc.root.position.y=yAt(npc.root.position.x,npc.root.position.z,npc.def.region)+Math.abs(Math.sin(t*5+npc.phase))*.07;
          npc.root.rotation.y=Math.atan2(-Math.sin(a),Math.cos(a));
          npc.root.userData.armL.rotation.x=Math.sin(t*5+npc.phase)*.55;
          npc.root.userData.armR.rotation.x=-Math.sin(t*5+npc.phase)*.55;
        }else{npc.root.rotation.y+=((Math.atan2(p.x-npc.root.position.x,p.z-npc.root.position.z)-npc.root.rotation.y+Math.PI*3)%(Math.PI*2)-Math.PI)*Math.min(1,dt*3);
          npc.root.position.y=npc.home.y+Math.sin(t*2+npc.phase)*.035;
          npc.root.userData.armL.rotation.x=Math.sin(t*1.6+npc.phase)*.12;
          npc.root.userData.armR.rotation.x=-Math.sin(t*1.6+npc.phase)*.12;}
      }
      for(const c of collectMeshes)if(c.root.visible){c.root.rotation.y=t*2.2;c.root.position.y=c.y+Math.sin(t*2+c.def.x)*.18;
        if(Math.hypot(p.x-c.def.x,p.z-c.def.z)<2&&Math.abs(p.y-c.y)<3.4){c.root.visible=false;W.collectibles.push(c.def.id);eggs.persist();
          grantReward({xp:20,crystals:1},'✨ '+c.def.name+' +20 XP');fireEvent('collect:'+c.def.id);fireEvent('collect:any')}}
      for(const s of shrines){s.orb.rotation.y=t*1.8;s.orb.position.y=2.9+Math.sin(t*2+s.def.x)*.15}
      // region discovery (throttled)
      if((tick+=dt)>.3){tick=0;
        const inDungeon=dungeonAt(p.x,p.z);
        if(inDungeon)currentRegion=inDungeon.region;
        const r=inDungeon?null:regionAt(p.x,p.z,p.y);
        if(r&&r.id!==currentRegion){currentRegion=r.id;
          const skyOk=r.id!=='sky'||(world.islands||[]).some(i=>Math.hypot(p.x-i.x,p.z-i.z)<i.r+14);
          if(skyOk&&!W.regions.includes(r.id)){W.regions.push(r.id);unlockLocation(W,r.id);eggs.persist();
            hud.toast('🗺 Region discovered: '+r.name+'  (+50 XP)',4600);combat.grant({xp:50});fireEvent('discover:'+r.id)}
          else hud.toast(r.name,2200);
        }
        if(progress.kills>lastKills){fireEvent('kill:any',progress.kills-lastKills);lastKills=progress.kills}
        if(progress.bossDefeated&&!lastBoss){lastBoss=true;fireEvent('defeat:boss')}
        if(state.dragons.length>lastDragons){lastDragons=state.dragons.length;fireEvent('hatch:any')}
      }
      // nearest interactable
      near=null;let best=5.2;
      const consider=(kind,ref,x,z,y,extra={})=>{const d=Math.hypot(p.x-x,p.z-z);
        if(d<best&&Math.abs(p.y-y)<5){best=d;near={kind,ref,...extra}}};
      if(!riding?.mounted){
        for(const npc of npcs)consider('npc',npc,npc.root.position.x,npc.root.position.z,npc.root.position.y);
        for(const tr of treasureMeshes)if(tr.root.visible)consider('treasure',tr,tr.def.x,tr.def.z,tr.y);
        for(const s of shrines)consider('shrine',s,s.def.x,s.def.z,s.y);
      }
      prompt.hidden=!near||panelOpen||mapOpen||!hud.panel.hidden;
      if(near)prompt.textContent=near.kind==='npc'?`Press G to talk to ${near.ref.def.name}`
        :near.kind==='treasure'?'Press G to open the treasure chest'
        :'Press G to use the fast-travel shrine';
    },
    dispose(){scene.remove(group);prompt.remove();panel.remove();tracker.remove();mapEl.remove();cine.remove()}};
}
