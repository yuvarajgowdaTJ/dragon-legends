export function createHud(){
  const root=document.getElementById('hud');
  root.innerHTML=`<div class="box" id="stats"><b>Level <span id="lv"></span></b> <span id="coins"></span><div id="hpt"></div><div class="bar"><i id="hp"></i></div><div id="xpt"></div><div class="bar"><i id="xp"></i></div></div>
  <div class="box" id="quest"><b>Starlight Seeker</b><div id="qt"></div></div>
  <div class="box" id="toast" role="status" aria-live="polite" hidden></div>
  <div class="box" id="stamina" hidden><b>Dragon stamina</b><div class="bar"><i id="staminabar"></i></div><div id="staminatxt"></div></div>
  <div id="dock"><div class="box" id="help">Click to look. WASD · Shift sprint · Space jump/take off · Q roll/dodge · LMB attack · RMB heavy · 1-4 dragon abilities · F/X/Z/V dragon Follow/Attack/Stay/Return · E mount/egg · G talk/interact/palace board · I inventory · C dragons · N map · M mute</div>
  <div id="buttons"><button data-p="inv">Inventory (I)</button><button data-p="dra">Dragons (C)</button><button id="mapbtn">Map (N)</button></div></div>
  <div class="box" id="panel" hidden></div>`;
  const $=id=>root.querySelector('#'+id);
  const state={hp:100,maxHp:100,level:1,xp:0,xpMax:100,coins:0,crystals:0,total:5,onXp:null};
  const fit=()=>{const r=document.documentElement.style;r.setProperty('--quest',$('quest').offsetHeight+'px');r.setProperty('--stats',$('stats').offsetHeight+'px');r.setProperty('--dock',$('dock').offsetHeight+'px')};
  const watch=new ResizeObserver(fit);watch.observe($('quest'));watch.observe($('stats'));watch.observe($('dock'));fit();
  let open=null,dragonView=null,inventoryView=null;
  function update(){
    $('lv').textContent=state.level;
    $('hpt').textContent=`Health ${Math.round(state.hp)} / ${state.maxHp}`;$('hp').style.width=Math.max(0,state.hp/state.maxHp*100)+'%';$('coins').textContent='🪙 '+state.coins;
    $('xpt').textContent=`XP ${state.xp} / ${state.xpMax}`;$('xp').style.width=Math.min(100,state.xp/state.xpMax*100)+'%';
    $('qt').textContent=state.crystals<state.total?`Find star crystals: ${state.crystals} / ${state.total}`:'Complete. The island glows for you.';
  }
  function toggle(p){
    open=open===p?null:p;$('panel').hidden=!open;
    if(!open)return;
    document.exitPointerLock();
    if(p==='inv'){if(inventoryView)inventoryView($('panel'),()=>{if(open==='inv'){open=null;toggle('inv')}});
      else $('panel').innerHTML=`<h3>Inventory</h3><p>${state.crystals?'Star crystal × '+state.crystals:'Your bag is empty. Look for glowing crystals.'}</p>`}
    else dragonView($('panel'));
    const close=document.createElement('button');close.textContent='Close';close.onclick=()=>toggle(p);$('panel').append(close);
  }
  root.querySelector('#mapbtn').onclick=e=>{e.target.blur();dispatchEvent(new KeyboardEvent('keydown',{code:'KeyN'}))};
  root.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{toggle(b.dataset.p);b.blur()});
  addEventListener('keydown',e=>{if(e.repeat)return;if(e.code==='KeyI')toggle('inv');if(e.code==='KeyC')toggle('dra');if(e.code==='Escape'&&open)toggle(open)});

  // Toasts: short discovery / warning notices near the top of the screen.
  // toast(text, ms=3200, kind?) — kind is 'discovery' (default) or
  // 'warning' and only changes the accent styling. Toasts queue (max 4
  // waiting, duplicates dropped) so a warning never silently replaces a
  // discovery the player has not read yet. Returns true if queued/shown.
  const toastEl=$('toast'),toastQueue=[];
  let toastShowing=null,toastTimer=0;
  function showNextToast(){
    const next=toastQueue.shift();
    if(!next){toastShowing=null;toastEl.hidden=true;toastEl.classList.remove('show');return}
    toastShowing=next;
    toastEl.textContent=next.text;
    toastEl.classList.toggle('toast-warning',next.kind==='warning');
    toastEl.classList.toggle('toast-discovery',next.kind!=='warning');
    toastEl.hidden=false;
    // Next frame so the CSS transition runs from the hidden state.
    requestAnimationFrame(()=>requestAnimationFrame(()=>toastEl.classList.add('show')));
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{
      toastEl.classList.remove('show');
      toastTimer=setTimeout(showNextToast,380); // let the fade-out finish
    },next.ms);
  }
  function toast(text,ms=3200,kind){
    // Also accept toast(text,{ms,kind}) for call-site readability.
    if(ms&&typeof ms==='object'){kind=ms.kind;ms=ms.ms}
    text=String(text??'').trim();if(!text)return false;
    ms=Math.max(800,Math.min(10000,Number.isFinite(ms)?ms:3200));
    kind=kind==='warning'?'warning':'discovery';
    if(toastShowing&&toastShowing.text===text)return false;
    if(toastQueue.some(t=>t.text===text))return false;
    if(toastQueue.length>=4)toastQueue.shift(); // drop the stalest, keep the newest
    toastQueue.push({text,ms,kind});
    if(!toastShowing)showNextToast();
    return true;
  }

  // Stamina: setStamina(v, visible, exhausted=false, low?) — v is 0..100.
  // low defaults to v<30 (the old behaviour); pass it explicitly to drive
  // the low state from flight logic instead. The bar eases via CSS
  // transition; low/exhausted add pulsing classes (see style.css).
  let staminaShown=null,staminaText='';
  function setStamina(v,visible,exhausted=false,low){
    const el=$('stamina');
    if(!visible){
      if(staminaShown!==false){el.hidden=true;el.classList.remove('low','exhausted');staminaShown=false}
      return;
    }
    const value=Math.max(0,Math.min(100,Number.isFinite(v)?v:0));
    const isExhausted=!!exhausted;
    const isLow=!isExhausted&&(low===undefined?value<30:!!low);
    if(staminaShown!==true){el.hidden=false;staminaShown=true}
    $('staminabar').style.width=value+'%';
    el.classList.toggle('exhausted',isExhausted);
    el.classList.toggle('low',isLow);
    const text=isExhausted?'Exhausted — glide and land to recover'
      :isLow?`Low stamina · ${Math.round(value)} / 100`
      :Math.round(value)+' / 100';
    if(text!==staminaText){$('staminatxt').textContent=text;staminaText=text}
  }

  update();
  return{state,update,panel:$('panel'),setDragonView(f){dragonView=f},setInventoryView(f){inventoryView=f},refreshInventory(){if(open==='inv'){open=null;toggle('inv')}},
    setStamina,toast,
    collect(){state.crystals++;if(state.onXp)state.onXp(30);else{state.xp+=30;if(state.xp>=100){state.xp-=100;state.level++;state.hp=state.maxHp}}update()}};
}
