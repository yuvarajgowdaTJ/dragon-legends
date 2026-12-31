import * as THREE from 'three';
import {EGG_TYPES,createEgg,babyName} from './egg.js';
import {createBabyDragon} from './baby.js';
import {RARITIES,rollRarity,rarityByName} from './rarity.js';
import {createSave,addDragon,setActive as saveSetActive,renameDragon} from './save.js';
import {createHatchAudio} from './hatchaudio.js';
import {heightAt} from '../world/terrain.js';
import {dungeonAt,interiorBounds} from '../dungeon/core.js';
import {LEGENDARIES,legendaryById,ZEPHYRA_ABILITIES,applyDragonXp} from './legendary.js';
// V8: legendary eggs join the same egg/hatch/collection pipeline.
const PATTERN={Fire:'stripes',Ice:'runes',Lightning:'runes',Nature:'spots',Shadow:'swirls'};
const ALL_EGG_TYPES=[...EGG_TYPES,...LEGENDARIES.map(d=>({id:d.eggId,name:d.name+' Egg',
  species:d.species,pattern:PATTERN[d.element]||'runes',shell:d.colors.body,mark:d.colors.accent,
  glow:d.colors.glow,pos:d.eggPos,y:d.eggY,lore:d.lore,legendaryId:d.id}))];
import {glowTexture} from '../world/noise.js';

// V4: eggs, cinematic hatching, rarity, baby companion, collection data,
// localStorage saving. Zephyra (V3.2) is preserved as a collection member.
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function createEggSystem(scene,{hud,dragon,sfx,islands=[],riding=null}){
  const save=createSave(),state=save.load();
  const groundAt=(x,z,y=99)=>{const dg=dungeonAt(x,z);if(dg)return interiorBounds(dg).floorY;
    let g=heightAt(x,z);
    for(const isl of islands)if(Math.hypot(x-isl.x,z-isl.z)<isl.r&&y>isl.topY()-3)g=Math.max(g,isl.topY());
    return g};
  const audio=createHatchAudio();
  if(state.zephyraFriend)dragon.befriend();
  state.zephyraProg=state.zephyraProg&&Number.isFinite(state.zephyraProg.level)?state.zephyraProg:{level:1,xp:0};
  const eggs=ALL_EGG_TYPES.map(type=>{
    const egg=createEgg(type),[x,z]=type.pos;
    egg.root.position.set(x,type.y??heightAt(x,z),z);scene.add(egg.root);
    egg.hatched=state.dragons.some(d=>d.eggId===type.id);
    if(egg.hatched)egg.openShell(1);
    return egg;
  });
  // --- particle pool (hatch magic / rarity burst) ---
  const MAX=320,pos=new Float32Array(MAX*3),col=new Float32Array(MAX*3),
    vel=new Float32Array(MAX*3),life=new Float32Array(MAX),maxLife=new Float32Array(MAX),base=new Float32Array(MAX*3);
  pos.fill(-999);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.BufferAttribute(col,3));
  const points=new THREE.Points(geo,new THREE.PointsMaterial({map:glowTexture(),size:.42,vertexColors:true,
    transparent:true,opacity:.95,depthWrite:false,blending:THREE.AdditiveBlending}));
  points.frustumCulled=false;scene.add(points);
  let head=0;const tmpC=new THREE.Color();
  function spawn(p,hex,spread,up,ttl){
    const i=head;head=(head+1)%MAX;
    const a=Math.random()*6.28,r=Math.random()*spread,o=i*3;
    pos[o]=p.x+Math.cos(a)*r;pos[o+1]=p.y+Math.random()*.6;pos[o+2]=p.z+Math.sin(a)*r;
    vel[o]=Math.cos(a)*r*1.6;vel[o+1]=up*(0.6+Math.random());vel[o+2]=Math.sin(a)*r*1.6;
    life[i]=maxLife[i]=ttl;tmpC.set(hex);base[o]=tmpC.r;base[o+1]=tmpC.g;base[o+2]=tmpC.b;
  }
  function burst(p,hex,n,spread=1.6,up=2.6){
    const count=Math.min(Math.max(0,n|0),160); // bounded: never flood the pool
    for(let i=0;i<count;i++)spawn(p,hex,spread,up,.9+Math.random()*1.1);
  }
  // --- baby companion (one instance, recoloured per active dragon) ---
  const baby=createBabyDragon();baby.root.visible=false;scene.add(baby.root);
  let babyFollow=true,babySpeed=0,chirpT=6,excited=0;
  const activeRecord=()=>state.dragons.find(d=>d.id===state.activeId);
  function syncBaby(placeAt){
    const rec=activeRecord();
    if(!rec||rec.legendaryId){baby.root.visible=false;return}
    baby.setPalette(rec.palette);baby.root.visible=true;
    if(placeAt)baby.root.position.copy(placeAt);
  }
  // --- DOM: prompt, inspect card, reveal banner ---
  const prompt=document.createElement('div');prompt.className='box';prompt.id='eggprompt';prompt.hidden=true;document.body.append(prompt);
  const card=document.createElement('div');card.className='box';card.id='eggcard';card.hidden=true;document.body.append(card);
  const banner=document.createElement('div');banner.className='box';banner.id='reveal';banner.hidden=true;document.body.append(banner);
  let nearEgg=null,inspecting=null,hatch=null,eventCb=null;const changeCbs=[];
  const notifyChange=()=>{for(const f of changeCbs)try{f()}catch(e){console.error('collection change listener',e)}};
  const discovered=id=>state.discovered.includes(id);
  function inspect(egg){
    inspecting=egg;card.hidden=false;document.exitPointerLock();
    const t=egg.type;
    const leg=t.legendaryId?legendaryById(t.legendaryId):null;
    card.innerHTML=`<h3>${t.name}</h3><p class="lore">${t.lore}</p>
      ${leg?`<p>⚜ <b>Legendary ${leg.element} dragon</b> — ${leg.species}. Hatching awakens ${leg.name}, rideable at once.</p>
      <div class="odds"><span style="color:#ffcf4d">● Legendary — guaranteed</span></div>`
      :`<p>Possible species: <b>${t.species}</b> (baby)</p>
      <div class="odds">${RARITIES.map(r=>`<span style="color:${r.color}">● ${r.name} ${r.weight}%</span>`).join('')}</div>`}
      <div class="actions"><button data-a="hatch">✨ Hatch egg</button><button data-a="close">Close</button></div>`;
    card.querySelectorAll('button').forEach(b=>b.onclick=()=>{b.blur();
      if(b.dataset.a==='close'){card.hidden=true;inspecting=null}else startHatch(egg)});
  }
  function startHatch(egg){
    if(hatch||egg.hatched)return;
    card.hidden=true;inspecting=null;
    const leg=egg.type.legendaryId?legendaryById(egg.type.legendaryId):null;
    const rarity=leg?rarityByName('Legendary'):rollRarity();
    hatch={egg,rarity,t:0,startedAt:performance.now(),cracksPlayed:0,revealed:false,
      record:leg?{id:'legend-'+leg.id,name:leg.name,species:leg.species,element:leg.element,
        rarity:'Legendary',age:'Legendary',level:1,xp:0,eggId:egg.type.id,legendaryId:leg.id,
        hatchedAt:Date.now(),palette:{body:leg.colors.body,belly:leg.colors.belly,
        accent:leg.colors.accent,wing:leg.colors.wing}}
      :{id:'d'+Date.now().toString(36),name:babyName(),species:egg.type.species,
        rarity:rarity.name,age:'Baby',level:1,xp:0,eggId:egg.type.id,hatchedAt:Date.now(),
        palette:{body:egg.type.shell,belly:'#fff3d6',accent:rarity.color,wing:egg.type.mark}}};
    audio.play('magic',{gain:.7});
  }
  function finishHatch(){
    if(!hatch)return;
    const{egg,rarity,record}=hatch;hatch=null; // clear first: idempotent, no re-entry
    egg.hatched=true;egg.openShell(1);egg.setGlow(0);egg.body.rotation.z=0;egg.body.position.x=0;
    addDragon(state,record);saveSetActive(state,record.id);
    if(record.legendaryId){ // awakened legendary takes the adult-dragon slot
      dragon.pos.copy(egg.root.position).add(new THREE.Vector3(2.5,0,2.5));
      dragon.pos.y=groundAt(dragon.pos.x,dragon.pos.z,egg.root.position.y+2);
      dragon.setLegendary(legendaryById(record.legendaryId),record);
      baby.root.visible=false;
    }else{
      if(dragon.following)dragon.command('follow');
      babyFollow=true;syncBaby(egg.root.position.clone().add(new THREE.Vector3(0,0,1.2)));
    }
    baby.root.scale.setScalar(1);excited=1;save.persist(state);notifyChange();
    eventCb?.('hatch:'+(record.legendaryId||'any'));eventCb?.('hatch:any');
    banner.innerHTML=`<div class="revealrarity" style="color:${rarity.color}">${rarity.name}</div>
      <h3>${record.name}</h3><p>${record.species} · ${record.age} · Level 1</p>
      <p class="lore">${record.legendaryId?'Press E near '+record.name+' to ride. Abilities 1–4 are now '+record.element+'-charged.':'Rename and switch companions any time in Dragons (C).'}</p>
      <button>Welcome, ${record.name}!</button>`;
    banner.hidden=false;banner.style.borderColor=rarity.color;
    banner.querySelector('button').onclick=e=>{e.target.blur();banner.hidden=true};
    audio.play('reveal',{rate:.85+RARITIES.indexOf(rarity)*.09});
    setTimeout(()=>audio.play('chirp'),450);
  }
  // Safety: click during the cinematic skips to the reveal, so the
  // sequence can never soft-lock the player.
  addEventListener('pointerdown',()=>{if(hatch&&hatch.t>.8)finishHatch()});
  addEventListener('keydown',e=>{
    if(e.repeat||e.target.tagName==='INPUT')return;
    if(e.code==='KeyE'&&nearEgg&&!hatch&&!riding?.mounted){
      if(inspecting){card.hidden=true;inspecting=null}else inspect(nearEgg);
    }
    if(e.code==='KeyF'&&state.activeId!=='zephyra'&&activeRecord())babyFollow=!babyFollow;
    if(e.code==='Escape'){card.hidden=true;inspecting=null;banner.hidden=true}
  });
  function updateHatch(dt){
    const h=hatch,egg=h.egg,p=egg.root.position.clone();p.y+=.9;h.t+=dt;const t=h.t;
    egg.setGlow(Math.min(1,t/1.4)*(t>3.8?Math.max(0,1-(t-3.8)):1));
    if(t<3.8&&Math.random()<.7)spawn(p,h.rarity.color,1.1,1.6,1.1);
    if(t>1.1)egg.setCracks((t-1.1)/2.2);
    const shake=t<1.1?0:Math.min(1,(t-1.1)/2.4);
    egg.body.rotation.z=Math.sin(t*34)*.09*shake;
    egg.body.position.x=Math.sin(t*41)*.05*shake;
    const crackAt=[1.4,2.2,3.0];
    if(h.cracksPlayed<crackAt.length&&t>crackAt[h.cracksPlayed]){h.cracksPlayed++;audio.play('crack',{rate:.9+h.cracksPlayed*.12})}
    if(t>=3.8&&!h.opened){
      h.opened=true;egg.body.rotation.z=0;egg.body.position.x=0;
      burst(p,h.rarity.color,90+RARITIES.indexOf(h.rarity)*36,1.8,3.4);
      audio.play('crack',{rate:.7,gain:1});audio.play('magic');
      syncBabyPreview(h);
    }
    if(h.opened){
      const k=Math.min(1,(t-3.8)/.7);egg.openShell(k);
      const pop=Math.min(1,(t-3.8)/.8),s=pop*(1+Math.sin(pop*Math.PI)*.25);
      baby.root.scale.setScalar(Math.max(.01,s));excited=1;
      if(Math.random()<.5)spawn(p,h.rarity.color,1.3,2.2,1.2);
    }
    if(t>=5.4)finishHatch();
  }
  function syncBabyPreview(h){ // show the newborn during the reveal, before saving
    if(h.record.legendaryId){baby.root.visible=false;return}
    baby.setPalette(h.record.palette);baby.root.visible=true;
    baby.root.position.copy(h.egg.root.position).add(new THREE.Vector3(0,.1,1.1));
    baby.root.scale.setScalar(.01);
  }
  function updateBaby(dt,t,player,motion){
    const rec=activeRecord();if(!rec||rec.legendaryId||hatch)return;
    if(!baby.root.visible)syncBaby(player.clone().add(new THREE.Vector3(2,0,2)));
    const p=baby.root.position,dx=player.x-p.x,dz=player.z-p.z,dist=Math.hypot(dx,dz);
    let target=0;
    if(babyFollow&&dist>2.2)target=Math.min(9,dist*1.8);
    if(dist>34){p.set(player.x+2,groundAt(player.x+2,player.z+2,player.y),player.z+2)} // catch-up teleport
    babySpeed=THREE.MathUtils.damp(babySpeed,target,4,dt);
    if(babySpeed>.15){
      const yaw=Math.atan2(dx,dz),d=wrap(yaw-baby.root.rotation.y);
      baby.root.rotation.y+=d*Math.min(1,dt*6);
      p.x+=Math.sin(baby.root.rotation.y)*babySpeed*dt;
      p.z+=Math.cos(baby.root.rotation.y)*babySpeed*dt;
    }else{ // idle: face the player, react to jumps/rolls
      const d=wrap(Math.atan2(dx,dz)-baby.root.rotation.y);
      baby.root.rotation.y+=d*Math.min(1,dt*3);
    }
    p.y=THREE.MathUtils.damp(p.y,groundAt(p.x,p.z,player.y),12,dt);
    if(motion&&(motion.justJumped||motion.justRolled||motion.landImpact>.4))excited=1;
    excited=Math.max(0,excited-dt*.7);
    chirpT-=dt;
    if(chirpT<0){chirpT=7+Math.random()*9;if(dist<14){audio.play('chirp',{rate:.9+Math.random()*.3,gain:.55});excited=Math.max(excited,.6)}}
    baby.animate(dt,t,{speed:babySpeed,following:babyFollow,excited,lookYaw:0});
  }
  // restore active companion on load
  {const rec=activeRecord();
   if(rec?.legendaryId)dragon.setLegendary(legendaryById(rec.legendaryId),rec);
   else if(rec)syncBaby(new THREE.Vector3(2,heightAt(2,4),4));
   dragon.info.level=rec?.legendaryId?rec.level||1:state.zephyraProg.level;}
  return{
    get state(){return state},persist(){save.persist(state)},
    get nearEgg(){return !!nearEgg&&!hatch&&!riding?.mounted},
    get activeId(){return state.activeId},
    onChange(f){if(typeof f==='function')changeCbs.push(f)},onEvent(f){eventCb=f},
    activeDragonDef(){const rec=activeRecord();
      if(rec?.legendaryId){const d=legendaryById(rec.legendaryId);
        return{id:d.id,name:rec.name,level:rec.level||1,element:d.element,abilities:d.abilities,legendary:true}}
      return{id:'zephyra',name:'Zephyra',level:state.zephyraProg.level,element:'Sky',abilities:ZEPHYRA_ABILITIES}},
    gainDragonXp(amount){const rec=activeRecord();
      const target=rec?.legendaryId?rec:state.zephyraProg;
      const gained=applyDragonXp(target,amount);
      if(gained>0){dragon.info.level=target.level;
        hud.toast('🐲 '+(rec?.legendaryId?rec.name:'Zephyra')+' reached level '+target.level+'!',4200);
        notifyChange()}
      save.persist(state);return gained},
    collection(){
      const list=[{id:'zephyra',name:'Zephyra',species:'Azure Crestwing',element:'Sky',
        rarity:'Legendary',age:'Adult',level:state.zephyraProg.level,xp:state.zephyraProg.xp,rideable:true,
        active:state.activeId==='zephyra',status:state.activeId==='zephyra'?(dragon.friend?dragon.status:'Wild — press E near her'):'In collection'}];
      for(const d of state.dragons)list.push({...d,active:state.activeId===d.id,
        rideable:!!d.legendaryId,
        status:d.legendaryId?(state.activeId===d.id?dragon.status+' · rideable (E)':'In collection · rideable')
          :state.activeId===d.id?(babyFollow?'Following you':'Waiting'):'In collection'});
      return list;
    },
    rename(id,name){if(id==='zephyra')return;renameDragon(state,id,name);save.persist(state);notifyChange()},
    // V9 Stage 9: hatch a reward egg from the inventory into a real baby
    // dragon in the collection (never a duplicate legendary).
    grantRewardEgg(eggDef){
      if(!eggDef?.element)return null;
      const species={Nature:'Verdant Hatchling',Ice:'Frost Hatchling',
        Fire:'Ember Hatchling',Shadow:'Umbral Hatchling',
        Lightning:'Storm Hatchling',Wind:'Cloudancer'}[eggDef.element]||'Reward Hatchling';
      const palette={Nature:{body:'#2e7d32',belly:'#fff3d6',accent:'#8dff9a',wing:'#57a047'},
        Ice:{body:'#bfe8ff',belly:'#ffffff',accent:'#7ff6ff',wing:'#8fc8e8'},
        Fire:{body:'#7a2a1a',belly:'#ffd9a8',accent:'#ff8a3d',wing:'#a83c10'},
        Shadow:{body:'#241438',belly:'#c9b8ff',accent:'#b45cff',wing:'#4a1e7a'},
        Lightning:{body:'#274a94',belly:'#fff3b0',accent:'#ffe14d',wing:'#3a6eb0'},
        Wind:{body:'#a8d8f0',belly:'#ffffff',accent:'#7ff6ff',wing:'#c9ecff'}}[eggDef.element];
      const record={id:'reward-'+Date.now().toString(36)+Math.floor(Math.random()*1e4).toString(36),
        name:babyName(),species,element:eggDef.element,
        rarity:eggDef.rarity||'Epic',age:'Baby',level:1,xp:0,
        eggId:eggDef.id,hatchedAt:Date.now(),palette};
      addDragon(state,record);save.persist(state);notifyChange();
      hud.toast(`🥚✨ ${record.name} the ${species} hatched (${record.rarity})! Find them in Dragons (C).`,5200,'discovery');
      return record;
    },
    setActive(id,placeAt=null){
      if(riding?.mounted){hud.toast('Land and dismount before switching dragons',3200,'warning');return false}
      // Switching never creates/deletes a record: it only re-points
      // activeId and swaps which existing model is embodied in the world.
      saveSetActive(state,id);save.persist(state);
      const rec=activeRecord();
      if(placeAt){dragon.pos.copy(placeAt);dragon.model.root.position.copy(placeAt)}
      if(rec?.legendaryId){baby.root.visible=false;
        dragon.setLegendary(legendaryById(rec.legendaryId),rec)}
      else{dragon.setLegendary(null);dragon.info.level=state.zephyraProg.level;
        if(id==='zephyra')baby.root.visible=false;
        else{if(dragon.following)dragon.command('follow');babyFollow=true;
          syncBaby(placeAt?placeAt.clone().add(new THREE.Vector3(1.6,0,1.6)):undefined)}}
      if(placeAt)dragon.model.root.position.copy(dragon.pos);
      notifyChange();return true;
    },
    update(dt,t,player,motion){
      audio.setMuted(sfx.muted);
      if(dragon.friend&&!state.zephyraFriend){state.zephyraFriend=true;save.persist(state);notifyChange()}
      nearEgg=null;
      for(const egg of eggs){
        const d=Math.hypot(player.x-egg.root.position.x,player.z-egg.root.position.z);
        egg.update(t,d<6);
        if(!egg.hatched&&d<9&&!discovered(egg.type.id)){
          state.discovered.push(egg.type.id);save.persist(state);
          burst(egg.root.position.clone().setY(egg.root.position.y+1),egg.type.glow,26,1.2,2);
        }
        if(!egg.hatched&&d<4.6&&Math.abs(player.y-egg.root.position.y)<4)nearEgg=egg;
      }
      prompt.hidden=(!nearEgg&&!hatch)||!!inspecting||!hud.panel.hidden;
      if(hatch)prompt.textContent='Hatching… click to skip';
      else if(nearEgg)prompt.textContent=`Press E to inspect the ${nearEgg.type.name}`;
      if(hatch){
        // Wall-clock timeout: even at very low FPS the hatch ends.
        if(performance.now()-hatch.startedAt>9000)finishHatch();
        else try{updateHatch(dt)}catch(err){
          console.error('Hatch sequence error, finishing safely',err);finishHatch();
        }
      }
      updateBaby(dt,t,player,motion);
      for(let i=0;i<MAX;i++){if(life[i]<=0)continue;life[i]-=dt;
        if(life[i]<=0){pos[i*3+1]=-999;continue}
        vel[i*3+1]-=1.1*dt;pos[i*3]+=vel[i*3]*dt;pos[i*3+1]+=vel[i*3+1]*dt;pos[i*3+2]+=vel[i*3+2]*dt;
        const f=life[i]/maxLife[i];col.set([base[i*3]*f+.3*(1-f),base[i*3+1]*f+.25*(1-f),base[i*3+2]*f+.4*(1-f)],i*3)}
      geo.attributes.position.needsUpdate=true;geo.attributes.color.needsUpdate=true;
    }};
}
