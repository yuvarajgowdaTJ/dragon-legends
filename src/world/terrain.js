import * as THREE from 'three';
import {fbm,noise,canvasTexture,rnd} from './noise.js';
import {REGIONS} from './regions.js';
const {smoothstep,lerp,clamp}=THREE.MathUtils;
export const riverX=z=>16*Math.sin(z*.045)+12;

// --- V7 landmarks shared with regions3d.js ---------------------------------
export const VOLCANO={x:-250,z:10,craterY:31};
export const FROZEN_LAKE={x:55,z:-215,r:21,y:1.4};
// Lava channel down the volcano's south-east flank: [x, z, floorHeight].
export const LAVA_CHANNEL=[[-244,4,30],[-232,-20,24],[-210,-40,15],[-186,-56,8]];
// Flattened building pads (region centres, fast-travel points, structures).
// regions3d.js places its structures on these exact spots.
export const PADS=[
  {id:'frozen-center',x:0,z:-235,r:24,target:6.5},
  {id:'frozen-ft',x:0,z:-222,r:14,target:6.3},
  {id:'frozen-castle',x:-46,z:-266,r:27,target:13},
  {id:'ice-cave',x:42,z:-262,r:17,target:9},
  {id:'volcanic-ft',x:-204,z:26,r:11,target:29},
  {id:'volcano-cave',x:-186,z:-46,r:15,target:8.5},
  {id:'desert-center',x:235,z:40,r:25,target:7.5},
  {id:'desert-ft',x:218,z:37,r:14,target:7.3},
  {id:'pyramid-a',x:268,z:-14,r:31,target:8},
  {id:'pyramid-b',x:300,z:64,r:25,target:7},
  {id:'desert-temple',x:202,z:92,r:21,target:7},
  {id:'treasure',x:262,z:104,r:15,target:9},
  {id:'emerald-ruins',x:62,z:102,r:19,target:6},
  {id:'emerald-cave',x:-68,z:94,r:15,target:6},
];
export const padById=id=>PADS.find(p=>p.id===id);

// Walkable valleys carved from the emerald centre to each region, plus
// short branches to outlying landmarks. profile height lerps h0->h1 along
// the segment; the volcanic ramp climbs the cone flank to the rim overlook.
const CORRIDORS=[
  {ax:0,az:0,bx:0,bz:-235,h0:4.8,h1:6.5,w0:12,w1:48,t0:.3},        // frozen
  {ax:0,az:0,bx:-235,bz:30,h0:4.8,h1:32.5,w0:9,w1:30,t0:.35},      // volcanic rim
  {ax:0,az:0,bx:235,bz:40,h0:4.8,h1:7.5,w0:11,w1:40,t0:.3},        // desert
  {ax:0,az:-235,bx:-46,bz:-266,h0:6.5,h1:13,w0:9,w1:30,t0:0},      // ice castle
  {ax:0,az:-235,bx:42,bz:-262,h0:6.5,h1:9,w0:9,w1:30,t0:0},        // ice cave
  {ax:0,az:-235,bx:55,bz:-215,h0:6.5,h1:2.4,w0:7,w1:20,t0:0},      // frozen lake
  {ax:-204,az:26,bx:-186,bz:-46,h0:29,h1:8.5,w0:7,w1:20,t0:0},   // volcano cave
  {ax:235,az:40,bx:202,bz:92,h0:7.5,h1:7,w0:8,w1:22,t0:0},         // desert temple
  {ax:235,az:40,bx:262,bz:104,h0:7.5,h1:9,w0:8,w1:22,t0:0},        // treasure chamber
];
// Distance from (x,z) to segment a-b and the clamped parameter along it.
function segDist(x,z,ax,az,bx,bz){
  const dx=bx-ax,dz=bz-az,L2=dx*dx+dz*dz;
  const t=L2?clamp(((x-ax)*dx+(z-az)*dz)/L2,0,1):0;
  return[Math.hypot(x-(ax+dx*t),z-(az+dz*t)),t];
}

// Original island height. heightAt() returns this EXACTLY for r < 80 so
// existing gameplay (spawn, river, village, pads) is untouched.
function innerHeight(x,z){
  let h=2+fbm(x*.04,z*.04)*7+noise(x*.15,z*.15)*.5;
  if(z>-53)h=lerp(-.2,h,smoothstep(Math.abs(x-riverX(z)),4,13));
  return h;
}

// Continent height beyond the island: regional landforms, corridors, pads,
// then a falloff to sea past the world edge.
function outerHeight(x,z){
  const r=Math.hypot(x,z);
  let h=2.6+fbm(x*.011+13,z*.011-4)*8.5+noise(x*.055,z*.055)*.9;
  h+=smoothstep(z,120,260)*fbm(x*.014+60,z*.014)*7; // gentle southern hills

  // Frozen Peaks: mountain ring around a sheltered centre valley.
  const dFrozen=Math.hypot(x,z+235);
  const frozenMask=1-smoothstep(dFrozen,95,215);
  if(frozenMask>0){
    const ring=smoothstep(dFrozen,30,92)*smoothstep(Math.hypot(x-FROZEN_LAKE.x,z-FROZEN_LAKE.z),34,78);
    h+=frozenMask*ring*(Math.pow(fbm(x*.015+40,z*.015-8),2)*42+fbm(x*.05+9,z*.05)*6);
  }
  // Emberfall: basalt hills + cone with a crater dip (rim peak ~42).
  const dVolcRegion=Math.hypot(x+235,z-30);
  const volcMask=1-smoothstep(dVolcRegion,95,210);
  if(volcMask>0)h+=volcMask*fbm(x*.028+80,z*.028)*7;
  const dCone=Math.hypot(x-VOLCANO.x,z-VOLCANO.z);
  if(dCone<100){
    h+=45*Math.pow(clamp(1-dCone/95,0,1),1.3);
    if(dCone<30)h=lerp(VOLCANO.craterY+noise(x*.2,z*.2)*.8,h,smoothstep(dCone,11,25));
  }
  // Sunscar: wind ridged dunes around a flat centre.
  const dDesert=Math.hypot(x-235,z-40);
  const desertMask=1-smoothstep(dDesert,105,220);
  if(desertMask>0){
    const ridge=Math.pow(.5+.5*Math.sin(x*.042+z*.018+fbm(x*.009+21,z*.009)*8),1.7);
    h+=desertMask*smoothstep(dDesert,24,82)*(ridge*8.5+fbm(x*.03+5,z*.03)*4);
  }

  // Lava channel: flattened trench following its descending profile.
  for(let i=0;i<LAVA_CHANNEL.length-1;i++){
    const[ax,az,ah]=LAVA_CHANNEL[i],[bx,bz,bh]=LAVA_CHANNEL[i+1];
    const[d,t]=segDist(x,z,ax,az,bx,bz);
    if(d<20)h=lerp(h,lerp(ah,bh,t),(1-smoothstep(d,4,19))*.94);
  }
  // Corridor valleys (flatten toward the profile, soft walls).
  for(const c of CORRIDORS){
    const[d,t]=segDist(x,z,c.ax,c.az,c.bx,c.bz);
    if(d<c.w1){
      const profile=lerp(c.h0,c.h1,smoothstep(t,c.t0,1));
      h=lerp(h,profile,(1-smoothstep(d,c.w0,c.w1))*.94);
    }
  }
  // Frozen lake: dead flat ice sheet.
  const dLake=Math.hypot(x-FROZEN_LAKE.x,z-FROZEN_LAKE.z);
  if(dLake<42)h=lerp(h,FROZEN_LAKE.y,1-smoothstep(dLake,19,40));
  // Building pads last so structures and fast-travel points sit level.
  for(const p of PADS){
    const d=Math.hypot(x-p.x,z-p.z);
    if(d<p.r)h=lerp(h,p.target,1-smoothstep(d,p.r*.45,p.r));
  }
  // V9 dungeon entrance pads: level ground in front of each themed door
  // (coords mirror adventure/core.js DUNGEONS; mossy/sky need no pad).
  for(const p of [{x:34,z:-268,r:17,target:9},{x:-268,z:58,r:18,target:28.6},
                  {x:268,z:72,r:17,target:6.8}]){
    const d=Math.hypot(x-p.x,z-p.z);
    if(d<p.r)h=lerp(h,p.target,1-smoothstep(d,p.r*.45,p.r));
  }
  // Dragon Palace plateau (V9): dead-flat rect at y=6 around (0,165) so
  // the palace floor, courtyard and gate sit level; smooth skirt blends
  // back into the southern hills. Keep in sync with palace-core PALACE.
  {
    // V10.3: plateau widened for the grand dragon precinct north of the
    // gate (local x -56..56, z -88..48); rooms/progression unchanged.
    const dx=Math.max(Math.abs(x)-56,0);
    const dz=Math.max((165-88)-z,z-(165+48),0);
    const d=Math.hypot(dx,dz);
    if(d<26)h=lerp(6,h,smoothstep(d,2,26));
    // Approach path from the emerald vale to the palace gate (z 84..124):
    // gentle flatten toward the plateau height, soft edges.
    if(z>80&&z<128&&Math.abs(x)<16){
      const edge=(1-smoothstep(Math.abs(x),5,15))*
        smoothstep(z,80,94)*(1-smoothstep(z,118,128));
      h=lerp(h,lerp(5.2,6,smoothstep(z,84,124)),edge*.9);
    }
  }
  // World edge: fall away to sea beyond ~390 (WORLD_RADIUS 410).
  return lerp(h,-9,smoothstep(r,388,424));
}

export function heightAt(x,z){
  const r=Math.hypot(x,z);
  if(r<80)return innerHeight(x,z);
  let h=lerp(innerHeight(x,z),outerHeight(x,z),smoothstep(r,80,128));
  // V10.3 grand precinct reaches into the blend zone (world z 83+), so
  // re-apply the palace plateau after blending (r>=80 only; the
  // original island inside r<80 stays bit-exact).
  const dx=Math.max(Math.abs(x)-56,0);
  const dz=Math.max((165-88)-z,z-(165+48),0);
  const d=Math.hypot(dx,dz);
  if(d<26)h=lerp(6,h,smoothstep(d,2,26));
  return h;
}

// --- Vertex colours ---------------------------------------------------------
const scratch=new THREE.Color();
const centerOf=id=>REGIONS.find(r=>r.id===id).center;
function groundColor(x,y,z,ny,c,b){
  const k=fbm(x*.05+30,z*.05);
  c.set('#62b04e').lerp(b.set('#b8e06a'),smoothstep(k,.3,.72));       // grass
  c.lerp(b.set('#c9b96a'),smoothstep(z,110,240)*.55);                 // dry south
  const[fx,fz]=centerOf('frozen'),[vx,vz]=centerOf('volcanic'),[dx,dz]=centerOf('desert');
  const wDesert=1-smoothstep(Math.hypot(x-dx,z-dz),95,225);
  if(wDesert>0){ // sand, lighter on dune crests
    b.set('#e2c07c').lerp(scratch.set('#f6e3ae'),smoothstep(y,8,17));
    b.multiplyScalar(.9+noise(x*.11,z*.11)*.2);c.lerp(b,wDesert);
  }
  const wVolc=1-smoothstep(Math.hypot(x-vx,z-vz),90,215);
  if(wVolc>0){ // dark basalt / ash
    b.set('#3a3238').lerp(scratch.set('#5d4a40'),smoothstep(k,.35,.75));
    b.multiplyScalar(.85+noise(x*.13+7,z*.13)*.3);c.lerp(b,wVolc);
  }
  const wFrozen=1-smoothstep(Math.hypot(x-fx,z-fz),90,225);
  if(wFrozen>0){ // snow, blue ice in the low ground
    b.set('#eef6ff').lerp(scratch.set('#a8d4f2'),1-smoothstep(y,2.5,9));
    b.multiplyScalar(.92+noise(x*.09+3,z*.09)*.14);c.lerp(b,wFrozen);
  }
  if(ny<.82)c.lerp(b.set(wFrozen>.5?'#7d8aa0':wVolc>.5?'#241f26':'#8a7a68'),
    smoothstep(ny,.82,.55)*.75);                                      // steep rock
  if(y<1.9)c.lerp(b.set('#e6cf96'),1-smoothstep(y,1.3,1.9));         // beach
  if(y<.4)c.lerp(b.set('#5d5a4a'),1-smoothstep(y,-1.5,.4));          // seabed
  // Lava glow tint in the channel and crater.
  let lava=0;
  for(let i=0;i<LAVA_CHANNEL.length-1;i++){
    const[d]=segDist(x,z,LAVA_CHANNEL[i][0],LAVA_CHANNEL[i][1],
      LAVA_CHANNEL[i+1][0],LAVA_CHANNEL[i+1][1]);
    lava=Math.max(lava,1-smoothstep(d,2.5,7));
  }
  const dCone=Math.hypot(x-VOLCANO.x,z-VOLCANO.z);
  if(dCone<27)lava=Math.max(lava,(1-smoothstep(dCone,12,27))*.85);
  if(lava>0)c.lerp(b.set('#ff6a1f'),lava*.9);
  return c;
}

const detailTexture=repeat=>canvasTexture(256,(ctx,s)=>{ctx.fillStyle='#f4f4ec';ctx.fillRect(0,0,s,s);
  for(let i=0;i<90;i++){const v=205+rnd()*45|0;ctx.fillStyle=`rgba(${v},${v},${v-25},.35)`;ctx.beginPath();ctx.ellipse(rnd()*s,rnd()*s,8+rnd()*26,5+rnd()*14,rnd()*3,0,7);ctx.fill()}
  for(let i=0;i<7000;i++){const v=195+rnd()*60|0;ctx.strokeStyle=`rgb(${v},${v},${v-15})`;const x=rnd()*s,y=rnd()*s;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+rnd()*4-2,y-3-rnd()*6);ctx.stroke()}},repeat);

function paintTerrain(g,outer){
  const p=g.attributes.position,n=g.attributes.normal,col=[],
    c=new THREE.Color(),b=new THREE.Color(),o=new THREE.Color();
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    if(outer){groundColor(x,y,z,n.getY(i),c,b)}
    else{
      const k=fbm(x*.09+30,z*.09);
      c.set('#49aa42').lerp(b.set('#b8e06a'),smoothstep(k,.3,.7));
      c.lerp(b.set('#2f7f55'),smoothstep(noise(x*.05,z*.05+50),.55,.8));
      if(n.getY(i)<.86)c.lerp(b.set('#8a7a68'),.7);
      if(y<1.9)c.lerp(b.set('#e6cf96'),1-smoothstep(y,1.3,1.9));
      if(y<.8)c.set('#6f6450');
      // Blend the island mesh's rim into the regional colours so the
      // overlap ring with the outer mesh matches.
      const t=smoothstep(Math.hypot(x,z),78,112);
      if(t>0)c.lerp(groundColor(x,y,z,n.getY(i),o,b),t);
    }
    col.push(c.r,c.g,c.b);
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
}

export function createTerrain(){
  const group=new THREE.Group();group.name='terrain';
  // Existing island mesh, unchanged resolution/extent.
  const innerGeo=new THREE.PlaneGeometry(214,214,200,200).rotateX(-Math.PI/2);
  const ip=innerGeo.attributes.position;
  for(let i=0;i<ip.count;i++)ip.setY(i,heightAt(ip.getX(i),ip.getZ(i)));
  innerGeo.computeVertexNormals();paintTerrain(innerGeo,false);
  const inner=new THREE.Mesh(innerGeo,
    new THREE.MeshLambertMaterial({vertexColors:true,map:detailTexture(46),emissive:'#111a0d'}));
  inner.name='terrain-inner';inner.receiveShadow=true;group.add(inner);
  // Outer continent: 880 across (~5u vertex spacing), dipped just below
  // the island mesh where they overlap (inside r<100 and the island
  // square) to avoid z-fighting, rising to full height just past its rim.
  const outerGeo=new THREE.PlaneGeometry(880,880,176,176).rotateX(-Math.PI/2);
  const op=outerGeo.attributes.position;
  for(let i=0;i<op.count;i++){
    const x=op.getX(i),z=op.getZ(i);
    const dip=.45*(1-smoothstep(Math.max(Math.abs(x),Math.abs(z)),96,114));
    op.setY(i,heightAt(x,z)-dip);
  }
  outerGeo.computeVertexNormals();paintTerrain(outerGeo,true);
  const outer=new THREE.Mesh(outerGeo,
    new THREE.MeshLambertMaterial({vertexColors:true,map:detailTexture(200),emissive:'#111a0d'}));
  outer.name='terrain-outer';outer.receiveShadow=true;group.add(outer);
  return group;
}
