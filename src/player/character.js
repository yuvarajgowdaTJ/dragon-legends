import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

// Phase 2: procedural animation rig. Same blocky hero, now with two-segment
// limbs (elbows/knees), a head group, and a roll pivot at hip height.
export function createCharacter(){
  const root=new THREE.Group();
  const rig=new THREE.Group();rig.position.y=1.15;root.add(rig);      // roll / squash pivot
  const body=new THREE.Group();body.position.y=-1.15;rig.add(body);   // original proportions
  // Warm hero light: keeps the player clearly visible at sunset/night and
  // softly lights Zephyra + nearby ground while mounted.
  const heroGlow=new THREE.PointLight('#ffe2b8',15,14,2);heroGlow.position.set(0,3.4,1.4);root.add(heroGlow);
  const box=(w,h,d,color,x,y,z,parent=body)=>{
    const m=new THREE.Mesh(new RoundedBoxGeometry(w,h,d,3,Math.min(w,h,d)*.2),
      new THREE.MeshLambertMaterial({color,emissive:new THREE.Color(color).multiplyScalar(.16)})); // never silhouette-black
    m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;
  };

  // Torso: tunic, chest emblem, belt + buckle, shoulder pads, scarf
  box(.9,.95,.5,'#3457d5',0,1.38,0);
  box(.98,.3,.56,'#2a46ad',0,.92,0);                       // tunic skirt
  box(.94,.14,.54,'#e8b94f',0,1.08,0);                     // belt
  box(.2,.16,.06,'#fff2a8',0,1.08,.28);                    // buckle
  box(.3,.3,.05,'#9b5cff',0,1.52,.26);                     // chest emblem
  box(.34,.18,.44,'#e8b94f',-.62,1.86,0);box(.34,.18,.44,'#e8b94f',.62,1.86,0); // pauldrons
  box(.56,.16,.56,'#d63a5c',0,1.92,0);                     // scarf ring

  // Head group (bob / look / idle sway)
  const head=new THREE.Group();head.position.set(0,1.9,0);body.add(head);
  box(.68,.62,.62,'#ffd0a6',0,.28,0,head);
  box(.76,.24,.7,'#6b3324',0,.62,0,head);box(.76,.55,.18,'#6b3324',0,.35,-.3,head);
  [-.15,.15].forEach(x=>box(.09,.13,.04,'#2b1d4e',x,.32,.32,head));
  box(.22,.05,.04,'#a8434f',0,.12,.32,head);

  // Two-segment limb: upper pivot -> lower pivot (elbow/knee) -> hand/foot
  const limb=(x,y,w,color,end,endY=-.44)=>{
    const g=new THREE.Group();g.position.set(x,y,0);body.add(g);
    box(w,.48,.36,color,0,-.22,0,g);
    const lower=new THREE.Group();lower.position.set(0,-.46,0);g.add(lower);
    box(w-.02,.42,.34,color,0,-.18,0,lower);
    box(w+.03,.24,.42,end,0,endY,.03,lower);
    return{g,lower};
  };
  const arms=[-.64,.64].map(x=>limb(x,1.8,.3,'#3457d5','#ffd0a6'));
  // Leg total = .46 (knee) + .34 (ankle) + .12 (half foot) = .92 = hip height,
  // so the foot sole sits exactly at root y=0 (terrain height) when standing.
  const legs=[-.23,.23].map(x=>limb(x,.92,.38,'#35294f','#7a4a2b',-.34));

  // V6: starlight sword in the right hand (blade glows for bloom)
  const sword=new THREE.Group();sword.position.set(0,-.52,.06);sword.rotation.x=Math.PI/2.15;arms[1].lower.add(sword);
  box(.09,.34,.09,'#5a3a22',0,.05,0,sword);
  box(.34,.07,.12,'#e8b94f',0,.24,0,sword);
  const blade=box(.11,1.15,.035,'#bfe9ff',0,.86,0,sword);
  blade.material=new THREE.MeshBasicMaterial({color:new THREE.Color('#9be8ff').multiplyScalar(1.5)});
  box(.05,.22,.05,'#e8b94f',0,-.16,0,sword);
  const cape=new THREE.Group();cape.position.set(0,1.82,-.3);body.add(cape);
  box(.82,1.25,.07,'#d63a5c',0,-.62,0,cape);

  let phase=0,blend=0,squash=0,tiltX=0,tiltZ=0;
  // Clean damped body/arm state, kept separate from per-frame attack
  // offsets. Attack used to += pitch/twist onto body.rotation every
  // frame while damping only pulled a fraction back, so the offset
  // accumulated to >2.5 rad and the whole body pitched into the ground.
  let leanState=0,bankState=0,arm0Clean=0;const armTarget=[0,0];
  const damp=(rate,dt)=>1-Math.exp(-rate*dt);

  // state: {speed,grounded,velY,sprinting,rolling,rollT,turnRate,landImpact}
  return{root,animate(dt,t,s={}){
    const speed=s.speed||0,grounded=s.grounded!==false,velY=s.velY||0;
    const sprinting=!!s.sprinting&&grounded&&speed>9;
    const moveAmt=THREE.MathUtils.clamp(speed/8,0,1.6);           // 1 = walk, >1 = sprint
    blend+=((grounded?Math.min(moveAmt,1):0)-blend)*damp(10,dt);  // locomotion blend
    if(s.landImpact>0)squash=Math.min(1,s.landImpact);
    squash=Math.max(0,squash-dt*5);

    // --- Roll: full forward flip around hip pivot, limbs tucked ---
    if(s.rolling){
      const p=THREE.MathUtils.clamp(s.rollT,0,1),e=p*p*(3-2*p);
      rig.rotation.x=e*Math.PI*2;
      rig.position.y=1.15+Math.sin(p*Math.PI)*.52; // hop over the flip; dipping clipped through ground once feet were grounded
      rig.scale.set(1,1,1);
      const k=damp(22,dt),to=(o,v)=>o.rotation.x+=(v-o.rotation.x)*k;
      legs.forEach(l=>{to(l.g,-2.1);to(l.lower,2.3)});
      arms.forEach(a=>{to(a.g,-1.6);to(a.lower,-1.9)});
      head.rotation.x+=(-.5-head.rotation.x)*k;
      cape.rotation.x+=(1.5-cape.rotation.x)*k;
      body.rotation.set(0,0,0);body.position.y=-1.15; // keep hip-pivot offset (was 0: floated +1.15)
      leanState=0;bankState=0;
      return;
    }
    rig.rotation.x=0;

    // --- Mounted (V5): seated astride, legs gripping, hands forward on reins ---
    if(s.mounted){
      const amt=THREE.MathUtils.clamp(s.mountAmt??1,0,1),k=damp(14,dt),to=(o,v)=>o.rotation.x+=(v-o.rotation.x)*k;
      legs.forEach((l,i)=>{to(l.g,-1.05*amt);to(l.lower,1.55*amt);
        l.g.rotation.z+=( (i?-.5:.5)*amt - l.g.rotation.z)*k});
      arms.forEach((a,i)=>{to(a.g,-.85*amt);to(a.lower,-.55*amt);
        a.g.rotation.z+=((i?-.18:.18)*amt-a.g.rotation.z)*k});
      body.position.y=-1.15+Math.sin(t*2.1)*.015;
      body.rotation.x+=(((s.ridePitch||0)*.55+.08)-body.rotation.x)*k;
      body.rotation.z+=((-(s.rideRoll||0)*.7)-body.rotation.z)*k;
      body.rotation.y=0;
      leanState=body.rotation.x;bankState=body.rotation.z; // resync clean state
      head.rotation.x+=((-(s.ridePitch||0)*.4)-head.rotation.x)*k;
      head.rotation.y=Math.sin(t*.5)*.08*(1-Math.min(speed/20,1));
      rig.scale.set(1,1,1);rig.position.y=1.15;
      const capeT=.3+Math.min(speed/16,1.5)+Math.sin(t*(5+speed*.4))*.08;
      cape.rotation.x+=(capeT-cape.rotation.x)*damp(7,dt);
      cape.rotation.z=Math.sin(t*3.4)*.07*(1+speed/14);
      if(s.attack){const a=Math.min(1,s.attack.t),hit=a<.3?0:Math.min(1,(a-.3)/.35);
        arms[1].g.rotation.x=-2.1*(a<.3?a/.3:1)+3*hit*hit;arms[1].lower.rotation.x=-.4}
      return;
    }
    legs.forEach(l=>l.g.rotation.z=0);arms.forEach(a=>a.g.rotation.z=0);

    // --- Gait: cadence + amplitude scale with speed ---
    phase+=dt*(2.2+speed*1.35)*blend;
    const swing=Math.sin(phase),swing2=Math.sin(phase+Math.PI);
    const amp=(.45+.5*Math.min(moveAmt,1.5))*blend;                // bigger strides sprinting
    const k=damp(grounded?20:9,dt),to=(o,v)=>o.rotation.x+=(v-o.rotation.x)*k;

    if(grounded){
      legs.forEach((l,i)=>{
        const ph=i?swing2:swing;
        to(l.g,ph*amp);
        to(l.lower,Math.max(0,-Math.cos(phase+(i?Math.PI:0)))*(.25+.85*moveAmt)*blend+.06*blend);
      });
      arms.forEach((a,i)=>{
        const ph=i?swing:swing2;
        armTarget[i]=ph*amp*.85;to(a.g,armTarget[i]);
        to(a.lower,-(.25+.75*moveAmt)*blend-Math.max(0,ph)*.35*blend);
      });
    }else if(velY>1.5){
      // Rising: arms thrown up, one knee lifted
      arms.forEach((a,i)=>{armTarget[i]=-2.7+(i?.35:-.1);to(a.g,armTarget[i]);to(a.lower,-.4)});
      to(legs[0].g,-1.05);to(legs[0].lower,1.5);
      to(legs[1].g,.45);to(legs[1].lower,.55);
    }else{
      // Falling: arms windmill, legs brace for landing
      const brace=THREE.MathUtils.clamp(-velY/16,0,1);
      arms.forEach((a,i)=>{armTarget[i]=-1.9+Math.sin(t*11+i*3)*.35;to(a.g,armTarget[i]);to(a.lower,-.7)});
      to(legs[0].g,-.55-brace*.35);to(legs[0].lower,.7+brace*.5);
      to(legs[1].g,.5-brace*.2);to(legs[1].lower,.45+brace*.6);
    }

    // --- Body: bob, forward lean, turning bank, landing squash, idle breath ---
    const bob=grounded?Math.abs(Math.cos(phase))*.09*moveAmt*blend:0;
    const idle=grounded&&speed<.5?Math.sin(t*1.8)*.022:0;
    body.position.y=-1.15+bob+idle; // -1.15 cancels rig pivot; bob/idle are offsets only
    const lean=grounded?(.04+.16*moveAmt)*blend:(velY>0?-.06:.1);
    // Slope alignment: tilt with the ground (half-strength, eased, grounded only)
    const yaw=root.rotation.y,sx=s.slopeX||0,sz=s.slopeZ||0;
    const slopeFwd=sx*Math.sin(yaw)+sz*Math.cos(yaw);
    const slopeSide=sx*Math.cos(yaw)-sz*Math.sin(yaw);
    tiltX+=(((grounded?-Math.atan(slopeFwd)*.45:0))-tiltX)*damp(6,dt);
    tiltZ+=(((grounded?Math.atan(slopeSide)*.45:0))-tiltZ)*damp(6,dt);
    leanState+=(lean+tiltX-leanState)*damp(8,dt);
    const bank=THREE.MathUtils.clamp(-(s.turnRate||0)*.16,-.35,.35)*blend;
    bankState+=(bank+tiltZ-bankState)*damp(8,dt);
    body.rotation.x=leanState;
    body.rotation.z=bankState;
    const baseYaw=grounded?swing*.07*blend:0;
    body.rotation.y=baseYaw;
    arm0Clean+=(armTarget[0]-arm0Clean)*k;
    const sq=1-squash*.28;
    rig.scale.set(1+squash*.16,sq,1+squash*.16);
    rig.position.y=1.15*sq;

    // Head: counter-bob, look into turn, idle sway
    head.rotation.x+=((-lean*.55+(grounded?Math.abs(Math.cos(phase))*.05*blend:velY>0?-.18:.22))-head.rotation.x)*damp(10,dt);
    head.rotation.y=THREE.MathUtils.clamp((s.turnRate||0)*.22,-.5,.5)
      +(grounded&&speed<.5?Math.sin(t*.6)*.14:0);
    head.rotation.z=grounded&&speed<.5?Math.sin(t*.9)*.04:-bank*.5;

    // --- V6 attack: sword swing overrides the right arm + body twist ---
    if(s.attack){
      const a=Math.min(1,Math.max(0,s.attack.t)),heavy=s.attack.type==='heavy';
      const wind=a<.3?a/.3:1,hit=a<.3?0:Math.min(1,(a-.3)/.35),rec=a<.65?0:(a-.65)/.35;
      const swing=(heavy?-2.5:-1.9)*wind+(heavy?3.4:2.9)*hit*hit-(heavy?.9:.7)*rec;
      arms[1].g.rotation.x=swing;
      arms[1].g.rotation.z=(heavy?.55:.35)*wind-(heavy?.7:.5)*hit;
      arms[1].lower.rotation.x=-.5*wind-.25*hit;
      // Absolute offsets on top of the clean damped state — never +=
      // onto last frame's rotation, which accumulated into the ground.
      arms[0].g.rotation.x=arm0Clean+.5*hit;
      body.rotation.y=baseYaw+(-.55*wind+1.05*hit-.5*rec)*(heavy?1.25:1);
      body.rotation.x=leanState+(heavy?.34:.2)*hit*hit;
      sword.rotation.x=Math.PI/2.15-.5*wind+.7*hit;
    }else sword.rotation.x=Math.PI/2.15;

    // Cape streams with speed, flutters, billows in air
    const capeTarget=.14+Math.min(speed/11,1.15)+Math.sin(t*(4+speed))*.06
      +(grounded?0:.55)+(sprinting?.25:0);
    cape.rotation.x+=(capeTarget-cape.rotation.x)*damp(7,dt);
    cape.rotation.z=Math.sin(t*3.1)*.05*(1+moveAmt);
  }};
}
