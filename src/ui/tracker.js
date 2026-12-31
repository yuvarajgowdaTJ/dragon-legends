import {DUNGEONS,STORY_BOSSES} from '../adventure/core.js';
import {LEGENDARIES} from '../dragon/legendary.js';
import {FAST_TRAVEL_POINTS} from '../world/regions.js';

// Location tracker (T): pick a place, follow the arrow and distance.
export function createTracker(landmarks=[]){
  const groups=[
    ['🥚 Legendary eggs',LEGENDARIES.map(d=>({name:d.name+' egg',x:d.eggPos[0],z:d.eggPos[1]}))],
    ['🚪 Dungeons',DUNGEONS],['🏰 Palace and landmarks',landmarks],
    ['☠ Bosses',STORY_BOSSES],['✨ Shrines',FAST_TRAVEL_POINTS]];
  const all=groups.flatMap(g=>g[1]);
  const el=(css)=>{const d=document.createElement('div');d.style.cssText='position:fixed;z-index:30;color:#fff;font:14px Trebuchet MS,sans-serif;background:#2b1d55ee;border:2px solid #f0b85a;border-radius:14px;padding:8px 14px;'+css;document.body.append(d);return d};
  const btn=el('right:16px;bottom:70px;cursor:pointer');btn.textContent='🧭 Tracker (T)';
  const hud=el('left:50%;top:14px;transform:translateX(-50%);text-align:center;pointer-events:none');hud.hidden=true;
  const panel=el('left:50%;top:50%;transform:translate(-50%,-50%);max-height:75vh;overflow:auto;width:min(420px,90vw);z-index:40');panel.hidden=true;
  let target=null,pos={x:0,z:0},i=0;
  panel.innerHTML='<b>🧭 Track a location</b> <button data-i="-1">Stop tracking</button>'+groups.map(([title,list])=>
    `<p><b>${title}</b></p>`+list.map(p=>`<button data-i="${i++}" style="margin:2px;padding:5px 9px;cursor:pointer">${p.name} <small></small></button>`).join('')).join('');
  const toggle=(open=panel.hidden)=>{panel.hidden=!open;if(open){document.exitPointerLock();
    panel.querySelectorAll('small').forEach((s,n)=>s.textContent=Math.round(Math.hypot(all[n].x-pos.x,all[n].z-pos.z))+' m')}};
  btn.onclick=()=>{btn.blur?.();toggle()};
  panel.onclick=e=>{const b=e.target.closest('button');if(!b)return;target=all[+b.dataset.i]||null;hud.hidden=!target;toggle(false)};
  addEventListener('keydown',e=>{if(e.repeat||e.target.tagName==='INPUT')return;
    if(e.code==='KeyT')toggle();if(e.code==='Escape')toggle(false)});
  return{update(p,yaw){
    pos=p;if(!target)return;
    const dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
    const turn=Math.atan2(dx*Math.cos(yaw)-dz*Math.sin(yaw),-dx*Math.sin(yaw)-dz*Math.cos(yaw));
    hud.innerHTML=d<10?`📍 ${target.name}: you are here`:
      `<div style="font-size:26px;transform:rotate(${turn}rad)">⬆</div>${target.name} · ${Math.round(d)} m`;
  }};
}
