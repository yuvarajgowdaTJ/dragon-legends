import * as THREE from 'three';
import {glowTexture} from '../world/noise.js';

// Flight FX: pooled wind particles streaming past Zephyra, subtle wingtip
// speed trails, and dive streaks. Two draw calls total (one Points pool
// for wind + wingtip motes, one LineSegments pool for streaks), fixed-size
// ring buffers, no per-frame allocation.
//
//   const flightFx = createFlightFx(scene);
//   flightFx.update(dt, t, { pos, yaw, speed, airborne, gliding, dive,
//                             wingOpen, color, element });
//     pos: dragon root position (THREE.Vector3-like), yaw: heading rad,
//     speed: m/s, dive: boolean or 0..1, wingOpen: 0 folded .. 1 spread
//     (defaults to 1 while airborne). Hidden and cleared while grounded.
//     V8.2 elemental tint: color ('#rrggbb' | 0xrrggbb | [r,g,b] 0..1 |
//     THREE.Color-like) tints wingtip trails strongly, wind lightly and
//     dive streaks in between; element ('Fire'|'Ice'|'Lightning'|'Nature'|
//     'Shadow'|'Sky') picks a preset when no color is given. No color and
//     no element keeps the original pale cyan/violet look. Pools are
//     fixed-size ring buffers, so particle counts stay bounded.
const MAX_POINTS=420,MAX_STREAKS=96;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,Number.isFinite(v)?v:lo));
const ELEMENT_TINTS={fire:[1,.62,.22],ice:[.45,.92,1],lightning:[1,.94,.42],
  nature:[.62,1,.42],shadow:[.78,.62,1],sky:[.45,.8,1],azure:[.45,.8,1]};
// Parse a tint into [r,g,b] 0..1, or null for the legacy untinted look.
function parseTint(color,element){
  if(color!==undefined&&color!==null){
    if(typeof color==='string'){
      const m=color.trim().match(/^#?([0-9a-f]{6})$/i);
      if(m){const n=parseInt(m[1],16);return[((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255]}
    }else if(typeof color==='number'&&Number.isFinite(color)){
      const n=color>>>0;return[((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255];
    }else if(Array.isArray(color)&&color.length>=3){
      return color.slice(0,3).map(v=>clamp(Number(v)||0,0,1));
    }else if(typeof color==='object'&&['r','g','b'].every(k=>Number.isFinite(color[k]))){
      return[clamp(color.r,0,1),clamp(color.g,0,1),clamp(color.b,0,1)];
    }
  }
  if(typeof element==='string')return ELEMENT_TINTS[element.toLowerCase()]??null;
  return null;
}

export function createFlightFx(scene){
  const group=new THREE.Group();group.visible=false;scene.add(group);

  // --- Points pool: wind motes + wingtip trail motes ---------------------
  const pPos=new Float32Array(MAX_POINTS*3),pCol=new Float32Array(MAX_POINTS*3);
  const pVel=new Float32Array(MAX_POINTS*3),pBase=new Float32Array(MAX_POINTS*3);
  const pLife=new Float32Array(MAX_POINTS),pMaxLife=new Float32Array(MAX_POINTS);
  pPos.fill(-999);
  const pGeo=new THREE.BufferGeometry();
  pGeo.setAttribute('position',new THREE.BufferAttribute(pPos,3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color',new THREE.BufferAttribute(pCol,3).setUsage(THREE.DynamicDrawUsage));
  const points=new THREE.Points(pGeo,new THREE.PointsMaterial({
    map:glowTexture(),size:.34,vertexColors:true,transparent:true,opacity:.55,
    depthWrite:false,blending:THREE.AdditiveBlending,sizeAttenuation:true}));
  points.frustumCulled=false;points.renderOrder=5;group.add(points);
  let pHead=0;

  // --- Streak pool: dive speed lines --------------------------------------
  const sPos=new Float32Array(MAX_STREAKS*6),sCol=new Float32Array(MAX_STREAKS*6);
  const sHead=new Float32Array(MAX_STREAKS*3),sVel=new Float32Array(MAX_STREAKS*3);
  const sLife=new Float32Array(MAX_STREAKS),sMaxLife=new Float32Array(MAX_STREAKS);
  const sLen=new Float32Array(MAX_STREAKS),sBase=new Float32Array(MAX_STREAKS);
  for(let i=0;i<MAX_STREAKS;i++){sPos[i*6+1]=-999;sPos[i*6+4]=-999}
  const sGeo=new THREE.BufferGeometry();
  sGeo.setAttribute('position',new THREE.BufferAttribute(sPos,3).setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('color',new THREE.BufferAttribute(sCol,3).setUsage(THREE.DynamicDrawUsage));
  const streaks=new THREE.LineSegments(sGeo,new THREE.LineBasicMaterial({
    vertexColors:true,transparent:true,opacity:.65,
    depthWrite:false,blending:THREE.AdditiveBlending}));
  streaks.frustumCulled=false;streaks.renderOrder=5;group.add(streaks);
  let sHeadIdx=0;

  let windAcc=0,tipAcc=0,streakAcc=0,wasAirborne=false;
  let tint=null,tintKey=''; // cached elemental tint (reparsed only on change)

  function spawnPoint(x,y,z,vx,vy,vz,ttl,r,g,b){
    const i=pHead;pHead=(pHead+1)%MAX_POINTS;const o=i*3;
    pPos[o]=x;pPos[o+1]=y;pPos[o+2]=z;
    pVel[o]=vx;pVel[o+1]=vy;pVel[o+2]=vz;
    pBase[o]=r;pBase[o+1]=g;pBase[o+2]=b;
    pLife[i]=pMaxLife[i]=ttl;
  }
  function spawnStreak(x,y,z,vx,vy,vz,ttl,len,brightness){
    const i=sHeadIdx;sHeadIdx=(sHeadIdx+1)%MAX_STREAKS;const o=i*3;
    sHead[o]=x;sHead[o+1]=y;sHead[o+2]=z;
    sVel[o]=vx;sVel[o+1]=vy;sVel[o+2]=vz;
    sLife[i]=sMaxLife[i]=ttl;sLen[i]=len;sBase[i]=brightness;
  }
  function clear(){
    pLife.fill(0);sLife.fill(0);
    for(let i=0;i<MAX_POINTS;i++)pPos[i*3+1]=-999;
    for(let i=0;i<MAX_STREAKS;i++){sPos[i*6+1]=-999;sPos[i*6+4]=-999}
    pCol.fill(0);sCol.fill(0);
    windAcc=tipAcc=streakAcc=0;
    pGeo.attributes.position.needsUpdate=true;
    pGeo.attributes.color.needsUpdate=true;
    sGeo.attributes.position.needsUpdate=true;
    sGeo.attributes.color.needsUpdate=true;
  }

  function update(dt,t,state={}){
    const{pos,yaw=0,speed=0,airborne=false,gliding=false,dive=false}=state;
    const wingOpen=clamp(state.wingOpen===undefined?(airborne?1:0):state.wingOpen,0,1);
    if(!airborne||!pos){
      if(wasAirborne)clear();
      wasAirborne=false;group.visible=false;
      return;
    }
    wasAirborne=true;group.visible=true;
    const key=String(state.color??'')+'|'+String(state.element??'');
    if(key!==tintKey){tintKey=key;tint=parseTint(state.color,state.element)}
    dt=clamp(dt,0,.05);
    const spd=Math.max(0,Number.isFinite(speed)?speed:0);
    const diveAmt=typeof dive==='boolean'?(dive?1:0):clamp(dive,0,1);
    const fx=Math.sin(yaw),fz=Math.cos(yaw);       // forward
    const rx=Math.cos(yaw),rz=-Math.sin(yaw);      // dragon's left (+x local)
    const cx=pos.x,cy=pos.y+2.2,cz=pos.z;         // body centre height

    // Wind motes: spawned in a disc ahead of the dragon and streaming
    // backwards past her; rate and closing speed scale with airspeed.
    const windRate=clamp((spd-6)*6.5,0,175)+diveAmt*95+(gliding?14:0);
    windAcc+=windRate*dt;
    while(windAcc>=1){
      windAcc-=1;
      const ahead=7+Math.random()*13;
      let lat=(Math.random()*2-1)*7.5;
      const vert=(Math.random()*2-1)*3.2;
      if(Math.hypot(lat,vert)<1.7)lat+=(lat<0?-1:1)*1.9; // keep the body lane clear
      const back=spd*.92+4;
      const bright=.14+Math.random()*.22+diveAmt*.12;
      // Pale cyan-white, lightly tinted toward the dragon's element.
      const wr=tint?bright*(.75+.45*tint[0]):bright*.82;
      const wg=tint?bright*(.82+.35*tint[1]):bright*.95;
      const wb=tint?bright*(.85+.35*tint[2]):bright;
      spawnPoint(
        cx+fx*ahead+rx*lat,cy+vert,cz+fz*ahead+rz*lat,
        -fx*back+rx*lat*.1,vert*.06,-fz*back+rz*lat*.1,
        clamp((ahead+8)/(spd*1.9+5),.35,1.25),
        wr,wg,wb);
    }

    // Wingtip trails: faint motes shed from each tip while gliding or
    // moving fast with wings spread. They hang almost still in world
    // space, so the dragon's motion draws the trail out behind her.
    const tipRate=wingOpen>.45&&(gliding||spd>15)
      ?(gliding?30:clamp((spd-13)*1.7,0,34))*wingOpen:0;
    tipAcc+=tipRate*dt;
    while(tipAcc>=1){
      tipAcc-=1;
      for(const side of[1,-1]){
        const lat=side*5.2*wingOpen;
        const violet=Math.random()<.4;
        const bright=.3+Math.random()*.18;
        // Elemental wingtip trail; untinted keeps cyan/violet membrane mix.
        const tr=tint?bright*(.25+1.15*tint[0]):violet?bright*.62:bright*.45;
        const tg=tint?bright*(.25+1.15*tint[1]):violet?bright*.3:bright*.9;
        const tb=tint?bright*(.25+1.15*tint[2]):bright;
        spawnPoint(
          cx+rx*lat-fx*.1+(Math.random()-.5)*.25,
          pos.y+2.9+(Math.random()-.5)*.2,
          cz+rz*lat-fz*.1+(Math.random()-.5)*.25,
          -fx*spd*.22+rx*side*.35,-.35,-fz*spd*.22+rz*side*.35,
          .55+Math.random()*.35,
          tr,tg,tb);
      }
    }

    // Dive streaks: short lines in an annulus around the dragon, racing
    // backwards. Also a few at very high speed even without a dive flag.
    const streakRate=diveAmt*150+clamp((spd-27)*9,0,70);
    streakAcc+=streakRate*dt;
    while(streakAcc>=1){
      streakAcc-=1;
      const a=Math.random()*Math.PI*2,rad=2.6+Math.random()*5.6;
      const lat=Math.cos(a)*rad,vert=Math.sin(a)*rad*.55;
      const ahead=6+Math.random()*11;
      const back=spd*1.15+11;
      spawnStreak(
        cx+fx*ahead+rx*lat,cy+vert,cz+fz*ahead+rz*lat,
        -fx*back+rx*lat*.16,vert*.1,-fz*back+rz*lat*.16,
        clamp((ahead+7)/(spd*2.1+11),.3,.65),
        1.1+diveAmt*1.9+spd*.02,
        .35+Math.random()*.4+diveAmt*.25);
    }

    // Integrate points; additive blending means fading colour to black
    // fades the particle out. Envelope fades in fast, out slower.
    for(let i=0;i<MAX_POINTS;i++){
      if(pLife[i]<=0)continue;
      pLife[i]-=dt;const o=i*3;
      if(pLife[i]<=0){pPos[o+1]=-999;pCol[o]=pCol[o+1]=pCol[o+2]=0;continue}
      pPos[o]+=pVel[o]*dt;pPos[o+1]+=pVel[o+1]*dt;pPos[o+2]+=pVel[o+2]*dt;
      const age=pMaxLife[i]-pLife[i];
      const env=Math.min(1,age/.16,pLife[i]/.28);
      pCol[o]=pBase[o]*env;pCol[o+1]=pBase[o+1]*env;pCol[o+2]=pBase[o+2]*env;
    }
    pGeo.attributes.position.needsUpdate=true;
    pGeo.attributes.color.needsUpdate=true;

    // Integrate streaks; tail trails the head along its velocity.
    for(let i=0;i<MAX_STREAKS;i++){
      if(sLife[i]<=0)continue;
      sLife[i]-=dt;const o=i*3,so=i*6;
      if(sLife[i]<=0){sPos[so+1]=-999;sPos[so+4]=-999;
        sCol.fill(0,so,so+6);continue}
      sHead[o]+=sVel[o]*dt;sHead[o+1]+=sVel[o+1]*dt;sHead[o+2]+=sVel[o+2]*dt;
      const vlen=Math.hypot(sVel[o],sVel[o+1],sVel[o+2])||1;
      const tl=sLen[i]/vlen;
      sPos[so]=sHead[o];sPos[so+1]=sHead[o+1];sPos[so+2]=sHead[o+2];
      sPos[so+3]=sHead[o]-sVel[o]*tl;
      sPos[so+4]=sHead[o+1]-sVel[o+1]*tl;
      sPos[so+5]=sHead[o+2]-sVel[o+2]*tl;
      const age=sMaxLife[i]-sLife[i];
      const env=Math.min(1,age/.08,sLife[i]/.18)*sBase[i];
      if(tint){ // medium elemental tint on dive streaks
        sCol[so]=env*(.55+.65*tint[0]);sCol[so+1]=env*(.6+.55*tint[1]);
        sCol[so+2]=env*(.62+.55*tint[2]);
      }else{sCol[so]=env*.8;sCol[so+1]=env*.93;sCol[so+2]=env} // head
      sCol[so+3]=0;sCol[so+4]=0;sCol[so+5]=0;              // tail fades out
    }
    sGeo.attributes.position.needsUpdate=true;
    sGeo.attributes.color.needsUpdate=true;
  }

  return{update,group,
    // Introspection for tests/debug: current tint + bounded pool sizes.
    get tint(){return tint?[...tint]:null},
    poolSizes:{points:MAX_POINTS,streaks:MAX_STREAKS}};
}
