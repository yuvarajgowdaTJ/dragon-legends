import * as THREE from 'three';
import {heightAt} from '../world/terrain.js';
import {dungeonAt,interiorBounds} from '../dungeon/core.js';

// Phase 2 polish: pooled dust particles (footsteps / landing / roll),
// a soft blob shadow for grounding, and crystal proximity sparkles.
// One Points draw call, fixed-size ring buffer, zero per-frame allocation.
const MAX=240;
// round soft dot: without a map, points render as flat squares
function dotTexture(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const g=c.getContext('2d'),r=g.createRadialGradient(32,32,0,32,32,32);
  r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.55,'rgba(255,255,255,.8)');r.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=r;g.fillRect(0,0,64,64);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}

export function createEffects(scene){
  const pos=new Float32Array(MAX*3),col=new Float32Array(MAX*3);
  const vel=new Float32Array(MAX*3),life=new Float32Array(MAX),maxLife=new Float32Array(MAX);
  const base=new Float32Array(MAX*3);
  pos.fill(-999);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.BufferAttribute(col,3));
  const mat=new THREE.PointsMaterial({map:dotTexture(),size:.34,vertexColors:true,transparent:true,
    opacity:.55,depthWrite:false,sizeAttenuation:true});
  const points=new THREE.Points(geo,mat);points.frustumCulled=false;scene.add(points);
  let head=0;
  const c=new THREE.Color();
  function spawn(x,y,z,vx,vy,vz,ttl,hex){
    const i=head;head=(head+1)%MAX;
    pos.set([x,y,z],i*3);vel.set([vx,vy,vz],i*3);
    life[i]=maxLife[i]=ttl;c.set(hex);base.set([c.r,c.g,c.b],i*3);
  }
  // Blob shadow: grounds the hero even where the sun shadow is soft/absent.
  const blob=new THREE.Mesh(new THREE.CircleGeometry(.62,24).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color:'#1a1030',transparent:true,opacity:.32,depthWrite:false}));
  blob.renderOrder=1;scene.add(blob);

  let strideAcc=0,side=1,sparkleT=0;
  return{
    // Called every frame from main with hero position + motion state.
    update(dt,t,hero,motion,crystals){
      // Footstep dust: one puff per stride, alternating feet. Returns true on a step frame (for audio sync).
      let stepped=false;
      if(motion.grounded&&motion.speed>1.2&&!motion.rolling){
        strideAcc+=motion.speed*dt;
        const stride=motion.sprinting?3.4:2.4;
        if(strideAcc>stride){
          strideAcc=0;side=-side;stepped=true;
          const a=hero.rotation.y,ox=Math.cos(a)*.24*side,oz=-Math.sin(a)*.24*side;
          for(let i=0;i<3;i++)
            spawn(hero.position.x+ox+(Math.random()-.5)*.2,hero.position.y+.12,
              hero.position.z+oz+(Math.random()-.5)*.2,
              -Math.sin(a)*motion.speed*.12+(Math.random()-.5)*.6,.7+Math.random()*.5,
              -Math.cos(a)*motion.speed*.12+(Math.random()-.5)*.6,.45+Math.random()*.25,'#d8c9a8');
        }
      }else strideAcc=Math.min(strideAcc,1);
      // Crystal proximity sparkle: gentle motes when a crystal is near.
      sparkleT-=dt;
      if(crystals&&sparkleT<=0){
        sparkleT=.12;
        for(const cr of crystals){
          if(!cr.visible)continue;
          const d=Math.hypot(cr.position.x-hero.position.x,cr.position.z-hero.position.z);
          if(d<7)spawn(cr.position.x+(Math.random()-.5)*1.2,cr.position.y+(Math.random()-.5)*.8,
            cr.position.z+(Math.random()-.5)*1.2,0,.5+Math.random()*.4,0,.7,'#ffe98a');
        }
      }
      // Integrate pool; fade by shrinking colour toward fog-ish grey.
      for(let i=0;i<MAX;i++){
        if(life[i]<=0)continue;
        life[i]-=dt;
        if(life[i]<=0){pos[i*3+1]=-999;continue}
        vel[i*3+1]-=1.6*dt;                       // dust settles, sparkles drift
        vel[i*3]*=1-2.2*dt;vel[i*3+2]*=1-2.2*dt;  // drag
        pos[i*3]+=vel[i*3]*dt;pos[i*3+1]+=vel[i*3+1]*dt;pos[i*3+2]+=vel[i*3+2]*dt;
        const f=life[i]/maxLife[i];
        col[i*3]=base[i*3]*f+.45*(1-f);col[i*3+1]=base[i*3+1]*f+.42*(1-f);col[i*3+2]=base[i*3+2]*f+.45*(1-f);
      }
      geo.attributes.position.needsUpdate=true;
      geo.attributes.color.needsUpdate=true;
      // Blob shadow follows ground, fades/shrinks with height above it.
      const dgFx=dungeonAt(hero.position.x,hero.position.z);
      const gy=dgFx?interiorBounds(dgFx).floorY:heightAt(hero.position.x,hero.position.z);
      const h=Math.max(0,hero.position.y-gy);
      blob.position.set(hero.position.x,gy+.04,hero.position.z);
      const s=THREE.MathUtils.clamp(1-h*.06,.45,1);
      blob.scale.setScalar(s);
      blob.material.opacity=.32*s;
      return stepped;
    },
    burst(p,n,speed,hex,up=1.4){           // landing ring / roll trail
      for(let i=0;i<n;i++){
        const a=i/n*Math.PI*2+Math.random()*.4,r=speed*(.6+Math.random()*.7);
        spawn(p.x+Math.cos(a)*.3,p.y+.15,p.z+Math.sin(a)*.3,
          Math.cos(a)*r,up*Math.random(),Math.sin(a)*r,.5+Math.random()*.35,hex);
      }
    }
  };
}
