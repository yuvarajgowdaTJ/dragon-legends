import {stepMixer} from './mixerstep.js';
import * as THREE from 'three';
import {createDragonModel} from './model.js';
import {createLegendaryModel,createLegendaryAnimator} from './legendary.js';
import {createClips,SPEED,ZEPHYRA_PERSONALITY,abilityPhase,ANIM_MODES} from './anims.js';
import {applyFlightLegs} from './legpose.js';
import {desiredHeadYaw,stepHeadYaw,clampHeadPitch,clampHeadTilt,distributeHeadYaw} from './headpose.js';
import {heightAt,riverX} from '../world/terrain.js';
import {nearCollidersInto,resolveColliders} from '../world/collision.js';
import {dungeonAt,interiorBounds} from '../dungeon/core.js';
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)),ONCE=['roar','land','takeoff','breath','wingblast','shield','stretch'];

export function createAnimator(model){
  const mixer=new THREE.AnimationMixer(model.root),actions={};
  for(const c of createClips(model.bones.hips.position.clone())){
    const a=actions[c.name]=mixer.clipAction(c);
    if(ONCE.includes(c.name)){a.setLoop(THREE.LoopOnce);a.clampWhenFinished=true}
  }
  let current;
  return{mixer,actions,get current(){return current},
    // V8.2 additive API, mirroring the legendary animator.
    modes:ANIM_MODES,personality:ZEPHYRA_PERSONALITY,
    get chargePhase(){const a=actions[current];
      return abilityPhase(current,a?a.time/(a.getClip().duration||1):0)},
    play(name,fade=.45){
    if(name===current)return;
    const next=actions[name];
    // One-shot clips restart; looping clips keep their phase so returning
    // to fly/glide/hover after an ability resumes the wingbeat where it
    // left off instead of snapping back to frame 0.
    if(ONCE.includes(name))next.reset();
    else{next.enabled=true;next.paused=false}
    next.setEffectiveWeight(1).play();
    if(current)actions[current].crossFadeTo(next,fade,false);
    current=name;
  }};
}

const nearScratch=[];
export function createDragon(scene,colliders){
  // V8: the adult-dragon slot. Zephyra is the default form; a hatched
  // legendary swaps model+animator in place (same pos/brain/riding), so
  // every legendary is rideable through the existing flight system.
  const zephyraModel=createDragonModel(),zephyraAnim=createAnimator(zephyraModel);
  let model=zephyraModel,anim=zephyraAnim,b=model.bones,legendaryDef=null;
  const legendCache=new Map();
  const pos=new THREE.Vector3(-4,0,9);
  const info={name:'Zephyra',species:'Azure Crestwing',rarity:'Legendary',level:1,
    lore:'A sky-blue guardian of the island. Curious, proud and fond of naps.'};
  // head, body and tail circles so the player can't walk into any of her
  const body=[[2.7,1],[0,1.5],[-2.4,1]].map(([off,r])=>({off,r,x:0,z:0,top:-99,thin:true,own:true}));
  let side=1,moving=false,abilityT=0;
  pos.set(-4,heightAt(-4,9),9);model.root.position.copy(pos);scene.add(model.root);
  const goal=pos.clone();
  let friend=false,follow=false,action=null,actionT=0,state='idle',timer=3,alt=0,landing=0,stuck=0,flightT=0,time=0,noticed=false,blink=2,pace=0,voice=null,ridden=false;
  // V8.2 personality behaviour state: threat tracking, rest/stretch idle
  // modes, sharp-turn detection, mounted look-back, smoothed look bone.
  let threat=null,threatAmt=0,idleMode='idle',idleModeT=0,idleStillT=0,turnDelta=0;
  let assist=null; // V9 Stage 6: combat-assist movement override {x,z,speed,faceYaw,until}
  let lookBackT=7+Math.random()*6,lookBack=0;
  const lookSmooth={x:0,y:0,z:0};
  const personality=()=>legendaryDef?.anim??ZEPHYRA_PERSONALITY;
  anim.play('idle');

  function ability(name){ // V6: combat ability clip (ground or ridden)
    if(actionsHas(name)){anim.play(name,.18);
      abilityT=anim.actions[name].getClip?.().duration??1.45}
  }
  function setLegendary(def,record=null){
    const id=def?.id??null;
    if((legendaryDef?.id??null)===id){if(record)info.level=record.level||1;return}
    const yaw=model.root.rotation.y;
    scene.remove(model.root);
    if(def){
      if(!legendCache.has(id)){
        const m=createLegendaryModel(def);
        legendCache.set(id,{model:m,anim:createLegendaryAnimator(m,def)});
      }
      ({model,anim}=legendCache.get(id));legendaryDef=def;friend=true;
      Object.assign(info,{name:record?.name||def.name,species:def.species,
        rarity:'Legendary',level:record?.level||1,lore:def.lore,element:def.element});
    }else{
      model=zephyraModel;anim=zephyraAnim;legendaryDef=null;
      Object.assign(info,{name:'Zephyra',species:'Azure Crestwing',rarity:'Legendary',
        lore:'A sky-blue guardian of the island. Curious, proud and fond of naps.',element:null});
    }
    b=model.bones;idleMode='idle';idleModeT=0;idleStillT=0;
    model.root.position.copy(pos);model.root.rotation.set(0,yaw,0);
    model.root.scale.setScalar(1); // legendary scale is baked into its model
    scene.add(model.root);anim.play('idle',.3);abilityT=0;
  }
  function actionsHas(n){return !!anim.actions[n]}
  // V8.2: combat/AI can point the dragon at a threat (world pos) or clear
  // it with null. Reaction is an overlay: head/neck orient toward it, jaw
  // opens, wings half-open when it is near. Movement/AI are untouched.
  function setThreat(posOrNull){
    if(!posOrNull||!Number.isFinite(posOrNull.x)||!Number.isFinite(posOrNull.z)){threat=null;return null}
    threat={x:posOrNull.x,y:Number.isFinite(posOrNull.y)?posOrNull.y:pos.y,z:posOrNull.z};
    return threat;
  }
  // Layered on top of the clips every frame (after mixer.update, which
  // resets bone rotations): personality breathing/blinking, look-at-player
  // with curious head tilt, threat reaction, mounted look-back, jaw micro.
  function applyOverlays(dt,clip,dist,dx,dz){
    const P=personality(),yaw=model.root.rotation.y;
    const slow=clip==='sleep'||clip==='rest';
    const br=Math.sin(time*2.2*P.breathRate*(slow?.55:1));
    b.chest.scale.setScalar(1+br*(slow?.022:.016)/(0.6+P.breathRate*.4));
    if((blink-=dt)<-.14)blink=(2+Math.random()*4)/Math.max(.2,P.blinkRate);
    const shut=clip==='sleep'||blink<0;
    for(const[lid,sg]of[[b.lidL,1],[b.lidR,-1]])if(lid)lid.rotation.z=sg*(shut?-1.57:THREE.MathUtils.damp(-lid.rotation.z*sg,-.95,18,dt)*-1);
    // Base look: idle/rest/stretch dragons watch a nearby player, with a
    // periodic curious head tilt. Total overlay yaw is capped per context
    // and fades out when the target is behind her — she never twists her
    // head round to track something behind (the V8.2 head-spin bug: in
    // mounted flight near a boss the threat bearing flipped sides and
    // the head swung through ~100 degrees each way).
    const airborne=['fly','glide','hover','dive','takeoff','land'].includes(clip);
    const context=airborne?'airborne':ridden?'mountedGround'
      :['idle','rest','stretch','sleep'].includes(clip)?'idle':'moving';
    let lookYaw=Math.sin(time*.7)*.12*P.idleEnergy,lookPitch=0,tilt=0;
    if(!ridden&&!airborne&&(clip==='idle'||clip==='rest'||clip==='stretch')&&dist<12){
      lookYaw=desiredHeadYaw(Math.atan2(dx,dz)-yaw,'idle');
      const near=THREE.MathUtils.clamp(1-dist/14,0,1);
      tilt=P.headTilt*near*Math.max(0,Math.sin(time*.5+1.2))**2*(Math.sin(time*.23)>0?1:-1);
    }
    // Mounted reaction: occasionally glance back at the rider, only while
    // settled on the ground, and only a gentle 0.55 rad — never in flight.
    if(ridden&&clip==='idle'){
      if(lookBack>0){lookBack-=dt;
        const env=Math.sin(Math.PI*THREE.MathUtils.clamp(1-lookBack/1.7,0,1));
        lookYaw=.55*env;tilt=P.headTilt*.7*env;lookPitch=-.08*env;
      }else if((lookBackT-=dt)<=0){lookBack=1.7;lookBackT=9+Math.random()*7}
    }else lookBack=0;
    // Threat reaction: grounded only. In flight the head stays into the
    // flight direction (riding.js adds a small clamped turn lean).
    const targetAmt=threat&&!airborne&&clip!=='sleep'?THREE.MathUtils.clamp(1-(Math.hypot(threat.x-pos.x,threat.z-pos.z)-6)/22,0,1):0;
    threatAmt=THREE.MathUtils.damp(threatAmt,targetAmt,5,dt);
    if(threat&&threatAmt>.02&&!airborne){
      const tx=threat.x-pos.x,tz=threat.z-pos.z,td=Math.hypot(tx,tz)||.01;
      const threatYaw=desiredHeadYaw(Math.atan2(tx,tz)-yaw,'threat');
      lookYaw=lookYaw*(1-threatAmt)+threatYaw*threatAmt;
      lookPitch=THREE.MathUtils.clamp(-Math.atan2(threat.y-(pos.y+3),td),-.35,.35)*threatAmt;
      tilt*=(1-threatAmt);
      if(b.jaw&&abilityT<=0)b.jaw.rotation.x=Math.min(1.05,
        b.jaw.rotation.x+threatAmt*(.18+P.jawAmp));
      // Wings half-open in warning when grounded and not mid-ability.
      if(alt<.3&&abilityT<=0&&['idle','rest','turn','walk'].includes(clip))
        for(const[n,sg]of[['L',1],['R',-1]]){
          if(b['wa'+n]){b['wa'+n].rotation.z+=sg*threatAmt*.38;b['wa'+n].rotation.y-=sg*threatAmt*.55}
          if(b['wb'+n])b['wb'+n].rotation.y+=sg*threatAmt*.8;
          if(b['wc'+n])b['wc'+n].rotation.y-=sg*threatAmt*.6;
        }
    }
    // Rate-limited, shortest-path, hard-clamped: no snap, no accumulation,
    // no continuous spin however the target bearing moves.
    lookSmooth.y=stepHeadYaw(lookSmooth.y,lookYaw,dt,context,airborne?2.2:1.5);
    lookSmooth.x=clampHeadPitch(THREE.MathUtils.damp(lookSmooth.x,lookPitch,5,dt));
    lookSmooth.z=clampHeadTilt(THREE.MathUtils.damp(lookSmooth.z,tilt,4,dt));
    const distYaw=distributeHeadYaw(lookSmooth.y);
    if(b.neck1)b.neck1.rotation.y+=distYaw.neck1;
    if(b.neck2)b.neck2.rotation.y+=distYaw.neck2;
    if(b.look)b.look.rotation.set(lookSmooth.x,distYaw.look,lookSmooth.z);
    // Jaw micro-movement while idling/resting (clips already add some).
    if(b.jaw&&(clip==='idle'||clip==='rest')&&abilityT<=0)
      b.jaw.rotation.x+=Math.max(0,Math.sin(time*.9+2))**6*P.jawAmp*.7;
  }
  function command(c){
    if(c==='follow'){friend=true;follow=!follow;action=null;state='idle';timer=2;idleMode='idle';idleStillT=0}
    else if(c==='follow-on'){friend=true;follow=true;action=null;state='idle';timer=2;idleMode='idle';idleStillT=0}
    else if(c==='follow-off'){follow=false;action=null;state='idle';timer=2;idleMode='idle'}
    else if(alt<.1&&!(c==='roar'&&action==='roar')){action=c;actionT=c==='roar'?2.4:c==='sleep'?14:6;idleMode='idle'}
  }
  function pickGoal(){
    const dg=dungeonAt(pos.x,pos.z);
    for(let i=0;i<20;i++){const a=Math.random()*6.28,d=6+Math.random()*14,x=pos.x+Math.cos(a)*d,z=pos.z+Math.sin(a)*d;
      if(dg){const b=interiorBounds(dg);
        if(x>b.x1+4&&x<b.x2-4&&z>b.z1+4&&z<b.z2-4){goal.set(x,0,z);return}}
      else if(Math.hypot(x,z)<390){goal.set(x,0,z);return}}
    goal.set(dg?pos.x:-10,0,dg?pos.z:10);
  }
  function update(dt,player,camYaw=0){
    time+=dt;model.root.position.copy(pos);
    // Ability ownership must expire in EVERY state. This used to tick
    // only in the unridden branch, so an ability used while mounted
    // froze Zephyra in the ability clip's clamped end pose forever —
    // wings stopped flapping and legs dangled straight in flight.
    abilityT-=dt;
    if(ridden){ // V5: riding module drives position/rotation/clips
      stepMixer(anim.mixer,b,dt);
      const clip=anim.current,span=clip==='idle'||clip==='rest'?.85:1;
      if(!legendaryDef)for(const w of[b.waL,b.waR])w.scale.setScalar(THREE.MathUtils.damp(w.scale.x,span,5,dt));
      // Breathing/blink/look-back/threat overlay (rider is on her back, so
      // no look-at-player here: dist is passed as far away).
      applyOverlays(dt,clip,999,0,0);
      const yaw=model.root.rotation.y;
      for(const c of body)Object.assign(c,{x:pos.x+Math.sin(yaw)*c.off,z:pos.z+Math.cos(yaw)*c.off,top:-99});
      return;
    }
    timer-=dt;actionT-=dt;landing-=dt;flightT-=dt;
    const dx=player.x-pos.x,dz=player.z-pos.z,dist=Math.hypot(dx,dz);
    let speed=0,face=null;
    // companion spot: beside the player as seen by the camera, never between them
    const rx=Math.cos(camYaw),rz=-Math.sin(camYaw),ahead=[-Math.sin(camYaw),-Math.cos(camYaw)];
    const across=(pos.x-player.x)*rx+(pos.z-player.z)*rz;if(across*side<-3)side=-side;
    const gx=player.x+rx*side*6.5+ahead[0]*1.5-pos.x,gz=player.z+rz*side*6.5+ahead[1]*1.5-pos.z,gap=Math.hypot(gx,gz);
    if(action&&actionT<=0)action=null;
    if(idleModeT>0&&(idleModeT-=dt)<=0)idleMode='idle';
    if(assist&&time>assist.until)assist=null;
    if(assist&&!action){
      // Combat assist (Stage 6): steer to the goal combat chose (already
      // pathfound/steered around obstacles); collision below still applies.
      const ax=assist.x-pos.x,az=assist.z-pos.z,ad=Math.hypot(ax,az);
      if(ad>1.1){speed=Math.min(assist.speed||10,3+ad*2.2);face=Math.atan2(ax,az)}
      else if(assist.faceYaw!==null&&assist.faceYaw!==undefined)face=assist.faceYaw;
      idleStillT=0;if(idleMode!=='idle')idleMode='idle';
      if(dist>42)flightT=Math.max(flightT,2.5); // far behind: catch up by air (open world)
    }
    else if(action==='fly'){}
    else if(action)face=action==='roar'?Math.atan2(dx,dz):null;
    else if(follow){
      if(gap>3||dist<4.5)moving=true;else if(gap<1)moving=false;
      if(moving){speed=THREE.MathUtils.clamp(gap*1.5,2,14);face=Math.atan2(gx,gz);
        idleStillT=0;if(idleMode!=='idle')idleMode='idle';
      }else{face=Math.atan2(ahead[0],ahead[1]);
        // Settled beside the player for a while: rest or stretch.
        if(alt<.1&&!action&&(idleStillT+=dt)>7&&idleMode==='idle'){
          idleStillT=0;
          if(Math.random()<.65){idleMode='rest';idleModeT=6+Math.random()*5}
          else{idleMode='stretch';idleModeT=2.8}
        }}
      if(dist>28||(stuck>1&&dist>7))flightT=3;
    }else{
      if(dist<10){ // wild reaction: watch the player, roar once on first sight
        face=Math.atan2(dx,dz);
        if(!noticed&&!friend){noticed=true;action='roar';actionT=2.4}
      }else if(timer<=0){
        const r=Math.random();
        if(r<.5){state='walk';pickGoal();timer=9;idleMode='idle'}
        else if(r<.7){state='idle';idleMode='idle';timer=4+Math.random()*4}
        else if(r<.85){state='idle';idleMode='rest';idleModeT=7+Math.random()*5;timer=idleModeT+2}
        else if(r<.93){state='idle';idleMode='stretch';idleModeT=2.8;timer=5}
        else{state='idle';idleMode='idle';action='sleep';actionT=12;timer=13}
      }
      if(state==='walk'&&face===null){const gx=goal.x-pos.x,gz=goal.z-pos.z;
        if(Math.hypot(gx,gz)<1.5||stuck>1.5){state='idle';timer=2}else{speed=2.2;face=Math.atan2(gx,gz)}}
    }
    const flying=action==='fly'||((follow||assist)&&flightT>0&&!action&&!dungeonAt(pos.x,pos.z));
    const was=alt;
    alt=THREE.MathUtils.damp(alt,flying?6:0,flying?1.4:1.8,dt);
    if(!flying&&alt<.25){if(was>=.25){landing=1.1}alt=0}
    if(alt>0){
      speed=follow&&gap>1.5?Math.min(14,2+gap):action==='fly'?5:0;
      face=follow?Math.atan2(gx,gz):model.root.rotation.y+dt*7;
    }else if(landing>0)speed=0;
    if(face!==null){const d=wrap(face-model.root.rotation.y);turnDelta=d;
      model.root.rotation.y+=d*Math.min(1,dt*3)}else turnDelta=THREE.MathUtils.damp(turnDelta,0,6,dt);
    pace=THREE.MathUtils.damp(pace,speed,5,dt);speed=pace<.1?0:pace;
    const yaw=model.root.rotation.y,ox=pos.x,oz=pos.z;
    pos.x+=Math.sin(yaw)*speed*dt;pos.z+=Math.cos(yaw)*speed*dt;
    const dgBrain=dungeonAt(pos.x,pos.z);
    if(!dgBrain){const r=Math.hypot(pos.x,pos.z);if(r>400){pos.x*=400/r;pos.z*=400/r}}
    if(alt<1){
      // Circle + segment (palace walls/doors) push-out, broadphased.
      resolveColliders(pos,1.1,nearCollidersInto(colliders,pos.x,pos.z,3.4,nearScratch),pos.y,null,{skipOwn:true});
    }
    if(alt<1.5)for(const c of body){ // keep clear of the player
      const cx=pos.x+Math.sin(yaw)*c.off-player.x,cz=pos.z+Math.cos(yaw)*c.off-player.z,d=Math.hypot(cx,cz)||.01,min=c.r+1.3;
      if(d<min){pos.x+=cx/d*(min-d);pos.z+=cz/d*(min-d)}}
    stuck=speed>0&&Math.hypot(pos.x-ox,pos.z-oz)<speed*dt*.4?stuck+dt:0;
    const fx=Math.sin(yaw),fz=Math.cos(yaw);
    const ground=dgBrain?interiorBounds(dgBrain).floorY
      :Math.max((heightAt(pos.x+fx,pos.z+fz)+heightAt(pos.x-fx*.8,pos.z-fz*.8))/2,1);
    if(dgBrain)alt=Math.min(alt,Math.max(0,interiorBounds(dgBrain).ceilingY-ground-3.4));
    pos.y=THREE.MathUtils.damp(pos.y,ground+alt,alt>0?4:15,dt);
    const slope=(alt>.3||dgBrain)?0:Math.atan2(heightAt(pos.x-Math.sin(yaw),pos.z-Math.cos(yaw))-heightAt(pos.x+Math.sin(yaw),pos.z+Math.cos(yaw)),2);
    model.root.rotation.order='YXZ';model.root.rotation.x=THREE.MathUtils.damp(model.root.rotation.x,THREE.MathUtils.clamp(slope,-.35,.35),6,dt);
    for(const c of body)Object.assign(c,{x:pos.x+Math.sin(yaw)*c.off,z:pos.z+Math.cos(yaw)*c.off,top:alt>.5?-99:pos.y+2.6});

    const turning=alt<.3&&landing<=0&&!action&&Math.abs(turnDelta)>.62&&speed<3.2;
    const clip=alt>.3?'fly':landing>0?'land':action==='roar'||action==='sleep'?action
      :speed>4.5?'run':turning&&anim.actions.turn?'turn':speed>.2?'walk'
      :idleMode==='rest'||idleMode==='stretch'?idleMode:'idle';
    if(clip==='roar'&&anim.current!=='roar')voice?.play();
    else if(clip!=='roar'&&anim.current==='roar'&&actionT>.3)voice?.stop();
    if(abilityT<=0)anim.play(clip,clip==='land'?.2:.5); // V6 ability clip owns the body
    if(SPEED[clip])anim.actions[clip].timeScale=speed/SPEED[clip];
    if(clip==='turn')anim.actions.turn.timeScale=THREE.MathUtils.clamp(.75+Math.abs(turnDelta)*.55,.8,1.7);
    stepMixer(anim.mixer,b,dt);
    // Airborne legs stay tucked even while an ability clip owns the body
    // (ability clips leave legs at standing rest pose).
    if(alt>.3)applyFlightLegs(b,THREE.MathUtils.clamp(1-alt/5,0,1),Math.sin(time*2.2)*.02);
    // Layered on top of the clips: head tracking + tilt, threat reaction,
    // breathing, blinking (see applyOverlays).
    applyOverlays(dt,clip,dist,dx,dz);
    const span=['fly','roar','land','stretch','dive','takeoff','glide','hover',
      'breath','wingblast','shield'].includes(clip)?1:.85; // tuck folded wings closer
    if(!legendaryDef)for(const w of[b.waL,b.waR])w.scale.setScalar(THREE.MathUtils.damp(w.scale.x,span,5,dt));
  }
  colliders.push(...body);
  return{get model(){return model},get anim(){return anim},info,update,command,ability,pos,setLegendary,setThreat,
    setAssist(goal){assist=goal?{...goal,until:time+(goal.ttl??.35)}:null;return assist},
    get assist(){return assist},
    get threat(){return threat?{...threat}:null},get personality(){return personality()},get idleMode(){return idleMode},get legendary(){return legendaryDef},get saddle(){return legendaryDef?.saddle||[0,2.58,.28]},set voice(v){voice=v},get friend(){return friend},befriend(){friend=true},
    get alt(){return alt},get action(){return action},get abilityT(){return Math.max(0,abilityT)},get ridden(){return ridden},
    // V5 mounting: only when calm and grounded (not roaring/sleeping/flying/landing)
    get canMount(){return !ridden&&alt<.1&&landing<=0&&!action},
    get mountBlockReason(){return ridden?'':alt>.1||landing>0?info.name+' is flying':action==='sleep'?info.name+' is sleeping — let them rest':action==='roar'?'Wait for '+info.name+' to finish roaring':''},
    setRidden(v){ridden=v;idleMode='idle';idleModeT=0;idleStillT=0;
      if(v){action=null;follow=false;alt=0;landing=0;flightT=0;pace=0}
      else{state='idle';timer=3;anim.play('idle')}},
    get status(){return ridden?'Being ridden':alt>.3?'Flying':action==='sleep'?'Sleeping':action==='roar'?'Roaring':idleMode==='rest'?'Resting':idleMode==='stretch'?'Stretching':follow?'Following you':friend?'Waiting':'Wild'},get following(){return follow}};
}
