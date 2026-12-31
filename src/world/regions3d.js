import * as THREE from 'three';
import {heightAt,VOLCANO,FROZEN_LAKE,LAVA_CHANNEL,padById} from './terrain.js';
import {REGIONS,SKY_ISLANDS,regionAt} from './regions.js';
import {paint,tint,merge,lumpy,rockGeo,glowPoints,canvasTexture} from './noise.js';

// V7 regional scenery: one culled group per region, built from merged and
// instanced shaped geometry (a handful of draw calls per region). Major
// structures register {x,z,r,top} colliders; scatter (trees, cacti,
// crystals) deliberately does not, to keep the controller's collider loop
// cheap. Sky shrines get no colliders either: a collider column would
// block the player on the ground far below the island.
//
// createRegions(scene, colliders, islands)
//   islands: scenery.js island list [{g,y,x,z,r,topY}] (optional; shrines
//   and waterfalls parent to island groups so they ride the bob).
// Returns {group, groups, landmarks, update(dt,t,playerPos), dispose()}.

let seed=1234567;
const rng=()=>(seed=(seed*16807)%2147483647)/2147483647;
const slopeAt=(x,z)=>{const e=2;
  return Math.hypot(heightAt(x+e,z)-heightAt(x-e,z),heightAt(x,z+e)-heightAt(x,z-e))/(2*e)};
function segDist(x,z,ax,az,bx,bz){
  const dx=bx-ax,dz=bz-az,t=THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz),0,1);
  return Math.hypot(x-(ax+dx*t),z-(az+dz*t));
}
const CORRIDOR_SEGS=[[0,0,0,-235],[0,0,-235,30],[0,0,235,40]];
const PADS_AVOID=['frozen-center','frozen-castle','ice-cave','volcanic-ft','volcano-cave',
  'desert-center','pyramid-a','pyramid-b','desert-temple','treasure','emerald-ruins','emerald-cave']
  .map(id=>{const p=padById(id);return{x:p.x,z:p.z,r:p.r*.8}})
  // V9 Stage 4: keep every dungeon entrance facade + approach clear.
  .concat([[-38,-30],[34,-268],[-268,58],[268,72]].map(([x,z])=>({x,z,r:19})));

export function createRegions(scene,colliders=[],islands=[]){
  const group=new THREE.Group();group.name='regions';
  scene.add(group);
  const groups={},landmarks=[],addedColliders=[],extraRoots=[];
  for(const r of REGIONS){const g=new THREE.Group();g.name='region-'+r.id;group.add(g);groups[r.id]=g}
  const landmark=(name,region,x,z,y=heightAt(x,z))=>landmarks.push({name,region,x,y,z});
  const collider=(x,z,r,top)=>{const c={x,z,r,top};colliders.push(c);addedColliders.push(c)};

  const stone=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true,emissive:'#2b2438'});
  const smooth=new THREE.MeshLambertMaterial({vertexColors:true,emissive:'#24331f'});
  const basicVC=new THREE.MeshBasicMaterial({vertexColors:true});
  const crystalMat=color=>new THREE.MeshStandardMaterial(
    {color,emissive:color,emissiveIntensity:.8,roughness:.3,flatShading:true});
  const part=(geo,color,x=0,y=0,z=0,rx=0,ry=0,rz=0)=>
    tint(geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z),color);
  const mesh=(parent,geo,mat,x=0,y=0,z=0,ry=0)=>{
    const o=new THREE.Mesh(geo,mat);o.position.set(x,y,z);o.rotation.y=ry;
    o.castShadow=o.receiveShadow=true;parent.add(o);return o};
  function instanced(parent,geo,mat,list,shadow=false){
    if(!list.length)return null;
    const m=new THREE.InstancedMesh(geo,mat,list.length),d=new THREE.Object3D();
    list.forEach((t,i)=>{d.position.set(t.x,t.y,t.z);
      d.rotation.set(t.rx||0,t.ry||0,t.rz||0);
      d.scale.set(t.s,t.s*(t.sy||1),t.s);d.updateMatrix();m.setMatrixAt(i,d.matrix)});
    m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();
    m.castShadow=shadow;m.receiveShadow=true;parent.add(m);return m;
  }
  // Rejection-sample scatter points on walkable-ish ground, clear of
  // building pads, corridor centrelines and caller-supplied keep-outs.
  function scatter(cx,cz,radius,count,o={}){
    const out=[];let guard=count*40;
    while(out.length<count&&guard-->0){
      const a=rng()*Math.PI*2,d=(o.minR||0)+Math.sqrt(rng())*(radius-(o.minR||0));
      const x=cx+Math.cos(a)*d,z=cz+Math.sin(a)*d,y=heightAt(x,z);
      if(y<(o.minH??2.5)||y>(o.maxH??40))continue;
      if(o.region&&regionAt(x,z).id!==o.region)continue; // no leaking into neighbour regions
      if(slopeAt(x,z)>(o.maxSlope??.55))continue;
      if(PADS_AVOID.some(p=>Math.hypot(x-p.x,z-p.z)<p.r))continue;
      if(CORRIDOR_SEGS.some(s=>segDist(x,z,...s)<9))continue;
      if((o.avoid||[]).some(p=>Math.hypot(x-p.x,z-p.z)<p.r))continue;
      out.push({x,y:y-.15,z,s:(o.minS??.8)+rng()*((o.maxS??1.6)-(o.minS??.8)),
        ry:rng()*Math.PI*2,sy:.85+rng()*.4});
    }
    return out;
  }
  const archDoor=(w,h,color)=>{ // flat arched doorway shape, base at y=0
    const s=new THREE.Shape();s.moveTo(-w,0);s.lineTo(-w,h);
    s.absarc(0,h,w,Math.PI,0,true);s.lineTo(w,0);s.closePath();
    return tint(new THREE.ShapeGeometry(s,10),color);
  };
  const rockCluster=(color,n=5,spread=3,s=1.6)=>merge(Array.from({length:n},(_,i)=>
    part(lumpy(new THREE.IcosahedronGeometry(s*(.6+rng()*.8),1),.5,1.4),color,
      (rng()-.5)*spread*2,s*.4,(rng()-.5)*spread*2,0,rng()*3,0)));

  // ============================ FROZEN PEAKS ==============================
  {
    const g=groups.frozen;
    // Ice castle on its pad, facing the region centre.
    const pad=padById('frozen-castle'),baseY=heightAt(pad.x,pad.z);
    const ry=Math.atan2(0-pad.x,-235-pad.z),castle=new THREE.Group();
    castle.position.set(pad.x,baseY-.5,pad.z);castle.rotation.y=ry;g.add(castle);
    const wall=[],roof=[],win=[];
    wall.push(part(new THREE.BoxGeometry(17,15,13),'#cfe4f4',0,7.5,0));
    wall.push(part(new THREE.BoxGeometry(12,7,10),'#dceefb',0,18.5,-1));
    for(let i=-4;i<=4;i++){ // battlements
      wall.push(part(new THREE.BoxGeometry(1.1,1.6,1.1),'#eef6ff',i*2,15.8,6.2));
      wall.push(part(new THREE.BoxGeometry(1.1,1.6,1.1),'#eef6ff',i*2,15.8,-6.2));
    }
    const towers=[[-9,6,2.7,23],[9,6,2.7,23],[-9,-6,2.7,20],[9,-6,2.7,20],[0,-3,4,32]];
    for(const[tx,tz,tr,th]of towers){
      wall.push(part(new THREE.CylinderGeometry(tr,tr*1.18,th,12),'#c4dcf2',tx,th/2,tz));
      roof.push(part(new THREE.ConeGeometry(tr*1.45,tr*3.4,12),'#7fb8e8',tx,th+tr*1.7,tz));
      roof.push(part(new THREE.OctahedronGeometry(.5).scale(1,2.2,1),'#bfe8ff',tx,th+tr*3.4+.8,tz));
      const wx=pad.x+tx*Math.cos(ry)+tz*Math.sin(ry),wz=pad.z-tx*Math.sin(ry)+tz*Math.cos(ry);
      collider(wx,wz,tr*1.1,baseY+th);
    }
    wall.push(archDoor(2.6,5.5,'#274b6b').translate(0,.2,6.56));
    wall.push(part(new THREE.TorusGeometry(2.9,.45,7,16,Math.PI),'#eef6ff',0,5.7,6.6));
    for(let i=0;i<7;i++)wall.push(part(new THREE.ConeGeometry(.9,3.5+rng()*3,6),
      '#a8d4f2',(rng()-.5)*22,1.2,8.5+rng()*3,(rng()-.5)*.4,0,(rng()-.5)*.4)); // ice spikes
    for(const[wx,wy,wz]of[[-5,10,6.56],[5,10,6.56],[0,19,4.06],[-3,13,6.56],[3,13,6.56]])
      win.push(part(new THREE.PlaneGeometry(1,2.2),'#ffe9a8',wx,wy,wz));
    mesh(castle,merge(wall),stone);mesh(castle,merge(roof),stone);
    const winMesh=mesh(castle,merge(win),basicVC);winMesh.castShadow=false;
    collider(pad.x,pad.z,8.5,baseY+15);
    landmark('Ice Castle','frozen',pad.x,pad.z,baseY);

    // Ice cave: torus arch + rock shoulders + icicles + dark mouth.
    const cave=padById('ice-cave'),cy=heightAt(cave.x,cave.z);
    const cry=Math.atan2(0-cave.x,-235-cave.z),caveG=new THREE.Group();
    caveG.position.set(cave.x,cy-.4,cave.z);caveG.rotation.y=cry;g.add(caveG);
    const caveParts=[
      part(new THREE.TorusGeometry(6,1.9,9,20,Math.PI),'#bfe0f4',0,.5,0),
      part(lumpy(new THREE.IcosahedronGeometry(4.4,1),.45,1.2),'#9fc6e4',-6.4,2.2,-1),
      part(lumpy(new THREE.IcosahedronGeometry(4,1),.45,1.2),'#9fc6e4',6.4,2,-1),
      part(lumpy(new THREE.IcosahedronGeometry(5.4,1),.4,1),'#cfe8fa',0,7.6,-2.4),
      archDoor(4.6,4.2,'#0e2438').translate(0,0,-1.6),
    ];
    for(let i=0;i<9;i++){const a=.35+i/8*(Math.PI-.7);
      caveParts.push(part(new THREE.ConeGeometry(.32,1.6+rng()*1.8,6),'#dff2ff',
        Math.cos(a)*5.6,Math.sin(a)*5.6+.4,.9,Math.PI,0,0));}
    mesh(caveG,merge(caveParts),stone);
    caveG.add(glowPoints([0,2.4,-1],'#7fd4ff',7,.55));
    collider(cave.x-Math.cos(cry)*6.4,cave.z+Math.sin(cry)*6.4,3,cy+7);
    collider(cave.x+Math.cos(cry)*6.4,cave.z-Math.sin(cry)*6.4,3,cy+7);
    landmark('Ice Cave','frozen',cave.x,cave.z,cy);

    // Frozen lake disc with crack texture + shore ice shards.
    const crackTex=canvasTexture(256,(ctx,s)=>{
      ctx.fillStyle='#bfe6fa';ctx.fillRect(0,0,s,s);
      ctx.strokeStyle='rgba(255,255,255,.75)';ctx.lineWidth=1.4;
      for(let i=0;i<42;i++){let x=s/2+(rng()-.5)*40,y=s/2+(rng()-.5)*40;
        ctx.beginPath();ctx.moveTo(x,y);
        for(let j=0;j<5;j++){x+=(rng()-.5)*70;y+=(rng()-.5)*70;ctx.lineTo(x,y)}ctx.stroke()}
    });
    var lakeMat=new THREE.MeshStandardMaterial({map:crackTex,roughness:.18,metalness:.05,
      transparent:true,opacity:.94,emissive:'#6fb6d8',emissiveIntensity:.12});
    const lake=mesh(g,new THREE.CircleGeometry(FROZEN_LAKE.r,40).rotateX(-Math.PI/2),
      lakeMat,FROZEN_LAKE.x,FROZEN_LAKE.y+.16,FROZEN_LAKE.z);
    lake.castShadow=false;
    const shard=merge([part(new THREE.ConeGeometry(.7,2.6,5),'#dff2ff',0,1.1,0,0,0,.22),
      part(new THREE.ConeGeometry(.5,1.8,5),'#bfe0f4',.7,.8,.3,0,0,-.3)]);
    instanced(g,shard,stone,Array.from({length:46},(_,i)=>{
      const a=i/46*Math.PI*2+rng()*.1,d=FROZEN_LAKE.r+1+rng()*4;
      const x=FROZEN_LAKE.x+Math.cos(a)*d,z=FROZEN_LAKE.z+Math.sin(a)*d;
      return{x,y:heightAt(x,z)-.2,z,s:.7+rng()*1.1,ry:rng()*6}}));
    landmark('Frozen Lake','frozen',FROZEN_LAKE.x,FROZEN_LAKE.z,FROZEN_LAKE.y);

    // Snow pines + snow rocks.
    const pine=merge([
      part(new THREE.CylinderGeometry(.22,.42,2.4,7),'#7d5a3e',0,1.2,0),
      ...[0,1,2].map(i=>paint(lumpy(new THREE.ConeGeometry(2-i*.45,2.6,10,2),.22,2)
        .translate(0,3+i*1.35,0),(c,y,ny,k)=>
        c.set(ny>.45?'#e8f4fc':'#2c6e52').multiplyScalar(.8+k*.35)))]);
    instanced(g,pine,stone,scatter(0,-235,155,240,{region:'frozen',minR:26,maxSlope:.6,maxH:36,
      avoid:[{x:FROZEN_LAKE.x,z:FROZEN_LAKE.z,r:30}]}),true);
    instanced(g,tint(rockGeo(1.1,1),'#aebfd2'),stone,
      scatter(0,-235,165,90,{region:'frozen',minR:20,maxSlope:.8,maxH:40,minS:.6,maxS:2.2}));
  }

  // ============================ EMBERFALL =================================
  let lavaTex,craterMat;
  {
    const g=groups.volcanic;
    // Lava river ribbon following the channel profile.
    lavaTex=canvasTexture(128,(ctx,s)=>{
      ctx.fillStyle='#e64d00';ctx.fillRect(0,0,s,s);
      for(let i=0;i<260;i++){const v=rng();
        ctx.fillStyle=v>.6?'#ffb02a':v>.3?'#ff7a1a':'#8a2400';
        ctx.beginPath();ctx.ellipse(rng()*s,rng()*s,3+rng()*13,2+rng()*5,rng()*.6,0,7);ctx.fill()}
    },1);
    lavaTex.repeat.set(1,14);
    const pts=[];
    for(let i=0;i<LAVA_CHANNEL.length-1;i++){
      const[ax,az]=LAVA_CHANNEL[i],[bx,bz]=LAVA_CHANNEL[i+1];
      const steps=Math.max(2,Math.round(Math.hypot(bx-ax,bz-az)/4));
      for(let j=(i?1:0);j<=steps;j++)pts.push([ax+(bx-ax)*j/steps,az+(bz-az)*j/steps]);
    }
    const pos=[],uv=[],idx=[];
    pts.forEach(([x,z],i)=>{
      const[px,pz]=pts[Math.max(0,i-1)],[nx,nz]=pts[Math.min(pts.length-1,i+1)];
      let dx=nx-px,dz=nz-pz;const L=Math.hypot(dx,dz)||1;dx/=L;dz/=L;
      const w=1.7,y=heightAt(x,z)+.34;
      pos.push(x-dz*w,y,z+dx*w,x+dz*w,y,z-dx*w);uv.push(0,i*.55,1,i*.55);
      if(i<pts.length-1){const a=i*2;idx.push(a,a+2,a+1,a+1,a+2,a+3)}
    });
    const lavaGeo=new THREE.BufferGeometry();
    lavaGeo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    lavaGeo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    lavaGeo.setIndex(idx);lavaGeo.computeVertexNormals();
    const river=mesh(g,lavaGeo,new THREE.MeshBasicMaterial({map:lavaTex}));
    river.castShadow=false;
    // Crater lava pool + glow.
    craterMat=new THREE.MeshBasicMaterial({color:'#ff7a1a'});
    const pool=mesh(g,new THREE.CircleGeometry(10.5,28).rotateX(-Math.PI/2),
      craterMat,VOLCANO.x,VOLCANO.craterY+.5,VOLCANO.z);
    pool.castShadow=false;
    g.add(glowPoints([VOLCANO.x,VOLCANO.craterY+4,VOLCANO.z,
      -232,heightAt(-232,-20)+3,-20,-210,heightAt(-210,-40)+3,-40],'#ff8a2a',16,.5));
    landmark('Emberfall Crater','volcanic',VOLCANO.x,VOLCANO.z,VOLCANO.craterY);

    // Dark cave at the end of the lava channel, facing east.
    const cave=padById('volcano-cave'),cy=heightAt(cave.x,cave.z),caveG=new THREE.Group();
    caveG.position.set(cave.x,cy-.4,cave.z);caveG.rotation.y=Math.PI/2;g.add(caveG);
    mesh(caveG,merge([
      part(new THREE.TorusGeometry(5.2,2,8,18,Math.PI),'#3a3238',0,.4,0),
      part(lumpy(new THREE.IcosahedronGeometry(4.6,1),.5,1.1),'#2c262c',-5.6,2.4,-1.4),
      part(lumpy(new THREE.IcosahedronGeometry(4.2,1),.5,1.1),'#2c262c',5.6,2.2,-1.4),
      part(lumpy(new THREE.IcosahedronGeometry(5.6,1),.45,1),'#443a40',0,6.8,-2.6),
      archDoor(4,3.8,'#120a08').translate(0,0,-1.4),
      part(new THREE.OctahedronGeometry(.55).scale(1,2.4,1),'#ff7a2a',4.6,1.4,1.6,0,0,.3),
      part(new THREE.OctahedronGeometry(.4).scale(1,2.2,1),'#b45cff',-4.8,1.1,1.8,0,0,-.3),
    ]),stone);
    caveG.add(glowPoints([0,2,-.8],'#ff8a2a',6,.6));
    collider(cave.x,cave.z-5.6,3,cy+7);collider(cave.x,cave.z+5.6,3,cy+7);
    landmark('Ember Cave','volcanic',cave.x,cave.z,cy);

    // Glowing crystals, dead trees, basalt rocks, obsidian spikes.
    const crystal=merge([0,1,2].map(i=>new THREE.OctahedronGeometry(.42-i*.09)
      .scale(1,2.6-i*.4,1).rotateZ((i-1)*.38).translate((i-1)*.5,.72,0)));
    const channelAvoid=LAVA_CHANNEL.map(([x,z])=>({x,z,r:11}));
    // Rock mound under each cluster so crystals grow out of the ground
    // instead of reading as flat floating shards on slopes.
    const crystalBase=tint(rockGeo(.85,1).scale(1,.45,1),'#554a52');
    for(const [color,count,minR] of [['#e86a1e',55,34],['#9a4ae0',40,40]]){
      const list=scatter(-235,30,150,count,
        {region:'volcanic',minR,maxSlope:.65,avoid:channelAvoid,minS:.55,maxS:1.05});
      instanced(g,crystalBase,stone,list);
      instanced(g,crystal,crystalMat(color),list);
    }
    const deadTree=merge([
      part(new THREE.CylinderGeometry(.14,.4,3.6,6),'#7d6c5a',0,1.8,0,0,0,.07),
      part(new THREE.CylinderGeometry(.05,.13,2.2,5),'#7d6c5a',.8,3.6,0,0,0,-.85),
      part(new THREE.CylinderGeometry(.04,.11,1.9,5),'#8d7c68',-.7,4,0,.3,0,.95),
      part(new THREE.CylinderGeometry(.04,.1,1.6,5),'#7d6c5a',.25,4.6,.2,-.5,0,-.45),
    ]);
    instanced(g,deadTree,stone,scatter(-235,30,150,80,
      {region:'volcanic',minR:58,maxSlope:.5,avoid:channelAvoid}),true);
    instanced(g,tint(rockGeo(1.2,1),'#5d5158'),stone,
      scatter(-235,30,165,90,{region:'volcanic',minR:30,maxSlope:.85,minS:.6,maxS:2.6}));
    instanced(g,part(lumpy(new THREE.ConeGeometry(1,4.2,9,4),.35,1.4),'#5a4d63',0,1.7,0,0,0,.12),stone,
      scatter(-235,30,150,42,{region:'volcanic',minR:44,maxSlope:.7,avoid:channelAvoid}));
  }

  // ============================ SUNSCAR DESERT ============================
  {
    const g=groups.desert;
    const pyramid=(padId,radius,height,name)=>{
      const pad=padById(padId),baseY=heightAt(pad.x,pad.z);
      const ry=Math.atan2(235-pad.x,40-pad.z);
      const geo=paint(new THREE.ConeGeometry(radius,height,4,6).rotateY(Math.PI/4),
        (c,y,ny,k)=>{const band=Math.sin(y*1.35)>0;
          c.set(band?'#dfc084':'#cda869').multiplyScalar(.85+k*.3)});
      mesh(g,geo,stone,pad.x,baseY+height/2-1.6,pad.z,ry);
      mesh(g,part(new THREE.ConeGeometry(radius*.16,height*.16,4),'#ffd27a',0,0,0,0,Math.PI/4,0),
        stone,pad.x,baseY+height-1.6-height*.08+height*.08,pad.z,ry);
      // Entrance + steps on the side facing the desert centre.
      const ex=pad.x+Math.sin(ry)*radius*.66,ez=pad.z+Math.cos(ry)*radius*.66;
      const door=new THREE.Group();door.position.set(ex,baseY-.6,ez);door.rotation.y=ry;g.add(door);
      mesh(door,merge([
        archDoor(1.9,3.6,'#241708').translate(0,.4,.4),
        part(new THREE.BoxGeometry(5.4,1,1.6),'#cda869',0,5.6,.2),
        part(new THREE.BoxGeometry(6.4,.7,2.6),'#dfc084',0,.35,1.4),
        part(new THREE.BoxGeometry(5,.7,2),'#e8cc90',0,1,1),
        part(new THREE.CylinderGeometry(.55,.75,5.4,8),'#dfc084',-3.1,2.7,.6),
        part(new THREE.CylinderGeometry(.55,.75,5.4,8),'#dfc084',3.1,2.7,.6),
      ]),stone);
      collider(pad.x,pad.z,radius*.8,baseY+height-1.6);
      landmark(name,'desert',pad.x,pad.z,baseY);
    };
    pyramid('pyramid-a',27,24,'Pyramid of the Sun');
    pyramid('pyramid-b',21,18,'Pyramid of the Moon');

    // Temple: stepped platform, pillar rows (some broken), altar crystal.
    const tp=padById('desert-temple'),ty=heightAt(tp.x,tp.z),temple=new THREE.Group();
    temple.position.set(tp.x,ty-.4,tp.z);temple.rotation.y=.6;g.add(temple);
    const tParts=[
      part(new THREE.CylinderGeometry(11,12.4,1.2,8),'#d8ba7e',0,.6,0),
      part(new THREE.CylinderGeometry(9,10,1.1,8),'#e2c48c',0,1.7,0),
      part(new THREE.BoxGeometry(3.4,1.6,2.2),'#cda869',0,3,0),
      part(new THREE.BoxGeometry(15,.9,1.4),'#d8ba7e',0,9.4,-5),
      part(new THREE.BoxGeometry(15,.9,1.4),'#d8ba7e',0,9.4,5),
    ];
    const pillarH=[7,7,3.4,7,7,4.6,7,2.6];
    pillarH.forEach((ph,i)=>{
      const px=-6.3+(i%4)*4.2,pz=i<4?-5:5;
      tParts.push(part(new THREE.CylinderGeometry(.62,.78,ph,9),'#e8cc90',px,2.2+ph/2,pz));
      if(ph>6)tParts.push(part(new THREE.BoxGeometry(1.7,.7,1.7),'#d8ba7e',px,2.2+ph+.35,pz));
      const wx=tp.x+px*Math.cos(.6)+pz*Math.sin(.6),wz=tp.z-px*Math.sin(.6)+pz*Math.cos(.6);
      collider(wx,wz,.95,ty+2.2+ph);
    });
    mesh(temple,merge(tParts),stone);
    const altarCrystal=mesh(temple,new THREE.OctahedronGeometry(.8).scale(1,1.9,1),
      crystalMat('#ffcf3d'),0,5.2,0);
    altarCrystal.castShadow=false;
    temple.add(glowPoints([0,5.4,0],'#ffd85a',8,.55));
    collider(tp.x,tp.z,3,ty+3.8);
    landmark('Sun Temple','desert',tp.x,tp.z,ty);

    // Treasure chamber entrance with guardian statues.
    const tr=padById('treasure'),try_=heightAt(tr.x,tr.z),tG=new THREE.Group();
    const tryRy=Math.atan2(235-tr.x,40-tr.z);
    tG.position.set(tr.x,try_-.4,tr.z);tG.rotation.y=tryRy;g.add(tG);
    const guardian=sx=>[
      part(new THREE.SphereGeometry(1.5,10,8).scale(1,.75,1.7),'#cda869',sx,1.1,2.6),
      part(new THREE.SphereGeometry(.85,10,8),'#dfc084',sx,2.6,4.4),
      part(new THREE.ConeGeometry(.28,.9,5),'#cda869',sx-.45,3.6,4.3,0,0,.25),
      part(new THREE.ConeGeometry(.28,.9,5),'#cda869',sx+.45,3.6,4.3,0,0,-.25),
      part(new THREE.BoxGeometry(2.4,.8,4.6),'#b8945a',sx,.4,3),
    ];
    mesh(tG,merge([
      part(new THREE.CylinderGeometry(6.4,8.6,11,4),'#d8ba7e',0,5.5,-1.6,0,Math.PI/4,0)
        .scale(1,1,.5),
      archDoor(2.2,4.4,'#1c1005').translate(0,.3,1.15),
      part(new THREE.TorusGeometry(2.5,.4,7,16,Math.PI),'#ffd27a',0,4.7,1.25),
      part(new THREE.BoxGeometry(7,.8,3),'#e2c48c',0,.4,2.2),
      part(new THREE.BoxGeometry(5.4,.8,2.2),'#e8cc90',0,1.1,1.7),
      ...guardian(-5.4),...guardian(5.4),
    ]),stone);
    tG.add(glowPoints([0,2.6,1.8],'#ffd85a',7,.6));
    collider(tr.x,tr.z,5.5,try_+10);
    landmark('Treasure Chamber','desert',tr.x,tr.z,try_);

    // Cacti, sandstone rocks, dry scrub.
    const cactus=merge([
      part(new THREE.CapsuleGeometry(.42,2.2,4,9),'#3e8a4e',0,1.7,0),
      part(new THREE.CapsuleGeometry(.26,1,4,8),'#479a58',.85,2.2,0,0,0,-.5),
      part(new THREE.CapsuleGeometry(.24,.8,4,8),'#479a58',-.8,1.8,0,0,0,.55),
      part(new THREE.SphereGeometry(.2,7,6),'#ff8fb0',0,3.35,0),
    ]);
    instanced(g,cactus,smooth,scatter(235,40,155,130,{region:'desert',minR:26,maxSlope:.45,minH:3}),true);
    instanced(g,tint(rockGeo(1.15,1),'#c8a468'),stone,
      scatter(235,40,170,85,{region:'desert',minR:24,maxSlope:.8,minS:.6,maxS:2.4}));
    instanced(g,part(new THREE.ConeGeometry(.9,1.1,7),'#b39a55',0,.5,0),stone,
      scatter(235,40,160,70,{region:'desert',minR:22,maxSlope:.5,minS:.7,maxS:1.5}));
  }

  // ============================ EMERALD VALE ==============================
  {
    const g=groups.emerald;
    // Ancient ruins: ring of broken pillars + fallen columns + altar.
    const rp=padById('emerald-ruins'),ryy=heightAt(rp.x,rp.z),ruins=new THREE.Group();
    ruins.position.set(rp.x,ryy-.3,rp.z);g.add(ruins);
    const rParts=[
      part(new THREE.CylinderGeometry(8.6,9.6,1,10),'#9a9484',0,.5,0),
      part(new THREE.BoxGeometry(3,1.5,2),'#8a8474',0,1.7,0),
      part(new THREE.CylinderGeometry(.65,.8,6.4,9),'#a8a28e',-4.5,.75,4.6,Math.PI/2,0,.4),
      part(new THREE.CylinderGeometry(.65,.8,4.6,9),'#98927e',5,.75,-3.8,Math.PI/2,0,-.7),
      part(new THREE.TorusGeometry(3.4,.55,7,16,Math.PI*.72),'#9a9484',-6.8,3.4,-4.4,0,.7,.5),
    ];
    for(let i=0;i<9;i++){
      const a=i/9*Math.PI*2,ph=[6.4,3.2,5.6,2.2,6.4,4.4,6,2.8,5][i];
      const px=Math.cos(a)*7,pz=Math.sin(a)*7;
      rParts.push(part(new THREE.CylinderGeometry(.6,.78,ph,9),
        i%2?'#a8a28e':'#98927e',px,1+ph/2,pz,0,0,(rng()-.5)*.06));
      if(ph>5.8)rParts.push(part(new THREE.BoxGeometry(1.7,.65,1.7),'#9a9484',px,1+ph+.3,pz));
      collider(rp.x+px,rp.z+pz,.95,ryy+1+ph);
    }
    mesh(ruins,merge(rParts),stone);
    mesh(ruins,new THREE.OctahedronGeometry(.65).scale(1,1.9,1),crystalMat('#5ce88a'),0,3.6,0);
    ruins.add(glowPoints([0,3.8,0],'#7dff9a',7,.5));
    collider(rp.x,rp.z,2.6,ryy+2.5);
    landmark('Ancient Ruins','emerald',rp.x,rp.z,ryy);

    // Mossy cave arch.
    const cv=padById('emerald-cave'),cvy=heightAt(cv.x,cv.z),caveG=new THREE.Group();
    const cvRy=Math.atan2(0-cv.x,20-cv.z);
    caveG.position.set(cv.x,cvy-.4,cv.z);caveG.rotation.y=cvRy;g.add(caveG);
    const cvParts=[
      part(new THREE.TorusGeometry(5.4,1.9,8,18,Math.PI),'#7d7a6e',0,.4,0),
      part(lumpy(new THREE.IcosahedronGeometry(4.4,1),.45,1.1),'#6e6a5e',-5.8,2.2,-1.4),
      part(lumpy(new THREE.IcosahedronGeometry(4,1),.45,1.1),'#6e6a5e',5.8,2,-1.4),
      part(lumpy(new THREE.IcosahedronGeometry(5.2,1),.4,1),'#5f9a45',0,6.6,-2.4),
      archDoor(4.2,4,'#101a10').translate(0,0,-1.5),
    ];
    for(let i=0;i<7;i++)cvParts.push(part(new THREE.ConeGeometry(.3,1.8+rng()*1.6,6),
      '#4fae45',(rng()-.5)*9,5.6+rng()*1.6,1,Math.PI,0,(rng()-.5)*.3)); // hanging moss
    mesh(caveG,merge(cvParts),stone);
    caveG.add(glowPoints([-2.6,1,-.6,2.4,.8,-.4,0,2.2,-1],'#8affc4',4,.6));
    collider(cv.x-Math.cos(cvRy)*5.8,cv.z+Math.sin(cvRy)*5.8,2.8,cvy+6);
    collider(cv.x+Math.cos(cvRy)*5.8,cv.z-Math.sin(cvRy)*5.8,2.8,cvy+6);
    landmark('Mossy Cave','emerald',cv.x,cv.z,cvy);

    instanced(g,tint(rockGeo(1.1,1),'#8d9484'),stone,
      scatter(0,150,150,55,{region:'emerald',minR:10,maxSlope:.7,minH:3,minS:.6,maxS:2.2,
        avoid:[{x:0,z:0,r:105},{x:0,z:165,r:94}]})); // keep Grand Palace precinct clear
  }

  // ============================ SKY ISLES =================================
  const shrineCrystals=[],creatures=[];
  let waterfallTex,skyCrystals;
  {
    const g=groups.sky;
    waterfallTex=canvasTexture(64,(ctx,s)=>{
      ctx.clearRect(0,0,s,s);
      for(let i=0;i<46;i++){ctx.strokeStyle=`rgba(190,235,255,${.25+rng()*.6})`;
        ctx.lineWidth=1+rng()*2;const x=rng()*s;
        ctx.beginPath();ctx.moveTo(x,rng()*-20);ctx.lineTo(x+(rng()-.5)*4,s*.5+rng()*s*.6);ctx.stroke()}
    },1);
    waterfallTex.repeat.set(1,2.4);
    const fallMat=new THREE.MeshBasicMaterial({map:waterfallTex,transparent:true,
      opacity:.5,depthWrite:false,side:THREE.DoubleSide});
    const LANDMARK_ANGLES=[.85,2.55,4.25,5.69,.85]; // scenery.js landmarks
    const islList=islands.length?islands:SKY_ISLANDS.map(i=>({...i,g:null,r:i.r*.85}));
    islList.forEach((isl,i)=>{
      const parent=isl.g||g,baseY=isl.g?1.28:isl.y+1.28;
      const a=(LANDMARK_ANGLES[i]??i*1.7)+2.6; // opposite the existing landmark
      const lx=Math.cos(a)*isl.r*.98,lz=Math.sin(a)*isl.r*.98;
      const shrine=new THREE.Group();
      shrine.position.set(isl.g?lx:isl.x+lx,baseY,isl.g?lz:isl.z+lz);
      shrine.rotation.y=Math.atan2(-lx,-lz);parent.add(shrine);
      if(isl.g)extraRoots.push(shrine);
      const sParts=[part(new THREE.CylinderGeometry(1.7,2,.45,9),'#7a5c8f',0,.22,0)];
      for(let k=0;k<4;k++){const pa=k/4*Math.PI*2+.4;
        sParts.push(part(new THREE.CylinderGeometry(.17,.24,2.5,7),'#e8e2f4',
          Math.cos(pa)*1.25,1.65,Math.sin(pa)*1.25));
        sParts.push(part(new THREE.SphereGeometry(.3,8,6),'#ffd27a',
          Math.cos(pa)*1.25,3.05,Math.sin(pa)*1.25));}
      sParts.push(part(new THREE.TorusGeometry(1.35,.11,6,22),'#ffd27a',0,3,0,Math.PI/2));
      mesh(shrine,merge(sParts),stone);
      const crystal=mesh(shrine,new THREE.OctahedronGeometry(.52).scale(1,2,1),
        crystalMat(i%2?'#b45cff':'#35e8ff'),0,2,0);
      crystal.castShadow=false;
      shrine.add(glowPoints([0,2,0],i%2?'#b45cff':'#35e8ff',6,.55));
      shrineCrystals.push({obj:crystal,baseY:2,phase:i*1.9});
      landmark('Sky Shrine','sky',isl.x+lx,isl.z+lz,isl.y+1.63);
      // Waterfall spilling off the rim beside the shrine.
      const fa=a+.95,fx=Math.cos(fa)*isl.r*1.12,fz=Math.sin(fa)*isl.r*1.12;
      const fall=new THREE.Mesh(new THREE.PlaneGeometry(3.4,30,1,6),fallMat);
      const fp=fall.geometry.attributes.position;
      for(let v=0;v<fp.count;v++){const t=(15-fp.getY(v))/30;fp.setZ(v,t*t*3.2)}
      fall.geometry.computeVertexNormals();
      fall.position.set(isl.g?fx:isl.x+fx,(isl.g?1.1:isl.y+1.1)-15,isl.g?fz:isl.z+fz);
      fall.rotation.y=Math.atan2(fx,fz);fall.castShadow=false;
      parent.add(fall);if(isl.g)extraRoots.push(fall);
    });
    // Rare floating crystals drifting between the islands.
    skyCrystals=instanced(g,new THREE.OctahedronGeometry(.9).scale(1,2.3,1),
      crystalMat('#b45cff'),Array.from({length:16},(_,i)=>{
        const a=i/16*Math.PI*2+rng()*.3,d=70+rng()*130;
        return{x:Math.cos(a)*d,y:42+rng()*42,z:Math.sin(a)*d-40,
          s:.7+rng()*1.3,ry:rng()*6,rz:(rng()-.5)*.5}}));
    if(skyCrystals)skyCrystals.castShadow=false;
    // Winged silhouettes circling high above the continent.
    const silhouette=new THREE.MeshBasicMaterial({color:'#2c2140',side:THREE.DoubleSide});
    const bodyGeo=merge([
      part(new THREE.ConeGeometry(.55,3.4,7),'#2c2140',0,0,.4,Math.PI/2),
      part(new THREE.SphereGeometry(.62,9,7).scale(1,.85,1.5),'#2c2140',0,0,-.7),
      part(new THREE.ConeGeometry(.9,1.8,4).scale(1.5,.18,1),'#2c2140',0,0,-2.4,-Math.PI/2),
      part(new THREE.ConeGeometry(.22,1.1,5),'#2c2140',0,.35,1.9,Math.PI/2.6),
    ]);
    const wingGeo=side=>{const geo=new THREE.PlaneGeometry(4.6,1.5,4,1);
      const p=geo.attributes.position;
      for(let v=0;v<p.count;v++){const t=(p.getX(v)+2.3)/4.6;
        p.setY(v,p.getY(v)*(1-t*.75));p.setZ(v,-t*t*1.3)}
      geo.translate(side*2.5,0,0);geo.rotateX(-Math.PI/2);geo.computeVertexNormals();return geo};
    for(let i=0;i<7;i++){
      const creature=new THREE.Group();
      const body=new THREE.Mesh(bodyGeo,silhouette);creature.add(body);
      const wl=new THREE.Mesh(wingGeo(-1),silhouette),wr=new THREE.Mesh(wingGeo(1),silhouette);
      creature.add(wl,wr);creature.scale.setScalar(1.15+rng()*.9);g.add(creature);
      creatures.push({obj:creature,wl,wr,cx:(rng()-.5)*160,cz:-40+(rng()-.5)*200,
        r:75+rng()*110,h:56+rng()*34,speed:(.045+rng()*.04)*(i%2?1:-1),
        phase:rng()*Math.PI*2,flap:4.6+rng()*2});
    }
  }

  // ============================ UPDATE / DISPOSE ==========================
  const regionCenters=Object.fromEntries(REGIONS.map(r=>[r.id,r.center]));
  function update(dt,t,playerPos){
    // Distance culling: ground regions hide when the player is far away;
    // the sky (islands, creatures) is always visible.
    for(const id of['emerald','frozen','volcanic','desert']){
      if(!playerPos){groups[id].visible=true;continue}
      const[cx,cz]=regionCenters[id];
      groups[id].visible=Math.hypot(playerPos.x-cx,playerPos.z-cz)<340;
    }
    groups.sky.visible=true;
    if(lavaTex)lavaTex.offset.y-=dt*.5;
    if(waterfallTex)waterfallTex.offset.y-=dt*.85;
    if(craterMat)craterMat.color.set('#ff7a1a').multiplyScalar(1+Math.sin(t*2.6)*.22);
    if(lakeMat)lakeMat.opacity=.92+Math.sin(t*.9)*.04;
    for(const s of shrineCrystals){
      s.obj.rotation.y=t*.9+s.phase;
      s.obj.position.y=s.baseY+Math.sin(t*1.3+s.phase)*.22;
    }
    if(skyCrystals){skyCrystals.position.y=Math.sin(t*.35)*1.6;skyCrystals.rotation.y=t*.008}
    for(const c of creatures){
      const a=t*c.speed+c.phase;
      const x=c.cx+Math.cos(a)*c.r,z=c.cz+Math.sin(a)*c.r;
      const y=c.h+Math.sin(t*.5+c.phase)*3;
      c.obj.position.set(x,y,z);
      const a2=a+.06*Math.sign(c.speed);
      c.obj.lookAt(c.cx+Math.cos(a2)*c.r,y+Math.cos(t*.5+c.phase)*.4,c.cz+Math.sin(a2)*c.r);
      const flap=Math.sin(t*c.flap+c.phase)*.6;
      c.wl.rotation.z=flap;c.wr.rotation.z=-flap;
    }
  }
  function dispose(){
    const geos=new Set(),mats=new Set();
    const sweep=root=>root.traverse(o=>{
      if(o.geometry)geos.add(o.geometry);
      if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>mats.add(m));
    });
    sweep(group);extraRoots.forEach(sweep);
    geos.forEach(geo=>geo.dispose());
    mats.forEach(m=>{if(m.map)m.map.dispose();m.dispose()});
    group.removeFromParent();
    extraRoots.forEach(r=>r.removeFromParent());
    for(const c of addedColliders){
      const i=colliders.indexOf(c);if(i>=0)colliders.splice(i,1);
    }
    addedColliders.length=0;
  }
  return{group,groups,landmarks,update,dispose};
}
