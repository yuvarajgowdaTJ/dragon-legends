import * as THREE from 'three';
import {createDragonModel} from '../dragon/model.js';
import {createAnimator} from '../dragon/brain.js';
import {createBabyDragon} from '../dragon/baby.js';
import {rarityByName} from '../dragon/rarity.js';
import {legendaryById,createLegendaryModel,createLegendaryAnimator} from '../dragon/legendary.js';

// Zephyra card (V3.2, preserved) + V4 collection: every dragon with name,
// species, rarity, age, level, active status, live 3D preview, renaming
// and active-companion switching.
export function createDragonUI(dragon,hud,voice,eggs,riding=null){
  const prompt=document.createElement('div');prompt.className='box';prompt.id='prompt';prompt.hidden=true;document.body.append(prompt);
  const card=document.createElement('div');card.className='box';card.id='dragon';card.hidden=true;document.body.append(card);
  let near=false,preview=null,shown='',selected='zephyra';
  function render(){
    const i=dragon.info,key=i.name+dragon.status+dragon.following+dragon.canMount;if(key===shown)return;shown=key;
    card.innerHTML=`<h3>${i.name}</h3><p>${i.species}<br><b class="rarity">${i.rarity}</b>, level ${i.level}<br>Status: ${dragon.status}</p>
      <p class="lore">${i.lore||''}</p>
      <div class="actions"><button data-c="ride">Ride ${i.name} (E)</button> <button data-c="follow">${dragon.following?'Stop following':'Follow me'} (F)</button> <button data-c="roar">Roar</button> <button data-c="fly">Fly</button> <button data-c="sleep">Rest</button> <button data-c="close">Close</button></div>
      ${dragon.canMount?'':'<p class="lore">'+dragon.mountBlockReason+'</p>'}
      <label>Roar volume <input type="range" min="0" max="1" step=".05" value="${voice.volume}"></label>${voice.failed?'<p>The roar sound could not load.</p>':''}`;
    card.querySelector('input').oninput=e=>voice.setVolume(+e.target.value);
    card.querySelectorAll('button').forEach(b=>b.onclick=()=>{b.blur();
      if(b.dataset.c==='close')card.hidden=true;
      else if(b.dataset.c==='ride'){card.hidden=true;riding?.startMount()}
      else dragon.command(b.dataset.c)});
  }
  function makePreview(){
    const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setSize(268,180);
    const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(35,268/180,.1,100),clock=new THREE.Clock();
    const adult=createDragonModel(),anim=createAnimator(adult);anim.play('idle');
    const baby=createBabyDragon();baby.root.position.y=.2;
    const legends=new Map();let legend=null;
    const sun=new THREE.DirectionalLight('#ffe0b0',2.5);sun.position.set(4,6,5);
    scene.add(adult.root,baby.root,sun,new THREE.HemisphereLight('#cfe0ff','#604a70',1.6));
    let running=false,mode='adult',t=0;
    const frame=()=>{
      if(!renderer.domElement.isConnected||hud.panel.hidden){running=false;return}
      const dt=Math.min(clock.getDelta(),.05);t+=dt;
      adult.root.visible=mode==='adult';baby.root.visible=mode==='baby';
      for(const l of legends.values())l.model.root.visible=mode==='legend'&&l===legend;
      if(mode==='legend'&&legend){legend.anim.mixer.update(dt);legend.model.root.rotation.y+=.006;
        cam.position.set(11,5.5,12);cam.lookAt(0,2.2,-.6)}
      else if(mode==='adult'){anim.mixer.update(dt);adult.root.rotation.y+=.006;cam.position.set(10,5,11);cam.lookAt(0,2,-.6)}
      else{baby.animate(dt,t,{speed:0,following:false,excited:.35,lookYaw:0});
        baby.root.rotation.y+=.01;cam.position.set(2.6,1.7,3.4);cam.lookAt(0,.65,0)}
      renderer.render(scene,cam);requestAnimationFrame(frame)};
    return{canvas:renderer.domElement,
      show(entry){
        if(entry.legendaryId){mode='legend';
          if(!legends.has(entry.legendaryId)){const def=legendaryById(entry.legendaryId);
            const model=createLegendaryModel(def),a=createLegendaryAnimator(model,def);
            a.play('idle');scene.add(model.root);legends.set(entry.legendaryId,{model,anim:a})}
          legend=legends.get(entry.legendaryId);return}
        mode=entry.id==='zephyra'?'adult':'baby';
        if(mode==='baby'&&entry.palette)baby.setPalette(entry.palette)},
      start(){if(!running){running=true;clock.getDelta();requestAnimationFrame(frame)}}};
  }
  function renderCollection(panel){
    const list=eggs.collection();
    const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
    if(!list.some(d=>d.id===selected))selected=list[0].id;
    const entry=list.find(d=>d.id===selected),rar=rarityByName(entry.rarity);
    panel.innerHTML=`<h3>Dragon collection</h3>
      <div class="collist">${list.map(d=>`<button data-id="${d.id}" class="${d.id===selected?'sel':''}">
        ${d.active?'★ ':''}${esc(d.name)} <span style="color:${rarityByName(d.rarity)?.color||'#ffcf4d'}">${d.rarity}</span></button>`).join('')}</div>
      <div class="preview"></div>
      <p><b>${esc(entry.name)}</b><br>${entry.species}<br>
      <b style="color:${rar?.color||'#ffcf4d'}">${entry.rarity}</b>${entry.element?' · '+entry.element:''} · ${entry.age} · Level ${entry.level}${entry.xp!==undefined?' · '+entry.xp+' XP':''}${entry.rideable?' · 🐲 Rideable':''}<br>
      ${entry.active?'★ Active companion':'Inactive'} · ${entry.status}</p>
      ${entry.id!=='zephyra'?`<div class="rename"><input maxlength="16" value="${esc(entry.name)}" aria-label="Dragon name">
        <button data-a="rename">Rename</button></div>`:''}
      <div class="actions">
        ${entry.active?'':`<button data-a="active">Make active companion</button>`}
        ${entry.active&&entry.rideable?`<button data-a="ride">Ride ${esc(entry.name)}</button>`:''}
        <button data-a="close">Close</button></div>
      <p class="lore">Find glowing eggs while exploring — press E to inspect and hatch.</p>`;
    preview??=makePreview();panel.querySelector('.preview').append(preview.canvas);
    preview.show(entry);preview.start();
    // typing a name must not trigger game hotkeys (Esc still passes through)
    const nameBox=panel.querySelector('.rename input');
    if(nameBox)nameBox.onkeydown=e=>{if(e.code!=='Escape')e.stopPropagation()};
    panel.querySelectorAll('.collist button').forEach(b=>b.onclick=()=>{selected=b.dataset.id;renderCollection(panel)});
    panel.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>{
      if(b.dataset.a==='rename'){const v=panel.querySelector('.rename input').value.trim();
        if(v)eggs.rename(entry.id,v)}
      if(b.dataset.a==='active')eggs.setActive(entry.id);
      if(b.dataset.a==='ride'){dispatchEvent(new KeyboardEvent('keydown',{code:'KeyC'}));riding?.startMount();return}
      if(b.dataset.a==='close'){dispatchEvent(new KeyboardEvent('keydown',{code:'KeyC'}));return}
      renderCollection(panel);
    });
  }
  hud.setDragonView(panel=>renderCollection(panel));
  eggs.onChange(()=>{if(!hud.panel.hidden)renderCollection(hud.panel)});
  addEventListener('keydown',e=>{
    if(e.repeat||e.target.tagName==='INPUT')return;
    // V5: E mounts when befriended+calm (riding module); card only for first meet / blocked
    if(e.code==='KeyE'&&!eggs.nearEgg&&!riding?.mounted){
      if(!card.hidden)card.hidden=true;
      else if(near&&(!dragon.friend||!dragon.canMount)){dragon.befriend();shown='';card.hidden=false;document.exitPointerLock()}
    }
    // V9: F/X/Z/V dragon commands live in combat.js (command bar).
    if(e.code==='Escape')card.hidden=true;
  });
  return player=>{
    near=Math.hypot(player.x-dragon.pos.x,player.z-dragon.pos.z)<6&&Math.abs(player.y-dragon.pos.y)<4;
    prompt.hidden=true; // V5: riding module owns the Zephyra prompt
    if(!card.hidden)render();
  };
}
