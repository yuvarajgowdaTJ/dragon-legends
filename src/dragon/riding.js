import * as THREE from 'three';
import {heightAt} from '../world/terrain.js';
import {createFlight,stepFlight,canDismount,FLIGHT} from './flight.js';
import {createFlightAudio} from './flightaudio.js';
import {createFlightFx} from './flightfx.js';
import {applyFlightLegs} from './legpose.js';
import {nearCollidersInto,resolveColliders,colliderDistance} from '../world/collision.js';
const nearScratch=[]; // Stage 12: reused broadphase scratch
import {dungeonAt,interiorBounds,buildLayout} from '../dungeon/core.js';
import {mountedSpace,dungeonSpaceAt} from '../combat/dragon-core.js';

// V5: mounting Zephyra + third-person flight. Pure physics lives in
// flight.js; this module owns input, pose/attachment, animation clip
// selection, collision, camera hand-off, stamina HUD and flight audio.
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const SADDLE=new THREE.Vector3(0,2.58,.28); // Zephyra default; legendaries carry their own

export function createRiding(scene,{dragon,hero,move,view,hud,eggs,world,sfx,fx}){
  const audio=createFlightAudio();
  const flightFx=createFlightFx(scene);
  let discovered=new Set();try{discovered=new Set(JSON.parse(localStorage.getItem('dragonLegendsDiscoveries')||'[]'))}catch(e){}
  const flight=createFlight();
  const keys=new Set();
  const prompt=document.createElement('div');
  prompt.className='box';prompt.id='rideprompt';prompt.hidden=true;document.body.append(prompt);

  let phase='off'; // off | mounting | mounted | dismounting
  let phaseT=0,mountAmt=0,callT=18,wasAirborne=false;
  let phaseDur=.8,arcH=.9,divingClip=false; // V8.2 mount arc + dive clip state
  // V9 Stage 6 mounted combat movement: grounded riding (walk/trot/back/
  // turn), flight only where geometry permits, Q dodge with i-frames.
  let groundSpeed=0,dodgeT=0,dodgeCd=0,dodgeDir={x:0,z:1},spaceInfo={canFly:true,mode:'flying'},narrowToastT=0;
  const layoutCache=new Map();
  const spaceAt=()=>{const dg=dungeonAt(dragon.pos.x,dragon.pos.z);
    if(!dg)return{canFly:true,mode:'flying',reason:'open sky'};
    if(!layoutCache.has(dg.id))layoutCache.set(dg.id,buildLayout(dg));
    return mountedSpace(dungeonSpaceAt(layoutCache.get(dg.id),dragon.pos))};
  const fromPos=new THREE.Vector3(),toPos=new THREE.Vector3();
  const fromYaw={v:0};
  const tmp=new THREE.Vector3(),tmp2=new THREE.Vector3();
  const motion={speed:0,grounded:true,velY:0,sprinting:false,rolling:false,rollT:0,
    turnRate:0,landImpact:0,inWater:false,justJumped:false,justRolled:false,
    slopeX:0,slopeZ:0,mounted:true,mountAmt:0,ridePitch:0,rideRoll:0};

  const groundAt=(x,z,y=99)=>{
    const dg=dungeonAt(x,z);
    if(dg)return interiorBounds(dg).floorY;
    let g=Math.max(heightAt(x,z),.2);
    for(const isl of world.islands||[])
      if(Math.hypot(x-isl.x,z-isl.z)<isl.r&&y>isl.topY()-3)g=Math.max(g,isl.topY());
    return g;
  };
  // V5.1 landing suitability: island pads always landable; elsewhere
  // reject steep slopes and spots inside mountains/trees/buildings.
  const landingEnv=()=>{
    const{x,z,y}=dragon.pos;
    if(dungeonAt(x,z))return{landable:true,groundPitch:0,groundRoll:0}; // flat dungeon floor
    for(const isl of world.islands||[])
      if(Math.hypot(x-isl.x,z-isl.z)<isl.r&&y>isl.topY()-3)
        return{landable:true,groundPitch:0,groundRoll:0};
    const e=2.2,gx=(heightAt(x+e,z)-heightAt(x-e,z))/(2*e),gz=(heightAt(x,z+e)-heightAt(x,z-e))/(2*e);
    const yaw=flight.yaw,fx=Math.sin(yaw),fz=Math.cos(yaw);
    const along=gx*fx+gz*fz,across=gx*fz-gz*fx;
    let landable=Math.hypot(gx,gz)<0.95;
    if(landable)for(const c of nearCollidersInto(world.colliders,x,z,4,nearScratch)){
      if(c.own)continue;
      // segment walls: distance to the wall line, with dragon clearance
      const d=colliderDistance(c,x,z);
      const clear=c.seg?2.4:c.r*0.92;
      if(d<clear&&c.top>y-1&&c.top>heightAt(x,z)+3){landable=false;break}
    }
    return{landable,groundPitch:Math.atan(along),groundRoll:Math.atan(across)};
  };
  const saddleWorld=out=>{
    const sd=dragon.saddle||[0,2.58,.28],sc=dragon.legendary?1:(dragon.model.root.scale.x||1);
    out.set(sd[0]*sc,sd[1]*sc,sd[2]*sc).applyEuler(dragon.model.root.rotation).add(dragon.pos);
    return out;
  };
  const nearZephyra=()=>{
    const p=hero.root.position;
    return Math.hypot(p.x-dragon.pos.x,p.z-dragon.pos.z)<7&&Math.abs(p.y-dragon.pos.y)<4.5;
  };

  function startMount(){
    if(phase!=='off'||!dragon.canMount)return false;
    dragon.befriend();
    phase='mounting';phaseT=0;divingClip=false;
    fromPos.copy(hero.root.position);fromYaw.v=hero.root.rotation.y;
    // Smoother mount: duration/arc scale with how far the rider has to hop.
    const hop=fromPos.distanceTo(saddleWorld(tmp));
    phaseDur=THREE.MathUtils.clamp(.62+hop*.09,.7,1.3);
    arcH=THREE.MathUtils.clamp(.65+hop*.14,.8,1.6);
    move.setSuspended(true);
    dragon.setRidden(true);
    dragon.anim.play('idle',.4);
    audio.play('call',{gain:.7});
    return true;
  }
  function startDismount(){
    if(phase!=='mounted')return false;
    const clearance=dragon.pos.y-groundAt(dragon.pos.x,dragon.pos.z,dragon.pos.y);
    if(!canDismount(flight,clearance)){
      prompt.textContent='Too high / too fast to dismount — slow down and land first (S + Ctrl)';
      prompt.hidden=false;
      return false;
    }
    if(flight.mode!=='mounted'){ // gentle auto-land first
      flight.mode='landing';flight.speed=Math.min(flight.speed,5);flight.vy=-2;
      return false;
    }
    phase='dismounting';phaseT=0;
    fromPos.copy(hero.root.position);fromYaw.v=hero.root.rotation.y;
    const yaw=dragon.model.root.rotation.y;
    // step down on her right side, onto real ground (island pads included)
    toPos.set(dragon.pos.x+Math.cos(yaw)*3.4,0,dragon.pos.z-Math.sin(yaw)*3.4);
    toPos.y=groundAt(toPos.x,toPos.z,dragon.pos.y+2);
    const hop=fromPos.distanceTo(toPos);
    phaseDur=THREE.MathUtils.clamp(.58+hop*.08,.65,1.15);
    arcH=THREE.MathUtils.clamp(.5+hop*.1,.6,1.2);
    divingClip=false;
    audio.play('call',{gain:.45,rate:1.15});
    return true;
  }
  function finishDismount(){
    phase='off';mountAmt=0;
    dragon.setRidden(false);
    move.teleport(toPos.x,toPos.y,toPos.z,dragon.model.root.rotation.y);
    move.setSuspended(false);
    view.setFlight(null);
    hud.setStamina(0,false,false);
    audio.setWind(0);
    hero.root.rotation.set(0,dragon.model.root.rotation.y,0);
  }

  addEventListener('keydown',e=>{
    if(e.target&&e.target.tagName==='INPUT')return;
    keys.add(e.code);
    if(e.repeat)return;
    if(e.code==='Space'&&phase==='mounted')e.preventDefault();
    if(e.code==='KeyQ'&&phase==='mounted'&&dodgeCd<=0){
      dodgeT=.38;dodgeCd=1.15;
      const yaw=flight.yaw,strafe=keys.has('KeyA')?-1:keys.has('KeyD')?1:0;
      dodgeDir=strafe?{x:Math.cos(yaw)*strafe,z:-Math.sin(yaw)*strafe}
        :{x:Math.sin(yaw),z:Math.cos(yaw)};
      fx.burst(dragon.pos.clone().add(new THREE.Vector3(0,1.4,0)),14,2.4,'#a8e8ff',.8);
      return;
    }
    if(e.code!=='KeyE')return;
    if(phase==='mounted')startDismount();
    else if(phase==='off'&&!eggs.nearEgg&&nearZephyra()){
      if(dragon.friend&&dragon.canMount)startMount();
      // not befriended / blocked: dragon UI card handles meet + reason
    }
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',()=>keys.clear());
  const key=(...codes)=>codes.some(c=>keys.has(c));

  function placeHero(dt,t){
    saddleWorld(tmp);
    hero.root.position.copy(tmp);
    const r=dragon.model.root.rotation;
    hero.root.rotation.order='YXZ';
    hero.root.rotation.y=r.y;
    hero.root.rotation.x=r.x;
    hero.root.rotation.z=r.z;
    motion.speed=flight.mode==='mounted'?Math.abs(groundSpeed):flight.speed;motion.mountAmt=mountAmt;
    motion.rolling=dodgeT>0;motion.dodging=dodgeT>0;motion.mountedGround=flight.mode==='mounted';
    motion.ridePitch=flight.pitch;motion.rideRoll=flight.roll;
    motion.grounded=flight.mode==='mounted';
    hero.animate(dt,t,motion);
  }

  function update(dt,t){
    audio.setMuted(sfx.muted);
    const p=hero.root.position;
    // --- prompt ---
    let text='';
    if(phase==='off'&&nearZephyra()&&!eggs.nearEgg&&hud.panel.hidden){
      text=!dragon.friend?`Press E to meet ${dragon.info.name}`
        :dragon.canMount?`Press E to mount ${dragon.info.name}`
        :dragon.mountBlockReason;
    }else if(phase==='mounted'){
      const clearance=dragon.pos.y-groundAt(dragon.pos.x,dragon.pos.z,dragon.pos.y);
      text=flight.mode==='mounted'
        ?(spaceInfo.canFly?'W ride · A/D turn · Shift trot · Space take off · Q dodge · 1-4 abilities · E dismount'
          :'🐉 Too narrow to fly here — W ride on the ground · A/D turn · Q dodge · 1-4 abilities · E dismount')
        :canDismount(flight,clearance)?'E dismount (landing)'
        :'W forward · S slow · A/D turn · Space up · Ctrl down · Shift boost · Q dodge · 1-4 abilities · E land/dismount when low';
      if(flight.exhausted)text=dragon.info.name+' is exhausted — gliding. Steer with A/D, land gently to recover';
      else if(flight.lowStamina&&flight.mode==='flying')text='⚠ Stamina low — glide (release W) or land soon';
    }
    prompt.hidden=!text;if(text)prompt.textContent=text;

    // V5.1 island discoveries (on foot or mounted), saved locally
    for(const d of world.discoveries||[]){
      if(discovered.has(d.name))continue;
      const dp=phase==='off'?p:dragon.pos;
      if(Math.hypot(dp.x-d.x,dp.y-d.y,dp.z-d.z)<d.r){
        discovered.add(d.name);
        try{localStorage.setItem('dragonLegendsDiscoveries',JSON.stringify([...discovered]))}catch(e){}
        hud.toast('Discovered: '+d.name+'  (+25 XP)',4200,'discovery');
        if(hud.state.onXp)hud.state.onXp(25);else{hud.state.xp+=25;if(hud.state.xp>=100){hud.state.xp-=100;hud.state.level++;hud.state.hp=100}}hud.update();
        audio.play('call',{gain:.5,rate:1.3});
      }
    }
    if(phase==='off')return{mounted:false,motion:null};

    if(phase==='mounting'||phase==='dismounting'){
      phaseT+=dt;const k=Math.min(phaseT/phaseDur,1);
      const e=k*k*k*(k*(k*6-15)+10); // smootherstep: gentle ends, no snap
      mountAmt=phase==='mounting'?e:1-e;
      const target=phase==='mounting'?saddleWorld(tmp2):toPos;
      p.lerpVectors(fromPos,target,e);
      p.y+=Math.sin(e*Math.PI)*arcH; // scaled hop arc up / down
      hero.root.rotation.y=fromYaw.v+wrap(dragon.model.root.rotation.y-fromYaw.v)*e;
      motion.mountAmt=mountAmt;motion.speed=0;
      hero.animate(dt,t,motion);
      dragon.update(dt,p,view.yaw);
      if(k>=1){
        if(phase==='mounting'){phase='mounted';flight.mode='mounted';flight.yaw=dragon.model.root.rotation.y;
          view.setFlight({pos:dragon.pos,yaw:flight.yaw,speed:0,airborne:false,pitch:0});}
        else finishDismount();
      }
      return{mounted:true,motion};
    }

    // --- mounted: flight physics drives Zephyra ---
    const input={
      forward:key('KeyW'),back:key('KeyS'),left:key('KeyA'),right:key('KeyD'),
      ascend:key('Space'),descend:key('ControlLeft','ControlRight'),
      boost:key('ShiftLeft','ShiftRight')};
    const ground=groundAt(dragon.pos.x,dragon.pos.z,dragon.pos.y);
    const clearance=dragon.pos.y-ground;
    const dgRide=dungeonAt(dragon.pos.x,dragon.pos.z);
    spaceInfo=spaceAt();
    narrowToastT-=dt;dodgeCd-=dt;dodgeT=Math.max(0,dodgeT-dt);
    const grounded=flight.mode==='mounted';
    if(grounded){
      // Grounded mounted movement: W/S ride, A/D turn, Shift trots.
      // Space (not W) takes off, and only where wings fit.
      if(input.left)flight.yaw+=1.45*dt;
      if(input.right)flight.yaw-=1.45*dt;
      const target=input.forward?(input.boost?9.5:5.6):input.back?-3.2:0;
      groundSpeed=THREE.MathUtils.damp(groundSpeed,target,4.5,dt);
      if(Math.abs(groundSpeed)<.05&&!input.forward&&!input.back)groundSpeed=0;
      if(input.ascend&&!spaceInfo.canFly&&narrowToastT<=0){
        narrowToastT=3.5;
        hud.toast('🐉 '+spaceInfo.reason+'. Find a vaulted chamber to fly.',3200,'warning');
      }
    }else groundSpeed=0;
    if(!grounded&&dgRide&&!spaceInfo.canFly&&flight.mode==='flying'){
      // Flew into a narrow corridor: set down and ride grounded — no
      // squeezing through walls or along ceilings.
      flight.mode='landing';flight.speed=Math.min(flight.speed,6);flight.vy=Math.min(flight.vy,-1.5);
      if(narrowToastT<=0){narrowToastT=3.5;
        hud.toast('🐉 Too narrow to fly — landing to ride on the ground.',3000,'warning')}
    }
    const flightInput=grounded
      ?{...input,forward:false,back:false,left:false,right:false,
        ascend:input.ascend&&spaceInfo.canFly,boost:false}
      :input;
    stepFlight(flight,flightInput,dt,{clearance,...landingEnv(),
      ...(dgRide?{ceiling:interiorBounds(dgRide).ceilingY-3.2}:{})});
    if(flight.mode==='mounted')flight.speed=Math.abs(groundSpeed);
    for(const ev of flight.events||[]){
      if(ev==='takeoff'){dragon.anim.play('takeoff',.25);audio.play('takeoff');
        fx.burst(dragon.pos,26,3,'#e2d3ac',1.6);}
      if(ev==='landed'){dragon.anim.play('land',.2);audio.play('landing');
        fx.burst(dragon.pos,18+flight.landImpact*26,3.4,'#e2d3ac',1.8);
        if(flight.landImpact>.45)sfx.land(flight.landImpact);}
      if(ev==='exhausted'){audio.play('call',{gain:.8,rate:.82});hud.toast(dragon.info.name+' is exhausted — cinematic glide. Land to recover.',4200,'warning');}
      if(ev==='lowStamina'){audio.play('call',{gain:.55,rate:.9});hud.toast('⚠ '+dragon.info.name+'\'s stamina is low — glide or land soon',3600,'warning');}
      if(ev==='blockedLanding')hud.toast('No safe landing there — find flat ground or a landing pad',3200,'warning');
    }
    // integrate position
    const yaw=flight.yaw;
    const rideSpeed=flight.mode==='mounted'?groundSpeed:flight.speed;
    dragon.pos.x+=Math.sin(yaw)*rideSpeed*dt;
    dragon.pos.z+=Math.cos(yaw)*rideSpeed*dt;
    if(dodgeT>0){const burst=15*(dodgeT/.38);
      dragon.pos.x+=dodgeDir.x*burst*dt;dragon.pos.z+=dodgeDir.z*burst*dt}
    dragon.pos.y+=flight.vy*dt;
    if(!dgRide){
      const r=Math.hypot(dragon.pos.x,dragon.pos.z);
      if(r>405){dragon.pos.x*=405/r;dragon.pos.z*=405/r} // soft world boundary
    }
    dragon.pos.y=Math.min(dragon.pos.y,
      dgRide?interiorBounds(dgRide).ceilingY-3.2:FLIGHT.ceiling);
    const g2=groundAt(dragon.pos.x,dragon.pos.z,dragon.pos.y);
    if(dragon.pos.y<g2)dragon.pos.y=g2;
    // obstacle collision while low (mountains, cliff, trees, palace
    // walls/gate): slide around/along instead of clipping through
    resolveColliders(dragon.pos,1.2,
        nearCollidersInto(world.colliders,dragon.pos.x,dragon.pos.z,3.6,nearScratch),
        dragon.pos.y,null,{skipOwn:true});
    // pose: heading, pitch (nose up = negative X), bank into turns
    const root=dragon.model.root;root.rotation.order='YXZ';
    root.rotation.y=yaw;
    root.rotation.x=THREE.MathUtils.damp(root.rotation.x,-flight.pitch,5,dt);
    root.rotation.z=THREE.MathUtils.damp(root.rotation.z,flight.roll+(dodgeT>0?Math.sin((1-dodgeT/.38)*Math.PI)*.85:0),dodgeT>0?14:5,dt);
    // animation clip by flight state; flap synced to speed via timeScale
    const hovering=flight.mode==='flying'&&flight.speed<8.5&&Math.abs(flight.vy)<2.5&&(input.ascend||input.back);
    // V8.2 dive clip: strongly descending at speed, with hysteresis so it
    // doesn't flicker at the threshold.
    if(flight.mode!=='flying')divingClip=false;
    else if(!divingClip&&flight.vy<-5.5&&flight.speed>20)divingClip=true;
    else if(divingClip&&(flight.vy>-3||flight.speed<16))divingClip=false;
    const clip=flight.mode==='mounted'?(Math.abs(groundSpeed)>4.2?'run':Math.abs(groundSpeed)>.35?'walk':'idle')
      :flight.mode==='takeoff'?'takeoff'
      :flight.mode==='landing'?'land'
      :hovering&&dragon.anim.actions.hover?'hover'
      :divingClip&&dragon.anim.actions.dive?'dive'
      :flight.gliding?'glide':'fly';
    // V6: a combat ability clip owns Zephyra until it finishes
    if(dragon.abilityT>0){/* keep ability clip */}
    else if(!(clip==='land'&&dragon.anim.current==='land'))dragon.anim.play(clip,clip==='glide'||clip==='fly'?.6:.3);
    // Flap timeScale from flight.flapRate: slow flight beats slower, boost
    // beats stronger; glide is deliberately reduced, dive mostly holds.
    if(dragon.anim.actions.fly)dragon.anim.actions.fly.timeScale=
      THREE.MathUtils.clamp(.42+flight.flapRate*.78,.5,2.1);
    if(dragon.anim.actions.glide)dragon.anim.actions.glide.timeScale=
      THREE.MathUtils.clamp(.32+flight.flapRate*.55,.35,.9);
    if(dragon.anim.actions.hover)dragon.anim.actions.hover.timeScale=
      THREE.MathUtils.clamp(.35+flight.flapRate*.8,.6,1.4);
    if(dragon.anim.actions.dive)dragon.anim.actions.dive.timeScale=
      THREE.MathUtils.clamp(.6+flight.speed*.012,.75,1.15);
    dragon.update(dt,p,view.yaw); // mixer + breathing/blink only while ridden
    // V5.1 procedural overlay: asymmetric wings in turns (inside wing
    // tucks, outside wing spreads), wing span by wingOpen, legs reaching
    // for the ground on final approach.
    {
      const b=dragon.model.bones,turn=flight.turn||0;
      for(const[n,side]of[['L',1],['R',-1]]){
        const inside=turn*side; // >0 when this is the inside of the turn
        if(b['wa'+n]){b['wa'+n].rotation.z+=side*inside*.22;b['wa'+n].rotation.y+=side*Math.max(0,inside)*.35;
          if(!dragon.legendary)b['wa'+n].scale.setScalar(.78+.22*(flight.wingOpen??1));}
        if(b['wb'+n])b['wb'+n].rotation.z+=side*inside*.3;
        if(b['wc'+n])b['wc'+n].rotation.z+=side*inside*.22;
        for(let i=0;i<4;i++)if(b['f'+i+n])b['f'+i+n].rotation.z+=side*inside*(.1+i*.05);
      }
      // V8.2 tail balance: tail yaws opposite the turn as a counterweight,
      // growing toward the tip; head/neck orient into the turn.
      if(flight.mode==='flying'||flight.mode==='takeoff'){
        for(let i=0;i<6;i++)if(b['tail'+i]){
          b['tail'+i].rotation.y+=-turn*(.1+i*.045);
          b['tail'+i].rotation.x+=Math.abs(turn)*.02;
        }
        // Head into the turn, small and hard-clamped absolute offsets.
        // (Unclamped += on the look bone was part of the head-spin bug:
        // Zephyra's clips never reset that bone, so nothing bounded it.)
        const cl=(v,lim)=>Math.max(-lim,Math.min(lim,v));
        if(b.look){b.look.rotation.y=cl(b.look.rotation.y+turn*.2,.42);
          b.look.rotation.z=cl(b.look.rotation.z-turn*.12,.28);
          b.look.rotation.x=cl(b.look.rotation.x,-.35,.35)}
        if(b.neck1)b.neck1.rotation.y=cl(b.neck1.rotation.y+turn*.07,.45);
        if(b.neck2)b.neck2.rotation.y=cl(b.neck2.rotation.y+turn*.05,.4);
        if(b.head)b.head.rotation.y=cl(b.head.rotation.y+turn*.05,.45);
      }
      // Legs tucked/streamlined for the whole flight, reaching only on
      // final approach or in a hover. Absolute pose (not +=), so no
      // accumulation and no spinning leg joints through turns — and it
      // overrides ability clips, whose legs sit at standing rest pose.
      if(flight.mode==='flying'){
        const reach=Math.max(THREE.MathUtils.clamp(1-clearance/5,0,1),hovering?.72:0);
        applyFlightLegs(b,reach,Math.sin(t*2.2)*.02);
      }
    }
    placeHero(dt,t);
    const dive=THREE.MathUtils.clamp((-flight.vy-3)/8,0,1);
    view.setFlight({pos:dragon.pos,yaw,speed:flight.speed,
      airborne:flight.mode!=='mounted',pitch:flight.pitch,roll:flight.roll,
      accel:flight.accel||0,dive,gliding:flight.gliding});
    hud.setStamina(flight.stamina,true,flight.exhausted,flight.lowStamina);
    audio.update({speed:flight.speed,airborne:flight.mode!=='mounted',
      flapPhase:flight.flapPhase,flapAmp:flight.flapAmp,dive,gliding:flight.gliding});
    flightFx.update(dt,t,{pos:dragon.pos,yaw,speed:flight.speed,
      airborne:flight.mode!=='mounted',gliding:flight.gliding,dive,wingOpen:flight.wingOpen,
      // Elemental trails: legendary glow colour, Zephyra azure.
      color:dragon.legendary?.colors?.glow||'#7fd4ff',
      element:dragon.info.element||'Sky'});
    callT-=dt;
    if(callT<0){callT=22+Math.random()*20;if(flight.mode==='flying')audio.play('call',{gain:.4,rate:.95+Math.random()*.15})}
    wasAirborne=flight.mode!=='mounted';
    return{mounted:true,motion};
  }

  return{update,startMount,startDismount,
    get mounted(){return phase!=='off'},
    get phase(){return phase},
    get flight(){return flight},
    get groundSpeed(){return groundSpeed},
    get dodging(){return dodgeT>0},
    get space(){return spaceInfo},
    get mountedMode(){return phase==='off'?'off':flight.mode==='mounted'?'ground':'flying'}};
}
