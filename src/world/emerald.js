import * as THREE from 'three';
import {heightAt} from './terrain.js';

// Lush Emerald layer: giant trunks, leafy canopies, bushes and ground leaves.
// Instanced (4 draw calls); seeded, so the forest is the same every visit.
const KEEP=[[-3,22],[0,0],[8,6],[-10,12],[14,-8],[-6,-16],[-28,-22],[-70,-55],[-38,-30],[-34,28],[36,-32],[42,34],
  [-18,20],[24,18],[-26,-14],[18,-24],[-10,28],[24,-14],[0,-49]];
export function createEmerald(scene,colliders){
  let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const spot=(gap,min,max)=>{for(let i=0;i<40;i++){const a=rnd()*6.283,r=min+rnd()*(max-min),x=Math.cos(a)*r,z=Math.sin(a)*r;
    if(heightAt(x,z)>1.3&&KEEP.every(([kx,kz])=>Math.hypot(x-kx,z-kz)>gap))return[x,heightAt(x,z),z]}return null};

  // one "leaf cluster" = many small tilted diamonds, so foliage reads as leaves, not blobs
  const clump=(n,leaf)=>{const v=[],p=new THREE.Vector3(),q=new THREE.Quaternion(),e=new THREE.Euler();
    for(let i=0;i<n;i++){const c=new THREE.Vector3(rnd()*2-1,rnd()*2-1,rnd()*2-1).normalize().multiplyScalar(.45+rnd()*.55);
      q.setFromEuler(e.set(rnd()*6,rnd()*6,rnd()*6));
      for(const[x,z]of[[-1,0],[0,.5],[1,0],[-1,0],[1,0],[0,-.5]]){p.set(x*leaf,0,z*leaf).applyQuaternion(q).add(c);v.push(p.x,p.y,p.z)}}
    const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(v,3));
    g.computeVertexNormals();return g};

  const leafMat=new THREE.MeshLambertMaterial({color:'#ffffff',emissive:'#0f4a12',side:THREE.DoubleSide});
  const greens=['#2fbf3a','#57d63c','#8ee83f','#1f9e55','#3fd07a'].map(c=>new THREE.Color(c));
  const o=new THREE.Object3D();
  const field=(geo,mat,list,tinted)=>{const m=new THREE.InstancedMesh(geo,mat,list.length);
    list.forEach(([x,y,z,sx,sy,sz],i)=>{o.position.set(x,y,z);o.scale.set(sx,sy,sz);o.rotation.set(0,i*2.4,0);o.updateMatrix();
      m.setMatrixAt(i,o.matrix);if(tinted)m.setColorAt(i,greens[(i*7)%greens.length])});
    m.computeBoundingSphere();scene.add(m);return m};

  const trunks=[],crowns=[],bushes=[],plants=[];
  for(let i=0;i<46;i++){const s=spot(9,18,76);if(!s)continue;const[x,y,z]=s,h=15+rnd()*9,r=.7+rnd()*.6;
    trunks.push([x,y+h/2,z,r,h,r]);colliders.push({x,z,r:r*1.1,top:y+h});
    for(let j=0;j<6;j++){const a=rnd()*6.283,d=j?2+rnd()*3:0,k=3+rnd()*2;
      crowns.push([x+Math.cos(a)*d,y+h*(j?.65+rnd()*.35:1),z+Math.sin(a)*d,k,k*.65,k])}}
  for(let i=0;i<420;i++){const s=spot(5,7,78);if(!s)continue;const k=.7+rnd()*1.1;bushes.push([s[0],s[1]+k*.45,s[2],k,k*.75,k])}
  for(let i=0;i<900;i++){const s=spot(2.5,4,76);if(!s)continue;const k=.3+rnd()*.35;plants.push([s[0],s[1]+k*.5,s[2],k,k,k])}

  field(new THREE.CylinderGeometry(.7,1.15,1,9),new THREE.MeshLambertMaterial({color:'#9a5a3c'}),trunks);
  field(clump(170,.2),leafMat,crowns,true);
  field(clump(120,.2),leafMat,bushes,true);
  field(clump(22,.45),leafMat,plants,true);
}
