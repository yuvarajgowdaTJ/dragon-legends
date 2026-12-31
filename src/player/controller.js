import * as THREE from 'three';
import {heightAt} from '../world/terrain.js';
import {nearCollidersInto,resolveColliders} from '../world/collision.js';
import {dungeonAt,interiorBounds} from '../dungeon/core.js';

// Phase 2 controller: smooth accel/decel, sprint, buffered jump + coyote time,
// dodge roll (Q primary; Ctrl / double-tap W alternates), landing impact /
// roll-cancel fall damage, substepped circle collision with sliding.
// Returns a motion state each frame for the camera + animator.
const nearScratch=[];
export function createController(model,colliders,state,islands=[]){
  const keys=new Set(),pos=model.root.position,vel=new THREE.Vector3();
  pos.set(-3,heightAt(-3,22),22);model.root.rotation.y=Math.PI;
  let grounded=true,coyote=0,jumpBuf=0,rollBuf=0,lastWTap=-9,now=0;
  let rolling=false,rollT=0,rollCooldown=0,wasGrounded=true,prevYaw=model.root.rotation.y,suspended=false;
  const rollDir=new THREE.Vector3(0,0,1);
  const motion={speed:0,grounded:true,velY:0,sprinting:false,rolling:false,rollT:0,turnRate:0,landImpact:0,inWater:false,justJumped:false,justRolled:false,slopeX:0,slopeZ:0};

  addEventListener('keydown',e=>{
    if(e.target&&e.target.tagName==='INPUT')return;
    if(suspended)return;
    if(e.code==='Space'){e.preventDefault();if(!e.repeat)jumpBuf=.14}
    if(!e.repeat&&(e.code==='KeyQ'||e.code==='ControlLeft'||e.code==='ControlRight'))rollBuf=.16;
    if(!e.repeat&&e.code==='KeyW'){
      if(now-lastWTap<.32)rollBuf=.16;   // double-tap W = roll forward
      lastWTap=now;
    }
    keys.add(e.code);
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',()=>keys.clear());
  const key=k=>keys.has(k)?1:0;
  const damp=(rate,dt)=>1-Math.exp(-rate*dt);

  const floorAt=(x,z,y)=>{
    const dg=dungeonAt(x,z); // V9 dungeon interior: flat floor, no terrain
    if(dg)return interiorBounds(dg).floorY;
    let f=heightAt(x,z);
    for(const isl of islands){ // V5: floating-island landing pads are walkable
      const top=isl.topY();
      if(Math.hypot(x-isl.x,z-isl.z)<isl.r&&y>top-2.5)f=Math.max(f,top);
    }
    return f;
  };
  const update=(dt,t,yaw)=>{
    if(suspended){motion.speed=0;motion.rolling=false;motion.justJumped=false;motion.justRolled=false;motion.landImpact=0;return motion}
    now=t;motion.justJumped=false;motion.justRolled=false;
    const f=key('KeyW')-key('KeyS'),s=key('KeyD')-key('KeyA');
    const dir=new THREE.Vector3(-Math.sin(yaw)*f+Math.cos(yaw)*s,0,-Math.cos(yaw)*f-Math.sin(yaw)*s);
    const hasInput=dir.lengthSq()>0;if(hasInput)dir.normalize();
    const sprintKey=keys.has('ShiftLeft')||keys.has('ShiftRight');
    const inWater=pos.y<.8;
    const max=(sprintKey?13:8)*(inWater?.6:1);

    jumpBuf-=dt;rollBuf-=dt;rollCooldown-=dt;
    coyote=grounded?.12:coyote-dt;

    // Start roll (ground only; buffered press just before landing also works)
    if(!rolling&&rollBuf>0&&rollCooldown<=0&&(grounded||coyote>0)){
      rolling=true;rollT=0;rollBuf=0;motion.justRolled=true;
      if(hasInput)rollDir.copy(dir);
      else rollDir.set(Math.sin(model.root.rotation.y),0,Math.cos(model.root.rotation.y));
      model.root.rotation.y=Math.atan2(rollDir.x,rollDir.z);
    }

    if(rolling){
      rollT+=dt/.55;
      const burst=THREE.MathUtils.lerp(16.5,7,Math.min(rollT,1)); // burst, then settle
      vel.x=rollDir.x*burst;vel.z=rollDir.z*burst;
      if(rollT>=1){rolling=false;rollCooldown=.22}
    }else{
      // Smooth acceleration; faster stop than start; weak air control
      const rate=!grounded?3.2:hasInput?9:13;
      const k=damp(rate,dt);
      vel.x+=(dir.x*max-vel.x)*k;vel.z+=(dir.z*max-vel.z)*k;
    }

    // Jump (buffered + coyote), slightly stronger when sprinting
    if(!rolling&&jumpBuf>0&&coyote>0){
      vel.y=sprintKey&&hasInput?12.8:12;jumpBuf=coyote=0;grounded=false;motion.justJumped=true;
    }
    vel.y-=30*dt;
    if(vel.y<-26)vel.y=-26; // terminal velocity, keeps falls readable

    const fallSpeed=vel.y;
    // Substep so a fast roll (16.5 u/s) can never tunnel through a thin trunk.
    const steps=Math.max(1,Math.min(6,Math.ceil(Math.hypot(vel.x,vel.z)*dt/.3)));
    // Broadphase once per frame: only colliders that can reach the player
    // (circle + palace wall/door segments, see world/collision.js).
    const near=nearCollidersInto(colliders,pos.x,pos.z,3.2,nearScratch);
    let floor=floorAt(pos.x,pos.z,pos.y);
    for(let step=0;step<steps;step++){
      pos.addScaledVector(vel,dt/steps);
      floor=floorAt(pos.x,pos.z,pos.y);
      for(let iter=0;iter<2;iter++)
        floor=Math.max(floor,resolveColliders(pos,.45,near,pos.y,vel));
    }
    const dgNow=dungeonAt(pos.x,pos.z);
    if(dgNow){ // interior: ceiling clamp, no continent radius clamp
      const b=interiorBounds(dgNow);
      if(pos.y>b.ceilingY-1.7){pos.y=b.ceilingY-1.7;if(vel.y>0)vel.y=0}
    }else{
      const r=Math.hypot(pos.x,pos.z),maxR=405;if(r>maxR){pos.x*=maxR/r;pos.z*=maxR/r}
    }

    motion.landImpact=0;
    if(pos.y<=floor||(grounded&&vel.y<=0&&pos.y-floor<.4)){
      if(!wasGrounded&&fallSpeed<-6){
        motion.landImpact=THREE.MathUtils.clamp((-fallSpeed-6)/16,.25,1);
        // Roll-cancel: pressing roll just before a hard landing negates damage
        if(fallSpeed<-18&&rollBuf<=0&&!rolling)
          state.hp=Math.max(1,state.hp+(fallSpeed+18)*4);
      }
      pos.y=floor;vel.y=0;grounded=true;
    }else grounded=false;
    wasGrounded=grounded;

    // Facing: turn toward movement, faster on ground; locked during roll
    if(hasInput&&!rolling){
      const a=Math.atan2(dir.x,dir.z)-model.root.rotation.y;
      model.root.rotation.y+=Math.atan2(Math.sin(a),Math.cos(a))*damp(grounded?13:6,dt);
    }
    const yawNow=model.root.rotation.y;
    let dYaw=yawNow-prevYaw;dYaw=Math.atan2(Math.sin(dYaw),Math.cos(dYaw));
    motion.turnRate=dt>0?dYaw/dt:0;prevYaw=yawNow;

    motion.speed=Math.hypot(vel.x,vel.z);
    motion.grounded=grounded;motion.velY=vel.y;
    motion.sprinting=sprintKey&&hasInput&&grounded&&motion.speed>9&&!inWater;
    motion.inWater=inWater;
    // Ground slope (for character alignment): gradient of the heightfield.
    const e=.9;
    if(dgNow){motion.slopeX=0;motion.slopeZ=0}
    else{
      motion.slopeX=(heightAt(pos.x+e,pos.z)-heightAt(pos.x-e,pos.z))/(2*e);
      motion.slopeZ=(heightAt(pos.x,pos.z+e)-heightAt(pos.x,pos.z-e))/(2*e);
    }
    motion.rolling=rolling;motion.rollT=Math.min(rollT,1);
    model.animate(dt,t,motion);
    return motion;
  };
  update.setSuspended=v=>{suspended=v;keys.clear();jumpBuf=rollBuf=0;rolling=false;vel.set(0,0,0)};
  update.floorAt=floorAt;
  update.teleport=(x,y,z,yaw)=>{pos.set(x,y,z);if(yaw!==undefined)model.root.rotation.y=yaw;vel.set(0,0,0);grounded=true;wasGrounded=true};
  return update;
}
