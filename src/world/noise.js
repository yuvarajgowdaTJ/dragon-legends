import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
const hash=(x,y,z)=>{const s=Math.sin(x*127.1+y*311.7+z*74.7)*43758.5453;return s-Math.floor(s)};
const L=THREE.MathUtils.lerp,f=t=>t*t*(3-2*t);
export function noise(x,y=0,z=0){
  const X=Math.floor(x),Y=Math.floor(y),Z=Math.floor(z),u=f(x-X),v=f(y-Y),w=f(z-Z);
  const h=(a,b,c)=>hash(X+a,Y+b,Z+c),q=c=>L(L(h(0,0,c),h(1,0,c),u),L(h(0,1,c),h(1,1,c),u),v);
  return L(q(0),q(1),w);
}
export const fbm=(x,y=0,z=0)=>noise(x,y,z)*.57+noise(x*2.1,y*2.1,z*2.1)*.29+noise(x*4.3,y*4.3,z*4.3)*.14;
let seed=7;export const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
// colour a geometry by a function of (position y, normal y, noise)
export function paint(geo,fn){
  const g=geo.index?geo.toNonIndexed():geo;g.computeVertexNormals();
  const p=g.attributes.position,n=g.attributes.normal,col=[],c=new THREE.Color();
  for(let i=0;i<p.count;i++){fn(c,p.getY(i),n.getY(i),noise(p.getX(i)*1.7,p.getY(i)*1.7,p.getZ(i)*1.7));col.push(c.r,c.g,c.b)}
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));return g;
}
export const tint=(geo,color)=>paint(geo,(c,y,ny,k)=>c.set(color).multiplyScalar(.85+k*.3));
export const merge=list=>mergeGeometries(list);
export function lumpy(geo,amp,freq){
  const p=geo.attributes.position,v=new THREE.Vector3();
  for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);v.multiplyScalar(1+(fbm(v.x*freq+9,v.y*freq,v.z*freq)-.5)*amp);p.setXYZ(i,v.x,v.y,v.z)}
  return geo;
}
export const rockGeo=(r=1,detail=2)=>paint(lumpy(new THREE.IcosahedronGeometry(r,detail),.7,1.6/r),(c,y,ny,k)=>{
  c.set(ny>.55&&k>.35?'#5f9a45':'#8d89a0').multiplyScalar(.75+k*.45)});
export function canvasTexture(size,draw,repeat=1){
  const cv=document.createElement('canvas');cv.width=cv.height=size;draw(cv.getContext('2d'),size);
  const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeat,repeat);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;
}
export const glowTexture=()=>canvasTexture(64,(g,s)=>{const r=g.createRadialGradient(32,32,0,32,32,32);
  r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.4,'rgba(255,255,255,.35)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,s,s)});
export function glowPoints(positions,color,size,opacity=1){
  const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  return new THREE.Points(g,new THREE.PointsMaterial({map:glowTexture(),color,size,opacity,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
}
