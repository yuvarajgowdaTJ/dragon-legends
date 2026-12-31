import * as THREE from 'three';
import {heightAt,riverX} from './terrain.js';
import {fadeable} from './fade.js';
import {noise,rnd,paint,tint,merge,lumpy,rockGeo} from './noise.js';
export const windTime={value:0};
function material(wind=0,extra){
  const m=new THREE.MeshLambertMaterial({vertexColors:true,emissive:'#1c2f16',emissiveIntensity:1.6,...extra}); // foliage ambient floor
  if(wind){m.onBeforeCompile=s=>{s.uniforms.windTime=windTime;s.vertexShader='uniform float windTime;\n'+s.vertexShader.replace('#include <begin_vertex>',
    `#include <begin_vertex>\nfloat ph=instanceMatrix[3].x*.25+instanceMatrix[3].z*.2;float wa=max(position.y-.1,0.)*${wind.toFixed(3)};transformed.x+=sin(windTime*1.7+ph)*wa;transformed.z+=cos(windTime*1.2+ph)*wa*.5;`)};
    m.customProgramCacheKey=()=>'wind'+wind}
  return fadeable(m);
}
export function scatter(scene,geo,mat,list,shadow){
  const d=new THREE.Object3D();
  for(let q=0;q<4;q++){const part=list.filter(t=>(t.x>0?1:0)+(t.z>0?2:0)===q);if(!part.length)continue;
    const m=new THREE.InstancedMesh(geo,mat,part.length);
    part.forEach((t,i)=>{d.position.set(t.x,t.y,t.z);d.scale.setScalar(t.s);d.rotation.y=t.x*7;d.updateMatrix();m.setMatrixAt(i,d.matrix)});
    m.computeBoundingSphere();m.castShadow=!!shadow;m.receiveShadow=true;scene.add(m)}
}
export const spots=[[-25,20],[40,30],[-45,-20],[45,-15],[-20,-38]];
export function spot(river=11){for(let i=0;;i++){const x=rnd()*164-82,z=rnd()*164-82;
  // V9: keep the Mossy Hollow dungeon entrance clearing tree-free.
  if(Math.hypot(x,z)<82&&Math.abs(x-riverX(z))>river&&Math.hypot(x+8,z-25)>8&&z>-50&&Math.hypot(x+38,z+30)>16&&spots.every(s=>Math.hypot(x-s[0],z-s[1])>4))return[x,z]}}
export function createVegetation(scene,colliders){
  const place=(n,o={})=>{const out=[];while(out.length<n){const[x,z]=spot(o.river);
    if(o.forest&&noise(x*.06,z*.06+7)<o.forest)continue;out.push({x,z,y:heightAt(x,z)-.05,s:(o.min??.7)+rnd()*(o.range??.7)})}return out};
  const trunk=h=>tint(new THREE.CylinderGeometry(.2,.45,h,7,3).translate(0,h/2,0),'#ab7d4f');
  const blob=(r,x,y,z,c,d=1)=>paint(lumpy(new THREE.IcosahedronGeometry(r,d),.45,2.2/r).translate(x,y,z),(col,py,ny,k)=>col.set(c).multiplyScalar(.9+ny*.24+k*.2));
  const pine=merge([trunk(2.5),...[0,1,2,3].map(i=>tint(lumpy(new THREE.ConeGeometry(2.1-i*.38,2.4,11,3),.25,2).translate(0,2.6+i*1.15,0),['#2f9664','#38a86e','#45ba7c','#55cc8c'][i]))]);
  const broad=c=>merge([trunk(3.4),blob(1.8,0,4.3,0,c),blob(1.2,1.4,3.6,.4,c),blob(1.3,-1.2,3.9,-.5,c),blob(1.1,.1,5.6,.3,c)]);
  [[pine,150,.3],[broad('#5cbc4e'),110,.45],[broad('#ff8fc0'),45,.5],[broad('#8f7ae0'),25,.55]].forEach(([geo,n,forest])=>{
    const list=place(n,{forest,range:.8});scatter(scene,geo,material(.012),list,true);
    list.forEach(t=>colliders.push({x:t.x,z:t.z,r:.4*t.s,top:99,thin:true}))});
  const rocks=place(90,{river:5,min:.4,range:1.3});scatter(scene,rockGeo(1),material(0,{flatShading:true}),rocks,true);
  rocks.forEach(t=>colliders.push({x:t.x,z:t.z,r:t.s*.9,top:t.y+t.s*.8,thin:true}));
  scatter(scene,rockGeo(.3,1),material(0,{flatShading:true}),place(350,{river:4,range:1.2}));
  scatter(scene,merge([blob(.6,0,.35,0,'#46aa50'),blob(.42,.55,.25,.1,'#5cbc4e'),blob(.4,-.45,.22,-.2,'#37965a')]),material(.02),place(650,{forest:.35}));
  // Fallen mossy logs: extra ground detail, same instanced draw call style.
  scatter(scene,merge([tint(new THREE.CylinderGeometry(.22,.3,2.6,7).rotateZ(Math.PI/2).translate(0,.24,0),'#96683f'),blob(.4,-.7,.42,.15,'#4fae45'),blob(.34,.8,.4,-.1,'#3e9a48')]),material(0),place(70,{forest:.3,min:.8,range:.7}));
  const tri=(a,w,h,lean,c)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([-w,0,0,w,0,0,lean,h,0],3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(new Array(6).fill(0),2));
    g.rotateY(a);const t=tint(g,c),n=t.attributes.normal;for(let i=0;i<3;i++)n.setXYZ(i,0,1,0);return t};
  const tuft=merge([0,1,2,3,4].map(i=>tri(i*1.3,.07,.5+(i%3)*.18,(i-2)*.12,i%2?'#8fd050':'#5cb040').translate(Math.sin(i*2.5)*.18,0,Math.cos(i*2.5)*.18)));
  scatter(scene,tuft,material(.18,{side:THREE.DoubleSide}),place(9000,{river:6,range:.8}));
  scatter(scene,tuft,material(.14,{side:THREE.DoubleSide}),place(600,{river:4.5,min:1.4}));
  ['#ffd84a','#ff6fae','#c79bff','#ffffff'].forEach(c=>{
    const flower=merge([tint(new THREE.CylinderGeometry(.015,.02,.45,3).translate(0,.22,0),'#3f8a38'),...[0,1,2,3,4].map(i=>tint(new THREE.SphereGeometry(.08,5,3).scale(1,.35,1).translate(Math.cos(i*1.256)*.09,.46,Math.sin(i*1.256)*.09),c)),tint(new THREE.SphereGeometry(.05,5,3).translate(0,.48,0),'#f5a623')]);
    scatter(scene,flower,material(.12),place(320,{forest:.4}))});
}
