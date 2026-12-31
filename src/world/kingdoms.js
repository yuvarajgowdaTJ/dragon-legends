import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {heightAt} from './terrain.js';
import {FAST_TRAVEL_POINTS} from './regions.js';
import {NPCS,DUNGEONS,TREASURES,COLLECTIBLES,STORY_BOSSES} from '../adventure/core.js';
import {LEGENDARIES} from '../dragon/legendary.js';

// Kingdom landmarks: original low-poly designs, merged to one mesh per colour.
export function createKingdoms(scene,colliders){
  const keep=[...FAST_TRAVEL_POINTS,...NPCS,...TREASURES,...COLLECTIBLES,...STORY_BOSSES,...DUNGEONS].map(p=>[p.x,p.z])
    .concat(DUNGEONS.filter(d=>d.chest).map(d=>[d.chest.x,d.chest.z]),LEGENDARIES.map(d=>[d.eggPos[0],d.eggPos[1]]))
    .filter(([x,z])=>Number.isFinite(x)&&Number.isFinite(z));
  // nearest spot to the wish that keeps R clear of every quest object
  const marks=[];
  const site=(wx,wz,R)=>{for(let d=0;d<90;d+=5)for(let a=0;a<6.28;a+=.4){const x=wx+Math.cos(a)*d,z=wz+Math.sin(a)*d;
    if(Math.hypot(x,z)<395-R&&heightAt(x,z)>1&&keep.every(([kx,kz])=>Math.hypot(x-kx,z-kz)>R))return[x,z]}return null};
  let bag=new Map();
  const add=(color,g,x,y,z,glow=0,ry=0)=>{const k=color+'|'+glow;if(!bag.has(k))bag.set(k,[]);
    bag.get(k).push((g.index?g.toNonIndexed():g).rotateY(ry).translate(x,y,z))};
  const box=(w,h,d)=>new THREE.BoxGeometry(w,h,d),cyl=(a,b,h,n=10)=>new THREE.CylinderGeometry(a,b,h,n),
    cone=(r,h,n=10)=>new THREE.ConeGeometry(r,h,n),ball=r=>new THREE.IcosahedronGeometry(r,1),gem=r=>new THREE.OctahedronGeometry(r);
  // build a landmark at a site, facing the point (fx,fz)
  const place=(name,wish,R,[fx,fz],build)=>{const s=site(...wish,R);if(!s)return;marks.push({name,x:s[0],z:s[1]});const[x,z]=s,y=heightAt(x,z),g=new THREE.Group();
    bag=new Map();const solid=[];build((lx,lz,r,h)=>solid.push([lx,lz,r,h]));
    for(const[k,list]of bag){const[color,glow]=k.split('|');g.add(new THREE.Mesh(mergeGeometries(list),
      new THREE.MeshLambertMaterial({color,emissive:color,emissiveIntensity:+glow,flatShading:true})))}
    const a=Math.atan2(fx-x,fz-z);g.position.set(x,y,z);g.rotation.y=a;scene.add(g);
    for(const[lx,lz,r,h]of solid)colliders.push({x:x+lx*Math.cos(a)+lz*Math.sin(a),z:z-lx*Math.sin(a)+lz*Math.cos(a),r,top:y+h})};
  const tower=(x,z,r,h,wall,roof,glow=0,y=0)=>{add(wall,cyl(r,r*1.15,h),x,y+h/2,z,glow);add(roof,cone(r*1.5,h*.5),x,y+h*1.25,z,glow);
    add('#ffe27a',box(r*.4,r*.8,.3),x,y+h*.7,z+r*1.02,.9)};
  const palm=(x,z)=>{add('#8a5a32',cyl(.3,.5,7,6),x,3.5,z);for(let i=0;i<7;i++){const a=i*.9;
    add('#2f9e44',box(.9,.15,4).translate(0,0,2),x,7,z,.15,a)}};

  // Frozen: crystal ice castle
  place('Ice Castle',[0,-290],26,[0,-222],solid=>{
    add('#cfe9ff',box(30,9,8),0,4.5,0,.25);add('#3f9fe8',box(5,6,.5),0,3,4.2,.5);
    for(const[x,z,r,h]of[[-16,2,3,18],[16,2,3,18],[-8,-3,2.5,24],[8,-3,2.5,24],[0,-6,4,30]]){tower(x,z,r,h,'#e4f4ff','#4fb4f5',.25);solid(x,z,r*1.15,h)}
    for(let x=-12;x<=12;x+=6)solid(x,0,3.5,9);
    for(let i=0;i<30;i++){const x=(i%15)*2.6-18,h=1.5+(i*7%5);add('#a8e6ff',gem(1).scale(1,h,1),x,h*.6,i<15?7+(i%3):-9,.55)}});
  // Volcanic: lavafall cliff and molten pool
  place('Lavafalls',[-285,30],24,[-204,26],solid=>{
    for(let i=0;i<34;i++){const x=(i%9)*4.6-18.4,row=i%4;add('#2a1614',ball(3.5+i*5%4).scale(1,1.5,1),x,row*5,-4-row,.05)}
    for(const[x,w,h]of[[-9,3,17],[0,6,23],[10,3.5,14]]){add('#ff8a12',box(w,h,1),x,h/2,1.5,1.1);add('#ffd21f',box(w*.45,h,.3),x,h/2,2.2,1.4)}
    add('#ff4a0a',cyl(15,15,.5,24),0,.4,9,.9);
    for(let x=-16;x<=16;x+=6.4)solid(x,-4,4.5,22)});
  // Desert: walled city with domed towers, awnings and palms
  place('Desert City',[285,40],30,[218,37],solid=>{
    for(const s of[-1,1]){add('#d9b47a',box(16,8,3),s*13,4,10);for(let x=5;x<=21;x+=4)solid(s*x,10,2.2,8)}
    for(const x of[-22,-6,6,22]){tower(x,10,2.3,14,'#e8c890','#b5452f');solid(x,10,2.6,14)}
    for(let i=0;i<9;i++){const x=(i%5)*8-16,z=-(i/5|0)*9-2,h=6+i*3%7;add('#e3c08a',box(6,h,6),x,h/2,z);
      add('#b5332b',cone(4.6,1.8,4),x,h+.9,z,.15,.785);solid(x,z,3.6,h)}
    for(const x of[-18,-10,10,18])palm(x,16)});
  // Dragon Palace is a real enterable building now (world/palace.js, V9);
  // the old decorative miniature that stood here is gone.
  // Dungeon entrances are real enterable doors now (src/dungeon/
  // dungeons.js, V9 Stage 4) — the old decorative Purple Gate is gone.

  // Sky: red-roofed castles on distant floating isles, ringed by cloud
  for(const[x,y,z,k]of[[-55,78,-205,1.2],[60,70,-215,1],[10,96,-255,1.5]]){
    bag=new Map();add('#8a6a78',cone(13,20,8).rotateX(Math.PI),0,-11,0);add('#5fbf4a',cyl(13.5,13,2,8),0,0,0,.15);
    for(const[tx,tz,r,h]of[[0,0,3,14],[-6,3,2,8],[6,2,2,10],[3,-6,1.8,9]])tower(tx,tz,r,h,'#fff0dc','#d93a3a',.15,1);
    for(let i=0;i<12;i++){const a=i/12*6.28;add('#ffffff',ball(4+i%3).scale(1.4,.7,1),Math.cos(a)*17,-12+i%4,Math.sin(a)*17,.5)}
    const g=new THREE.Group();for(const[key,list]of bag){const[color,glow]=key.split('|');g.add(new THREE.Mesh(mergeGeometries(list),
      new THREE.MeshLambertMaterial({color,emissive:color,emissiveIntensity:+glow,flatShading:true})))}
    g.position.set(x,y,z);g.scale.setScalar(k);scene.add(g)}
  return marks;
}
