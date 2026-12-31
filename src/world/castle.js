import * as THREE from 'three';
import {rnd,tint,merge,rockGeo,canvasTexture,glowPoints} from './noise.js';
export function createCastle(scene){
  const castle=new THREE.Group();castle.position.set(68,30,-175);castle.rotation.y=-.35;castle.scale.setScalar(1.25);scene.add(castle);
  const brick=canvasTexture(128,(g,s)=>{g.fillStyle='#8f88a8';g.fillRect(0,0,s,s);for(let r=0;r<8;r++)for(let c=-1;c<4;c++){const v=165+rnd()*65|0;g.fillStyle=`rgb(${v-8},${v-16},${v+12})`;g.fillRect(c*32+(r%2)*16+1,r*16+1,30,14)}},3);
  const wall=[],roof=[],gold=[],lights=[],halos=[];
  const box=(w,h,d,x,y,z)=>wall.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z).toNonIndexed());
  const pane=(x,y,z,a)=>{lights.push(new THREE.PlaneGeometry(.9,2).rotateY(a).translate(x,y,z).toNonIndexed());if(Math.cos(a)>.5)halos.push(x,y,z+.3)};
  const tower=(x,z,r,h)=>{
    wall.push(new THREE.CylinderGeometry(r,r*1.15,h,14).translate(x,h/2,z).toNonIndexed(),new THREE.CylinderGeometry(r*1.3,r,2,14).translate(x,h+1,z).toNonIndexed());
    for(let i=0;i<10;i++){const a=i*.628;box(.8,1.4,.8,x+Math.cos(a)*r*1.2,h+2.6,z+Math.sin(a)*r*1.2)}
    roof.push(new THREE.ConeGeometry(r*1.25,r*3.6,14).translate(x,h+2+r*1.8,z).toNonIndexed());
    gold.push(new THREE.CylinderGeometry(.08,.2,5,5).translate(x,h+r*3.6+3.5,z).toNonIndexed(),new THREE.SphereGeometry(.5,8,6).translate(x,h+r*3.6+2,z).toNonIndexed());
    for(let y=h*.3;y<h-2;y+=6)for(const a of[-.55,.55])pane(x+Math.sin(a)*(r*1.13),y,z+Math.cos(a)*(r*1.13),a)};
  [[-20,9,4.5,26],[20,9,4.5,26],[-10,-3,3.5,38],[11,-4,3,34],[0,-8,6,50],[-22,-10,3,20],[22,-10,3,20],[-5,9,2.2,20],[5,9,2.2,20]].forEach(t=>tower(...t));
  box(32,18,14,0,9,-4);box(14,30,12,0,15,-8);box(40,10,1.5,0,5,9);
  for(let x=-19;x<=19;x+=2.4)box(1.2,1.4,1.8,x,10.6,9);
  for(const x of[-16,-11,11,16])box(1.4,12,3,x,6,3.5);
  for(let x=-12;x<=12;x+=4)for(const y of[13])pane(x,y,3.1,0);
  roof.push(new THREE.ConeGeometry(11,10,4).rotateY(Math.PI/4).translate(0,23,-2).toNonIndexed());
  const arch=(w,h)=>{const s=new THREE.Shape();s.moveTo(-w,0);s.lineTo(-w,h);s.absarc(0,h,w,Math.PI,0,true);s.lineTo(w,0);return new THREE.ShapeGeometry(s)};
  const add=(geos,m)=>{const o=new THREE.Mesh(merge(geos),m);castle.add(o);return o};
  add(wall,new THREE.MeshLambertMaterial({map:brick,emissive:'#24144a'}));
  add(roof,new THREE.MeshLambertMaterial({color:'#452a86',emissive:'#1c0c40',flatShading:true}));
  add(gold,new THREE.MeshBasicMaterial({color:'#ffd27a'}));
  add(lights,new THREE.MeshBasicMaterial({color:new THREE.Color('#ffc95c').multiplyScalar(2),side:THREE.DoubleSide}));
  const gate=new THREE.Mesh(arch(4,6),new THREE.MeshBasicMaterial({color:new THREE.Color('#a24dff').multiplyScalar(1.8)}));gate.position.set(0,0,9.8);castle.add(gate);
  const door=new THREE.Mesh(arch(2.9,5.4),new THREE.MeshLambertMaterial({color:'#3a2030'}));door.position.set(0,0,9.9);castle.add(door);
  const crag=new THREE.Mesh(tint(rockGeo(32,4).scale(1,1.1,.85),'#6a5f80'),new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}));crag.position.y=-35;castle.add(crag);
  castle.add(glowPoints(halos,'#ffb347',5,.55),glowPoints([-20,30,12,20,30,12,0,60,-6,0,6,12],'#a45bff',26,.45));
  const mist=glowPoints(Array.from({length:70},()=>{const a=rnd()*6.28,r=18+rnd()*22;return[Math.cos(a)*r,-12+rnd()*12,Math.sin(a)*r]}).flat(),'#9d7ae0',24,.13);castle.add(mist);
  const light=new THREE.PointLight('#a24dff',900,70);light.position.set(0,14,22);castle.add(light);
  return t=>{mist.rotation.y=t*.03;light.intensity=900+Math.sin(t*2)*250};
}
