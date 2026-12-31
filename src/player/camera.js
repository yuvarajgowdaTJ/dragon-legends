import * as THREE from 'three';
import {heightAt} from '../world/terrain.js';
import {nearCollidersInto,colliderBlocksPoint} from '../world/collision.js';
import {dungeonAt,interiorBounds} from '../dungeon/core.js';

// Phase 2 camera: smoothed follow lag, smoothed zoom, sprint FOV kick,
// roll dip + pull-back, slight shoulder offset, fast-in/slow-out collision.
// Flight adds: banking into turns (a subtle horizon roll after lookAt),
// acceleration pull-back + FOV, wider FOV at high speed / in a dive, and a
// blended ground<->flight transition so mounting and dismounting never pop.
// setFlight accepts {pos,yaw,speed,airborne,pitch,roll,accel,dive,gliding};
// roll/accel/dive are optional — when absent they are derived from the
// yaw rate, the speed delta, and the pitch respectively. dive may be a
// boolean or a 0..1 amount.
const nearScratch=[];
export function createCamera(dom,target,colliders,islands=[]){
  const cam=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,.1,1500);
  const clamp=THREE.MathUtils.clamp,lerp=THREE.MathUtils.lerp;
  const num=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
  let yaw=-.25,pitch=.22,dist=9,distTarget=9,fov=60,actualDist=9,dip=0,flight=null;
  // Flight-blend state: flightBlend eases 0 (ground) <-> 1 (flight);
  // lastFlight is kept after setFlight(null) so the blend-out still has
  // speed/roll/etc. to ease away from instead of snapping to ground values.
  let flightBlend=0,lastFlight=null,bank=0,accelSm=0,diveSm=0;
  let prevSpeed=null,prevYaw=null,yawRateSm=0,shakeAmt=0,shakeT=0;
  dom.addEventListener('click',()=>dom.requestPointerLock()?.catch?.(()=>{}));
  addEventListener('mousemove',e=>{
    if(document.pointerLockElement!==dom&&!(e.buttons&&e.target===dom))return;
    yaw-=e.movementX*.0025;
    pitch=clamp(pitch+e.movementY*.002,-.35,1.25);
  });
  addEventListener('wheel',e=>{
    distTarget=clamp(distTarget+e.deltaY*.012,3.5,flight?26:18);
  },{passive:true});

  const look=target.clone().add(new THREE.Vector3(0,2,0));
  const camPos=look.clone().add(new THREE.Vector3(0,3,9));
  const lean=new THREE.Vector3();let frame=0;
  const p=new THREE.Vector3(),right=new THREE.Vector3(),desired=new THREE.Vector3(),dir=new THREE.Vector3();
  const damp=(rate,dt)=>1-Math.exp(-rate*dt);
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));

  const groundY=(x,z,y)=>{const dg=dungeonAt(x,z);
    if(dg)return interiorBounds(dg).floorY;
    let g=Math.max(heightAt(x,z),1);
    for(const isl of islands)if(Math.hypot(x-isl.x,z-isl.z)<isl.r+2&&y>isl.topY()-4)g=Math.max(g,isl.topY());
    return g};
  return{cam,get yaw(){return yaw},get flightBlend(){return flightBlend},shake(a=.5){shakeAmt=Math.min(1.2,shakeAmt+a)},
  setView(newYaw,newPitch,newDist){ // dungeon transitions / headless checks
    if(Number.isFinite(newYaw))yaw=newYaw;
    if(Number.isFinite(newPitch))pitch=clamp(newPitch,-.35,1.25);
    if(Number.isFinite(newDist)){distTarget=clamp(newDist,3.5,26);dist=distTarget}
    look.copy(target).add(new THREE.Vector3(0,2,0));
    camPos.copy(look).add(new THREE.Vector3(Math.sin(yaw)*dist,2.5,Math.cos(yaw)*dist));
  },
  setFlight(f){
    flight=f;
    if(f)lastFlight={...f};
    else{prevSpeed=null;prevYaw=null} // next mount starts with no derived accel/yaw-rate spike
  },
  update(dt,motion={},companion){
    dt=clamp(num(dt,0),0,.1);
    const f=flight||(flightBlend>.001?lastFlight:null);
    flightBlend+=((flight?1:0)-flightBlend)*damp(2.6,dt);
    if(!flight&&flightBlend<.001)flightBlend=0;
    const blend=flightBlend;
    const speed=f?Math.max(0,num(f.speed)):0;
    const airborne=!!(f&&f.airborne);
    const gliding=!!(f&&f.gliding&&airborne);

    // Derived flight signals (only while a live flight object is fed in).
    let accelTarget=0,bankTarget=0,diveTarget=0;
    if(flight&&dt>0){
      if(Number.isFinite(flight.accel))accelTarget=clamp(flight.accel,-12,14);
      else if(prevSpeed!==null)accelTarget=clamp((speed-prevSpeed)/dt,-12,14);
      if(prevYaw!==null&&Number.isFinite(flight.yaw))
        yawRateSm+=(clamp(wrap(flight.yaw-prevYaw)/dt,-2,2)-yawRateSm)*damp(5,dt);
      prevSpeed=speed;prevYaw=Number.isFinite(flight.yaw)?flight.yaw:null;
    }else yawRateSm+=(0-yawRateSm)*damp(4,dt);
    if(f){
      // roll > 0 = banked right (flight.js convention). Fall back to the
      // yaw rate: yaw increasing = turning left = banked left (roll < 0).
      const roll=Number.isFinite(f.roll)?f.roll:clamp(-yawRateSm*.68,-.65,.65);
      bankTarget=airborne?clamp(roll,-.8,.8):0;
      diveTarget=!airborne?0
        :typeof f.dive==='boolean'?(f.dive?1:0)
        :Number.isFinite(f.dive)?clamp(f.dive,0,1)
        :clamp((-num(f.pitch)-.18)/.35,0,1); // steep nose-down reads as a dive
    }
    accelSm+=(accelTarget-accelSm)*damp(3.5,dt);
    diveSm+=(diveTarget-diveSm)*damp(diveTarget>diveSm?4.5:2.5,dt);
    bank+=(bankTarget-bank)*damp(4,dt);

    // Flight camera: gently swing behind the dragon, ease the pitch to
    // frame the climb/dive. Strength scales with the blend so the first
    // moments after mounting (and the release after dismount) stay gentle.
    if(flight){
      if(Number.isFinite(flight.yaw)){
        const d=wrap(flight.yaw+Math.PI-yaw);
        yaw+=d*damp((airborne?1.15:.65)*(.35+.65*blend),dt);
      }
      const pitchTarget=clamp(.3-num(flight.pitch)*.35+diveSm*.08,.02,.58);
      pitch+=(pitchTarget-pitch)*damp(1.6*(.4+.6*blend),dt);
    }

    // FOV: ground sprint kick, blended into a flight FOV that widens with
    // speed, opens further in a dive, and breathes with acceleration.
    const speedNorm=clamp((speed-8)/30,0,1);
    const accelFov=accelSm>0?Math.min(accelSm,10)*.45:Math.max(accelSm,-8)*.22;
    const flightFov=clamp(60+Math.pow(speedNorm,1.15)*15+diveSm*7+accelFov+(gliding?1.5:0),58,84);
    const groundFov=motion.sprinting?68:60;
    const fovTarget=lerp(groundFov,flightFov,blend);
    fov+=(fovTarget-fov)*damp(5,dt);
    if(Math.abs(fov-cam.fov)>.01){cam.fov=fov;cam.updateProjectionMatrix()}
    dip+=(((motion.rolling)?1:0)-dip)*damp(10,dt);

    dist+=(distTarget-dist)*damp(8,dt);                       // zoom smoothing
    // frame a nearby companion: ease back and lean the view toward her
    const cx=companion?companion.x-target.x:0,cz=companion?companion.z-target.z:0,cd=Math.hypot(cx,cz);
    const near=companion&&cd<16?Math.min(1,(16-cd)/6):0;
    frame+=(near-frame)*damp(2,dt);
    if(near){lean.x+=(cx/(cd||1)*Math.min(cd*.3,2)-lean.x)*damp(2,dt);lean.z+=(cz/(cd||1)*Math.min(cd*.3,2)-lean.z)*damp(2,dt)}
    // Pull back with speed, a little more under acceleration (the dragon
    // surges away from the lens), in a dive, and while gliding.
    const accelPull=accelSm>0?Math.min(accelSm,10)*.28:Math.max(accelSm,-8)*.1;
    const flightDist=Math.max(dist,13+Math.min(speed*.22,7))+accelPull+diveSm*2.2+(gliding?.8:0);
    const wantDist=lerp(dist,flightDist,blend)+dip*1.6+frame*3.5*(1-blend);

    // Look target: head height, slight shoulder offset, dip during roll.
    // Height and offset blend between the ground and flight framings.
    right.set(Math.cos(yaw),0,-Math.sin(yaw));
    desired.copy(target).addScaledVector(right,.55*(1-blend)).addScaledVector(lean,frame*(1-blend))
      .setY(target.y+lerp(2.05,3.1,blend)-dip*.75);
    look.lerp(desired,damp(16,dt));

    dir.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));

    // Collision / ground clamp: step out until blocked (as before).
    // Broadphase first so the step scan doesn't walk the full registry
    // (hundreds of colliders) at every 0.18 step.
    const nearCols=nearCollidersInto(colliders,look.x,look.z,wantDist+1,nearScratch);
    let d=1;
    for(;d<wantDist;d+=.18){
      p.copy(look).addScaledVector(dir,d);
      if(p.y<groundY(p.x,p.z,p.y)+.45
        ||nearCols.some(c=>colliderBlocksPoint(c,p.x,p.z,p.y,.25)))break;
    }
    const clearDist=Math.max(Math.min(d-.45,wantDist),1.2);
    // Snap in fast when blocked, ease back out slowly (no popping)
    actualDist+=(clearDist-actualDist)*damp(clearDist<actualDist?30:5,dt);

    desired.copy(look).addScaledVector(dir,actualDist);
    desired.y=Math.max(desired.y,groundY(desired.x,desired.z,desired.y)+.45);
    const dgCam=dungeonAt(desired.x,desired.z);
    if(dgCam)desired.y=Math.min(desired.y,interiorBounds(dgCam).ceilingY-.6);
    camPos.lerp(desired,damp(14,dt));                         // follow lag
    cam.position.copy(camPos);
    cam.lookAt(look);
    // Banking: roll the horizon a fraction of the dragon's bank, after
    // lookAt so it composes with the framing instead of fighting it.
    // Subtle and smoothed — no shake. Camera-local +Z points at the
    // viewer, so a right bank (roll > 0) is a negative rotateZ.
    const bankAngle=clamp(bank*.32,-.22,.22)*blend;
    if(Math.abs(bankAngle)>.0005)cam.rotateZ(-bankAngle);
    // V6 damage shake: brief decaying jitter, never nauseating
    if(shakeAmt>.003){shakeT+=dt*46;shakeAmt*=Math.exp(-7*dt);
      cam.position.x+=Math.sin(shakeT*1.7)*.09*shakeAmt;
      cam.position.y+=Math.cos(shakeT*2.3)*.07*shakeAmt;
      cam.rotateZ(Math.sin(shakeT)*.012*shakeAmt)}
  }};
}
