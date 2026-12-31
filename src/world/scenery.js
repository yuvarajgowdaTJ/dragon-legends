import * as THREE from 'three';
import {heightAt,riverX} from './terrain.js';
import {fbm,rnd,paint,tint,merge,lumpy,rockGeo,glowPoints,canvasTexture} from './noise.js';
import {createVegetation,scatter,spot,spots,windTime} from './vegetation.js';
import {createCastle} from './castle.js';
export function createScenery(scene){
  const colliders=[],stone=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true,emissive:'#1a1428'});
  const mesh=(g,m,x,y,z,parent=scene)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;parent.add(o);return o};
  createVegetation(scene,colliders);
  function mountain(x,z,r,h,solid){
    const g=new THREE.ConeGeometry(r,h,56,30),p=g.attributes.position;
    for(let i=0;i<p.count;i++){const px=p.getX(i),py=p.getY(i),pz=p.getZ(i),a=Math.atan2(pz,px),u=(py+h/2)/h;
      const k=1+(fbm(Math.cos(a)*3+x,u*4,Math.sin(a)*3+z)-.5)*1.1+(fbm(px*.2,py*.2,pz*.2)-.5)*.45;
      p.setXYZ(i,px*k,py+(fbm(px*.09+x,pz*.09,0)-.5)*h*.22*(u<.98),pz*k)}
    const m=mesh(paint(g,(c,y,ny,k)=>{const u=y/h+.5+(k-.5)*.18;
      if(u>.66&&ny>.15)c.set('#f2f4ff');else if(u<.3&&ny>.3)c.set('#5c9458');else c.set(Math.sin(y*.55+k*3)>0?'#8d81a0':'#756a8c').multiplyScalar(.92+k*.35)}),stone,x,h/2-3,z);
    m.castShadow=false;if(solid)colliders.push({x,z,r:r*.85,top:h-4});
  }
  [[-64,-48,20,36],[-40,-72,24,52],[-10,-82,24,44],[64,-48,17,30]].forEach(m=>mountain(...m,true));
  for(let i=0;i<20;i++){const a=i*.314,r=470+(i%3)*55,x=Math.cos(a)*r,z=Math.sin(a)*r;
    if(Math.abs(a-5.09)>.45)mountain(x,z,42+rnd()*30,55+rnd()*70)}
  // waterfall cliff
  const fx=riverX(-52),rock=rockGeo(1,3);
  mesh(rock,stone,fx,7,-57).scale.set(9,12,6);
  for(let i=0;i<16;i++){const side=i%2?1:-1,s=2.2+rnd()*1.8;mesh(rock,stone,fx+side*(6+rnd()*3),Math.floor(i/2)*2.3,-52-rnd()*3).scale.setScalar(s)}
  colliders.push({x:fx,z:-56,r:8.5,top:19});
  const animateCastle=createCastle(scene);
  const leaf=new THREE.MeshLambertMaterial({color:'#ff9fc4',emissive:'#40202e'});
  // --- Island landmarks / discoveries -------------------------------------
  // One themed landmark per island, set near the rim clear of the landing
  // pad. Each is 1-2 merged meshes (+ a glow sprite where it earns one),
  // parented to the island group so it rides the island's bob. The
  // discoveries array is exported for proximity checks: {x,y,z,r,name}
  // with x/z at the landmark, y at the island top (kept current in
  // update), and r a generous trigger radius around the island.
  const discoveries=[],animatedLandmarks=[];
  const crystalMat=(color,intensity=1.5)=>new THREE.MeshStandardMaterial(
    {color,emissive:color,emissiveIntensity:intensity,roughness:.2,flatShading:true});
  const part=(geo,color,x=0,y=0,z=0,rx=0,ry=0,rz=0)=>
    tint(geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z),color);
  function landmark(kind,s){
    const g=new THREE.Group();g.scale.setScalar(s);
    const add=(geo,mat,x=0,y=0,z=0)=>mesh(geo,mat,x,y,z,g);
    const floater=(geo,mat,y,glow,color,sway=0)=>{
      const o=add(geo,mat,0,y,0);
      animatedLandmarks.push({obj:o,baseY:y,phase:kind*1.7,spin:.45+kind*.07,sway});
      if(glow)g.add(glowPoints([0,y,0],color,glow,.5));
      return o;
    };
    if(kind===0){ // standing stones around a small altar crystal
      const stones=[];
      for(let i=0;i<5;i++){
        const a=i/5*Math.PI*2,h=2+((i*37)%10)/10*1.1;
        stones.push(tint(new THREE.CylinderGeometry(.3,.5,h,5)
          .rotateZ((i%2?.07:-.06)).rotateY(-a)
          .translate(Math.cos(a)*1.45,h/2,Math.sin(a)*1.45),'#8d89a0'));
      }
      stones.push(part(new THREE.CylinderGeometry(.78,.92,.36,9),'#7d718c',0,.18,0));
      stones.push(part(new THREE.CylinderGeometry(.85,.85,.12,9),'#5f9a45',0,.4,0));
      add(merge(stones),stone);
      floater(new THREE.OctahedronGeometry(.34).scale(1,1.9,1),crystalMat('#35e8ff'),1.15,4.5,'#35e8ff');
    }else if(kind===1){ // shrine: stepped plinth, great violet crystal
      add(merge([
        part(new THREE.CylinderGeometry(1.55,1.75,.38,10),'#6a5a8f',0,.19,0),
        part(new THREE.CylinderGeometry(1.1,1.3,.38,10),'#7a5c8f',0,.55,0),
        part(new THREE.TorusGeometry(1.18,.07,6,24),'#e8b94f',0,.76,0,Math.PI/2),
        part(new THREE.CylinderGeometry(.62,.8,.34,8),'#6a5a8f',0,.9,0)]),stone);
      const shards=[0,1,2].map(i=>{
        const a=i*2.1+.5;
        return new THREE.OctahedronGeometry(.26).scale(1,2.2,1).rotateZ(.35)
          .rotateY(-a).translate(Math.cos(a)*.95,1.15,Math.sin(a)*.95);
      });
      add(merge(shards),crystalMat('#b45cff',1.2));
      floater(new THREE.OctahedronGeometry(.62).scale(1,2.1,1),crystalMat('#b45cff',1.7),2.35,7,'#b45cff');
    }else if(kind===2){ // sky arch with a hanging crystal
      add(merge([
        part(new THREE.CylinderGeometry(.34,.48,2.6,7),'#7d718c',-1.55,1.3,0),
        part(new THREE.CylinderGeometry(.34,.48,2.6,7),'#7d718c',1.55,1.3,0),
        part(new THREE.BoxGeometry(.95,.34,.95),'#8d89a0',-1.55,2.72,0),
        part(new THREE.BoxGeometry(.95,.34,.95),'#8d89a0',1.55,2.72,0),
        part(new THREE.TorusGeometry(1.55,.27,8,22,Math.PI),'#8a7aa8',0,2.85,0),
        part(new THREE.CylinderGeometry(.8,.95,.3,9),'#5f9a45',-1.55,.15,0),
        part(new THREE.CylinderGeometry(.8,.95,.3,9),'#5f9a45',1.55,.15,0)]),stone);
      floater(new THREE.OctahedronGeometry(.3).scale(1,1.8,1),crystalMat('#35e8ff'),3.35,4.5,'#35e8ff',1);
    }else if(kind===3){ // ancient nest with three speckled eggs
      const twigs=[part(new THREE.TorusGeometry(1.3,.42,8,20).scale(1,1,.5),'#765034',0,.38,0,Math.PI/2),
        part(new THREE.TorusGeometry(1.05,.3,8,18).scale(1,1,.5),'#8a5a34',0,.62,0,Math.PI/2)];
      for(let i=0;i<9;i++){
        const a=i/9*Math.PI*2;
        twigs.push(tint(new THREE.ConeGeometry(.09,1.5,5).rotateZ(1.15).rotateY(-a)
          .translate(Math.cos(a)*1.35,.55,Math.sin(a)*1.35),i%2?'#765034':'#9a6a3a'));
      }
      add(merge(twigs),stone);
      add(merge([
        part(new THREE.SphereGeometry(.44,12,10).scale(1,1.28,1),'#f1d99a',-.42,.82,.1,0,0,.18),
        part(new THREE.SphereGeometry(.4,12,10).scale(1,1.28,1),'#bfe8ff',.45,.8,-.05,0,0,-.15),
        part(new THREE.SphereGeometry(.36,12,10).scale(1,1.28,1),'#ffc4d6',.02,.95,.48,.14)]),stone);
    }else{ // beacon tower with a burning crystal in a golden ring
      add(merge([
        part(new THREE.CylinderGeometry(.55,.98,3.2,8),'#7d718c',0,1.6,0),
        part(new THREE.CylinderGeometry(1.08,.82,.34,10),'#6a5a8f',0,3.35,0),
        part(new THREE.TorusGeometry(.72,.08,6,20),'#e8b94f',0,2.5,0,Math.PI/2),
        part(new THREE.CylinderGeometry(1.25,1.45,.3,10),'#5f9a45',0,.15,0)]),stone);
      const ring=add(new THREE.TorusGeometry(.88,.07,8,28).rotateX(Math.PI/2),
        new THREE.MeshBasicMaterial({color:new THREE.Color('#ffcf4d').multiplyScalar(1.35)}),0,4.45,0);
      ring.castShadow=false;
      floater(new THREE.OctahedronGeometry(.5).scale(1,1.9,1),crystalMat('#ff9a3d',1.8),4.45,7,'#ff9a3d');
    }
    return g;
  }
  const LANDMARKS=[
    {name:'The Standing Stones',angle:.85},
    {name:'Shrine of the Violet Star',angle:2.55},
    {name:'The Sky Arch',angle:4.25},
    {name:'Ancient Sky Nest',angle:5.69},
    {name:'Beacon of First Light',angle:.85}];
  const islands=[[-62,34,-60,9],[30,44,-95,7],[-85,48,20,12],[5,62,-150,9],[80,36,30,7]].map(([x,y,z,r],i)=>{
    const g=new THREE.Group();g.position.set(x,y,z);scene.add(g);
    mesh(paint(lumpy(new THREE.ConeGeometry(r,r*1.7,18,8),.35,.6).rotateX(Math.PI),(c,py,ny,k)=>c.set('#9a7a90').multiplyScalar(.78+k*.55)),stone,0,-r*.85,0,g);
    mesh(tint(new THREE.CylinderGeometry(r*1.08,r*.96,1.6,18),'#62c25a'),stone,0,.5,0,g);
    for(let i=0;i<4;i++)mesh(lumpy(new THREE.IcosahedronGeometry(r*.22,2),.4,1),leaf,Math.cos(i*1.7)*r*.6,r*.3,Math.sin(i*1.7)*r*.6,g);
    // V5 landing pad: glowing ring + flat disc on top, walkable/landable
    const pad=new THREE.Mesh(new THREE.CylinderGeometry(r*.62,r*.68,.35,24),
      new THREE.MeshLambertMaterial({color:'#7a5c8f'}));
    pad.position.y=1.45;pad.receiveShadow=true;g.add(pad);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(r*.5,.09,8,40).rotateX(Math.PI/2),
      new THREE.MeshBasicMaterial({color:new THREE.Color('#7ff6ff').multiplyScalar(1.5)}));
    ring.position.y=1.68;g.add(ring);
    g.add(glowPoints([0,r*.5,0,0,-r*1.6,0],'#7ff6ff',r*.9,.8));
    // Landmark near the rim (angles sit between the foliage blobs, clear
    // of the pad), facing the island centre.
    const lm=LANDMARKS[i],lx=Math.cos(lm.angle)*r*.72,lz=Math.sin(lm.angle)*r*.72;
    const mark=landmark(i,THREE.MathUtils.clamp(r/9,.78,1.3));
    mark.position.set(lx,1.28,lz);
    mark.rotation.y=Math.atan2(-lx,-lz);
    g.add(mark);
    discoveries.push({x:x+lx,y:y+1.63,z:z+lz,r:Math.max(9,r*1.15),name:lm.name});
    return{g,y,x,z,r:r*.85,topY:()=>g.position.y+1.63}});
  // crystals and glowing plants
  const shard=(r,h,x,z,a)=>new THREE.OctahedronGeometry(r).scale(1,h,1).rotateZ(a).translate(x,r*h*.6,z);
  const cluster=merge([shard(.4,3,0,0,0),shard(.28,2.4,.5,.2,-.4),shard(.25,2.2,-.45,-.1,.45),shard(.2,2,.1,-.5,.2)]);
  ['#b45cff','#35e8ff'].forEach(color=>{
    const list=Array.from({length:22},()=>{const[x,z]=spot(6);return{x,z,y:heightAt(x,z),s:.6+rnd()*.9}});
    scatter(scene,cluster,new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.3,roughness:.2,flatShading:true}),list);
    scene.add(glowPoints(list.flatMap(t=>[t.x,t.y+1,t.z]),color,4.5,.5));
    list.forEach(t=>colliders.push({x:t.x,z:t.z,r:.6*t.s,top:t.y+2*t.s,thin:true}));
    const bulbs=Array.from({length:120},()=>{const[x,z]=spot(5);return{x,z,y:heightAt(x,z),s:.6+rnd()}});
    scatter(scene,new THREE.SphereGeometry(.12,7,5).translate(0,.4,0),new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(1.6)}),bulbs);
  });
  const gem=new THREE.MeshStandardMaterial({color:'#fff2a8',emissive:'#ffcf3d',emissiveIntensity:1.6});
  const crystals=spots.map(([x,z])=>{const c=mesh(new THREE.OctahedronGeometry(.65),gem,x,heightAt(x,z)+1.5,z);c.add(glowPoints([0,0,0],'#ffd85a',4,.8));return c});
  const cloud=(n,color,size,lo,hi)=>{const a=[];for(let i=0;i<n;i++){const[x,z]=spot(3);a.push(x,heightAt(x,z)+lo+rnd()*(hi-lo),z)}const p=glowPoints(a,color,size);scene.add(p);return p};
  const flies=cloud(260,'#fff27a',.6,.6,3.5),motes=cloud(350,'#c9a8ff',.3,1,12);
  // --- Atmospheric clouds / aerial mist -----------------------------------
  // Two pooled Points layers of soft multi-lobe sprites (2 draw calls):
  // a high cloud deck and a lower mist band around island altitude.
  // They drift by slow rotation + sway in update(t); positions are
  // written once here, never per frame.
  const cloudTexture=canvasTexture(128,(ctx,s)=>{
    ctx.clearRect(0,0,s,s);
    for(let i=0;i<16;i++){
      const a=i*2.39996,rad=s*(.1+.22*((i*37)%10)/10);
      const x=s/2+Math.cos(a)*rad,y=s/2+Math.sin(a)*rad*.55,r=s*(.14+.13*((i*53)%10)/10);
      const gr=ctx.createRadialGradient(x,y,0,x,y,r);
      gr.addColorStop(0,'rgba(255,255,255,.34)');
      gr.addColorStop(.6,'rgba(255,255,255,.14)');
      gr.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=gr;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    }
  });
  function aerialClouds(count,size,opacity,color,rMin,rMax,yMin,yMax){
    const pos=new Float32Array(count*3);
    for(let i=0;i<count;i++){
      const a=rnd()*Math.PI*2,rad=rMin+Math.sqrt(rnd())*(rMax-rMin);
      pos[i*3]=Math.cos(a)*rad;
      pos[i*3+1]=yMin+rnd()*(yMax-yMin);
      pos[i*3+2]=Math.sin(a)*rad;
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    const pts=new THREE.Points(geo,new THREE.PointsMaterial({
      map:cloudTexture,color,size,transparent:true,opacity,
      depthWrite:false,sizeAttenuation:true}));
    pts.frustumCulled=false;pts.renderOrder=3;scene.add(pts);
    return pts;
  }
  const highClouds=aerialClouds(90,54,.17,'#ffe3f0',45,235,58,108);
  const aerialMist=aerialClouds(70,30,.11,'#d9c8ff',50,195,24,54);
  return{colliders,crystals,islands,discoveries,update(t){
    windTime.value=t;animateCastle(t);
    islands.forEach(({g,y},i)=>g.position.y=y+Math.sin(t*.5+i*2)*1.2);
    discoveries.forEach((d,i)=>{d.y=islands[i].topY()});
    for(const a of animatedLandmarks){
      a.obj.rotation.y=t*a.spin+a.phase;
      a.obj.position.y=a.baseY+Math.sin(t*1.1+a.phase)*.12;
      if(a.sway)a.obj.rotation.z=Math.sin(t*.9+a.phase)*.08;
    }
    highClouds.rotation.y=t*.004;
    highClouds.position.set(Math.sin(t*.013)*10,Math.sin(t*.05)*1.2,Math.cos(t*.011)*10);
    aerialMist.rotation.y=-t*.0026;
    aerialMist.position.set(Math.cos(t*.009)*7,Math.sin(t*.07+2)*.9,Math.sin(t*.012)*7);
    crystals.forEach((c,i)=>{c.rotation.y=t*2;c.position.y=heightAt(...spots[i])+1.5+Math.sin(t*2+i)*.2});
    flies.position.set(Math.sin(t*.7)*.8,Math.sin(t*1.3)*.4,Math.cos(t*.5)*.8);flies.material.opacity=.65+Math.sin(t*3)*.35;
    motes.position.y=Math.sin(t*.3)*1.5}};
}
