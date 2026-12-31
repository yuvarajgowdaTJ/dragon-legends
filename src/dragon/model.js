import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {fadeable} from '../world/fade.js';
import {canvasTexture,rnd,noise} from '../world/noise.js';
const V=(x,y,z)=>new THREE.Vector3(x,y,z),C=h=>new THREE.Color(h),ss=THREE.MathUtils.smoothstep;
// Zephyra, Azure Crestwing — silver-white plated body, gold antlers/spikes,
// translucent cyan wings, blue glow. Azure crest + eye glow keep her identity.
const BACK=C('#8fb2cb'),SIDE=C('#e9eff3'),BELLY=C('#f2dfae'),BONE=C('#f7efdb'),
  AZURE=C('#1b8fd6'),AZURE_DEEP=C('#0f5fa8'),GOLD=C('#d99f35'),GOLD_LT=C('#f6cf6b'),
  GOLD_DK=C('#a8741f'),CLAW=C('#2e3a4a'),FRAME=C('#26364a');

export function createDragonModel(){
  const bones=[],index={},at={},root=new THREE.Group();
  function bone(name,parent,x,y,z){
    const b=new THREE.Bone();b.name=name;at[name]=V(x,y,z);index[name]=bones.length;bones.push(b);
    if(parent){b.position.copy(at[name]).sub(at[parent]);bones[index[parent]].add(b)}else{b.position.set(x,y,z);root.add(b)}
  }
  bone('hips',null,0,1.7,-.7);bone('spine','hips',0,1.75,.1);bone('chest','spine',0,1.85,.85);
  bone('neck1','chest',0,2.3,1.5);bone('neck2','neck1',0,2.9,1.8);bone('look','neck2',0,3.3,2.05);bone('head','look',0,3.35,2.1);bone('jaw','head',0,3.18,2.3);
  let prev='hips';[[1.65,-1.45],[1.5,-2.15],[1.3,-2.85],[1.1,-3.5],[.92,-4.1],[.8,-4.65]].forEach(([y,z],i)=>{bone('tail'+i,prev,0,y,z);prev='tail'+i});
  const sides=[['L',1],['R',-1]];
  for(const[n,s]of sides){
    bone('fu'+n,'chest',.62*s,1.75,1);bone('fl'+n,'fu'+n,.78*s,.95,.82);bone('ff'+n,'fl'+n,.8*s,.22,1.05);
    bone('hu'+n,'hips',.62*s,1.65,-.75);bone('hl'+n,'hu'+n,.86*s,1,-.3);bone('hf'+n,'hl'+n,.82*s,.22,-.8);
    bone('wa'+n,'chest',.5*s,2.55,.75);bone('wb'+n,'wa'+n,2.1*s,3.35,.3);bone('wc'+n,'wb'+n,3.7*s,3.2,.45);
    for(let i=0;i<4;i++)bone('f'+i+n,'wc'+n,3.7*s,3.2,.45);
    bone('lid'+n,'head',.42*s,3.58,2.58);
    bone('eye'+n,'head',.42*s,3.58,2.58);
  }
  // material groups: 0 scaled skin, 1 translucent membrane, 2 unlit glow, 3 gold/frame
  const parts=[[],[],[],[]];
  function finish(g,group,skin,color){
    const n=g.attributes.position.count,si=[],sw=[],col=[];
    for(let i=0;i<n;i++){const[a,b,w]=skin(i);si.push(index[a],index[b],0,0);sw.push(1-w,w,0,0);const c=color(i);col.push(c.r,c.g,c.b)}
    g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));
    g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));parts[group].push(g);
  }
  const shade=(c,v,a=.12)=>c.multiplyScalar(1-a+noise(v.x*2.6,v.y*2.6,v.z*2.6)*a*2);
  // default body paint for lofts: info=[boneA,boneB,w,sinAngle,length,vertex]
  function bodyCol([,,,q,l,v]){
    const c=SIDE.clone().lerp(BACK,ss(q,.1,.9));
    // azure crestwing stripe along the upper flank/neck, fading down the tail
    const band=Math.exp(-(((q-.55)/.2)**2))*ss(v.z,-1.6,1.2);
    c.lerp(AZURE,band*.38);
    shade(c,v,.09);
    // cream belly plates: banded rows with a shadowed groove between plates
    const ph=(l*3.1)%1,belly=BELLY.clone().multiplyScalar(ph<.15?.72:ph<.3?.9:1.02);
    return c.lerp(belly,1-ss(q,-.85,-.28));
  }
  const legCol=([,,,q,,v])=>{const c=SIDE.clone().lerp(BACK,ss(q,-.1,.9)*.75).lerp(AZURE_DEEP,ss(.55,.05,v.y)*.35);return shade(c,v,.09)};
  const goldCol=([,,,,,v])=>GOLD.clone().lerp(GOLD_LT,THREE.MathUtils.clamp((v.y-3.4)/1.3,0,1));
  // smooth lofted tube; key = [point, radiusX, radiusY, bone]; color = Color | fn(info) | null(body)
  function loft(keys,color,{seg=6,sides:N=14,group=0}={}){
    const curve=new THREE.CatmullRomCurve3(keys.map(k=>k[0])),rings=(keys.length-1)*seg,pos=[],uv=[],idx=[],info=[];
    let len=0,last=keys[0][0];
    for(let i=0;i<=rings;i++){
      const u=i/rings,f=u*(keys.length-1),k=Math.min(Math.floor(f),keys.length-2),t=f-k,a=keys[k],b=keys[k+1];
      const p=curve.getPoint(u),T=curve.getTangent(u),X=V(1,0,0).addScaledVector(T,-T.x).normalize(),Y=new THREE.Vector3().crossVectors(T,X);
      len+=p.distanceTo(last);last=p;
      const rx=THREE.MathUtils.lerp(a[1],b[1],t),ry=THREE.MathUtils.lerp(a[2],b[2],t);
      for(let j=0;j<=N;j++){const q=j/N*Math.PI*2,v=p.clone().addScaledVector(X,Math.cos(q)*rx).addScaledVector(Y,Math.sin(q)*ry);
        pos.push(v.x,v.y,v.z);uv.push(j/N*2,len*.55);info.push([a[3],b[3],t*t*(3-2*t),Math.sin(q),len,v])}
      if(i<rings)for(let j=0;j<N;j++){const o=i*(N+1)+j;idx.push(o,o+1,o+N+1,o+1,o+N+2,o+N+1)}
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(idx);g.computeVertexNormals();
    finish(g,group,i=>info[i],i=>typeof color==='function'?color(info[i]):color||bodyCol(info[i]));
  }
  const K=(b,rx,ry=rx,dy=0,dz=0)=>[at[b].clone().add(V(0,dy,dz)),rx,ry,b];
  const P=(x,y,z,rx,ry,b)=>[V(x,y,z),rx,ry,b];
  const spike=(from,to,r,b,color,group=0,bend=.15)=>{const mid=from.clone().lerp(to,.5).add(V(0,from.distanceTo(to)*bend,0));
    loft([[from,r,r,b],[mid,r*.6,r*.6,b],[to,.008,.008,b]],color,{seg:4,sides:7,group})};
  // ellipsoid mass / scale plate; color = Color | fn(vertex,normal,tAlongDir)
  function ell(c,r,bone,col,{b2,w=0,group=0,rot=null,dir=null,seg=9}={}){
    const g=new THREE.SphereGeometry(1,seg,Math.max(5,seg-2)),uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*2,uv.getY(i)*2);
    const quat=dir?new THREE.Quaternion().setFromUnitVectors(V(0,1,0),dir.clone().normalize())
      :new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot||[0,0,0])));
    g.applyMatrix4(new THREE.Matrix4().compose(V(...c),quat,V(...r)));
    const p=g.attributes.position,nm=g.attributes.normal,ctr=V(...c),d=dir?dir.clone().normalize():null;
    finish(g,group,()=>[bone,b2||bone,w],i=>{
      const v=V(p.getX(i),p.getY(i),p.getZ(i)),n=V(nm.getX(i),nm.getY(i),nm.getZ(i));
      return typeof col==='function'?col(v,n,d?v.clone().sub(ctr).dot(d)/r[1]:0):col});
  }
  // flattened cone fin/spike pointing along dir from base point c
  function fin(c,dir,len,wid,thick,bone,col,{group=0,b2,w=0}={}){
    const d=dir.clone().normalize(),g=new THREE.ConeGeometry(.5,1,7,1);
    g.applyMatrix4(new THREE.Matrix4().compose(V(...c).addScaledVector(d,len*.3),
      new THREE.Quaternion().setFromUnitVectors(V(0,1,0),d),V(wid,len,thick)));
    const p=g.attributes.position,nm=g.attributes.normal,ctr=V(...c);
    finish(g,group,()=>[bone,b2||bone,w],i=>{
      const v=V(p.getX(i),p.getY(i),p.getZ(i)),n=V(nm.getX(i),nm.getY(i),nm.getZ(i));
      return typeof col==='function'?col(v,n,v.clone().sub(ctr).dot(d)/len):col});
  }
  const bodyShade=(v,n)=>shade(SIDE.clone().lerp(BACK,ss(n.y,-.1,.85)).lerp(BELLY,ss(-.25,-.85,n.y)*.8),v,.08);
  const goldFin=(v,n,t)=>GOLD_DK.clone().lerp(GOLD_LT,THREE.MathUtils.clamp(t,0,1));
  const azureFin=(v,n,t)=>AZURE_DEEP.clone().lerp(C('#5fd4f2'),THREE.MathUtils.clamp(t,0,1));

  // ---- torso / neck / tail: muscular chest & hips, waist dip at the saddle (z .28) ----
  loft([P(0,.78,-5.3,.02,.02,'tail5'),K('tail5',.1),K('tail4',.16),K('tail3',.23),K('tail2',.31),K('tail1',.41),K('tail0',.52,.54),K('hips',.7,.67),
    K('spine',.63,.65,-.08),K('chest',.77,.83),P(0,2.1,1.22,.59,.63,'chest'),K('neck1',.43,.49),K('neck2',.31,.36),K('head',.3,.32)],null,{sides:18});
  ell([0,1.36,1.02],[.46,.35,.56],'chest',bodyShade,{seg:11});                  // chest keel
  ell([0,1.24,-.05],[.5,.36,.72],'spine',bodyShade,{b2:'hips',w:.4,seg:11});   // belly mass
  ell([0,1.8,-.88],[.58,.54,.5],'hips',bodyShade,{seg:11});                     // rump
  // ---- head: broad skull, tapered snout, strong jaw ----
  loft([P(0,3.34,1.88,.16,.16,'head'),P(0,3.46,2.2,.46,.41,'head'),P(0,3.48,2.55,.42,.32,'head'),
    P(0,3.38,2.9,.26,.2,'head'),P(0,3.35,3.24,.2,.16,'head'),P(0,3.32,3.42,.03,.03,'head')],null,{sides:16});
  loft([P(0,3.2,2.12,.3,.15,'jaw'),P(0,3.1,2.6,.25,.11,'jaw'),P(0,3.09,3,.18,.09,'jaw'),P(0,3.13,3.32,.03,.03,'jaw')],null,{sides:12});
  ell([0,3.57,2.82],[.13,.08,.44],'head',(v,n)=>shade(BACK.clone().lerp(AZURE,.45),v,.06)); // nasal ridge
  ell([0,3.05,3.02],[.15,.09,.26],'jaw',(v,n)=>shade(BELLY.clone(),v,.06));                  // chin
  fin([0,3.02,3.18],V(0,-.55,.5),.24,.09,.05,'jaw',goldFin,{group:3});                       // chin spike
  loft([P(0,3.19,2.35,.12,.03,'jaw'),P(0,3.18,2.8,.1,.03,'jaw'),P(0,3.2,3.16,.02,.01,'jaw')],C('#b83a5e'),{sides:8}); // tongue

  // ---- merged scale-plate rows over the body loft (dorsal / flank / belly) ----
  // stations mirror the torso loft: [bone, centreY, z, radiusX, radiusY]
  const stations=[['tail5',.8,-4.65,.1,.1],['tail4',.92,-4.1,.16,.16],['tail3',1.1,-3.5,.23,.23],
    ['tail2',1.3,-2.85,.31,.31],['tail1',1.5,-2.15,.41,.41],['tail0',1.65,-1.45,.52,.54],
    ['hips',1.7,-.7,.7,.67],['spine',1.67,.1,.63,.65],['chest',1.85,.85,.77,.83],
    ['chest',2.1,1.22,.59,.63],['neck1',2.3,1.5,.43,.49],['neck2',2.9,1.8,.31,.36],['head',3.32,2.02,.3,.32]];
  const rows=[];
  stations.forEach((st,i)=>{rows.push([st,st,0]);
    if(i<stations.length-1)rows.push([st,stations[i+1],.5])});
  for(const[a,b,w]of rows){
    const cy=THREE.MathUtils.lerp(a[1],b[1],w),z=THREE.MathUtils.lerp(a[2],b[2],w),
      rx=THREE.MathUtils.lerp(a[3],b[3],w),ry=THREE.MathUtils.lerp(a[4],b[4],w),sc=THREE.MathUtils.clamp(rx/.65,.35,1.15);
    for(const deg of[0,42,-42,78,-78]){
      if(deg===0&&z>-.32&&z<.88)continue;                       // saddle gap on the back
      if(Math.abs(deg)===42&&z>-.15&&z<.72)continue;            // rider's legs sit here
      const th=deg*Math.PI/180,sx=Math.sin(th),sy=Math.cos(th),dorsal=deg===0;
      const c=[sx*rx*.97,cy+sy*ry*.97,z-.04],dir=V(sx*.6,sy*.4,-1);
      ell(c,[Math.max(.08,rx*.36)*(dorsal?.72:1),.25*sc+.05,.035+.03*sc],a[0],
        (v,n,t)=>{const base=SIDE.clone().lerp(BACK,ss(sy,-.2,.95));
          base.lerp(dorsal?GOLD:AZURE,ss(t,.25,1)*(dorsal?.5:.4));return shade(base,v,.07)},
        {b2:b[0],w,dir,seg:7});
    }
    if(z>-2.3&&z<1.35) // cream belly plate, overlapping the banded paint
      ell([0,cy-ry*.96,z-.03],[rx*.52,.27*sc+.05,.05],a[0],
        (v,n,t)=>shade(BELLY.clone().multiplyScalar(.92+ss(t,-1,1)*.14),v,.05),{b2:b[0],w,dir:V(0,-.35,-1),seg:7});
  }
  // ---- gold dorsal spikes (single row, saddle gap z -.3.. .9 kept clear) ----
  for(const[bone,y,z,size]of[['neck2',3.24,1.7,.36],['neck1',2.78,1.4,.42],['chest',2.7,1.06,.48],
      ['hips',2.36,-.8,.46],['tail0',2.18,-1.52,.4],['tail1',1.91,-2.22,.34],['tail2',1.61,-2.92,.28],
      ['tail3',1.33,-3.57,.23],['tail4',1.08,-4.17,.18],['tail5',.9,-4.72,.14]])
    fin([0,y,z],V(0,.78,-.62),size,size*.34,size*.17,bone,goldFin,{group:3});
  // azure crest fan behind the skull — her crestwing signature
  for(const s of[1,0,-1])fin([.14*s,3.62,2.02],V(.45*s,.55,-.85),.52-Math.abs(s)*.08,.16,.05,'head',azureFin);
  // ---- tail fin: translucent cyan fan framed in gold/azure ----
  {
    const ctr=V(0,.8,-4.92),pts=[[0,1.42,-5.78],[.62,1.22,-5.82],[.82,.78,-5.7],[.55,.36,-5.82],
      [0,.24,-5.78],[-.55,.36,-5.82],[-.82,.78,-5.7],[-.62,1.22,-5.82]].map(p=>V(...p));
    const pos=[ctr.x,ctr.y,ctr.z],uv=[.5,0],idx=[];
    pts.forEach((p,i)=>{pos.push(p.x,p.y,p.z);uv.push(i/(pts.length-1),1)});
    for(let i=0;i<pts.length;i++)idx.push(0,1+i,1+(i+1)%pts.length);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
    finish(g,1,()=>['tail5','tail5',0],i=>C('#9feaff').lerp(C('#1466c4'),uv[i*2+1]*.85));
    fin([0,.92,-5.0],V(0,.5,-1),.72,.15,.05,'tail5',goldFin,{group:3});
    fin([0,.68,-5.0],V(0,-.5,-1),.62,.13,.05,'tail5',goldFin,{group:3});
    for(const s of[1,-1])fin([0,.8,-4.98],V(.75*s,.05,-1),.66,.14,.05,'tail5',azureFin);
  }

  for(const[n,s]of sides){
    // ---- gold branching antlers: segmented beam sweeping back + tines ----
    const beam=[[0.2,3.76,2.34],[0.3,4.02,2.08],[0.42,4.24,1.72],[0.5,4.38,1.32],[0.54,4.44,0.92]]
      .map(p=>V(p[0]*s,p[1],p[2]));
    for(let i=0;i<beam.length-1;i++)
      spike(beam[i],beam[i+1],.115-i*.02,'head',goldCol,3,.04);
    for(const[i,tip,r]of[[0,[.16,4.34,1.98],.05],[1,[.34,4.52,1.8],.048],[2,[.54,4.7,1.4],.044],
        [3,[.68,4.72,1.0],.04],[4,[.72,4.68,.6],.036]])
      spike(beam[i],V(tip[0]*s,tip[1],tip[2]),r,'head',goldCol,3,.1);
    for(let i=1;i<4;i++){ // darker gold rings at the beam joints
      const d=beam[i+1].clone().sub(beam[i]).normalize();
      const g=new THREE.TorusGeometry(.105-i*.018,.02,6,12)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,0,1),d)).translate(beam[i].x,beam[i].y,beam[i].z);
      finish(g,3,()=>['head','head',0],()=>GOLD_DK);
    }
    spike(V(.38*s,3.52,2.16),V(.74*s,3.66,1.42),.085,'head',goldCol,3);   // side horn
    spike(V(.36*s,3.3,2.22),V(.68*s,3.12,1.72),.06,'head',goldCol,3);     // cheek horn
    // brow ridge, cheek plate, nostrils
    ell([.33*s,3.75,2.5],[.09,.035,.22],'head',(v,n)=>shade(SIDE.clone().lerp(BACK,.55).lerp(AZURE,.12),v,.05),{rot:[.3,0,-.2*s]});
    ell([.35*s,3.72,2.72],[.07,.03,.13],'head',(v,n)=>shade(SIDE.clone().lerp(BACK,.4),v,.05),{rot:[.4,0,-.25*s]});
    ell([.40*s,3.28,2.2],[.09,.15,.3],'head',bodyShade,{rot:[.2,0,-.15*s]});   // cheek, clear of the eye
    ell([.28*s,3.24,2.24],[.16,.18,.28],'jaw',bodyShade,{b2:'head',w:.35}); // jaw muscle
    ell([.13*s,3.47,3.16],[.09,.07,.13],'head',bodyShade);
    ell([.12*s,3.48,3.3],[.032,.026,.022],'head',CLAW,{group:3,seg:8});   // nostril pit
    for(const[y,z,l]of[[3.44,2.18,.52],[3.31,2.28,.42],[3.2,2.38,.32]])  // azure cheek frill
      fin([.36*s,y,z],V(.8*s,-.05,-.75),l,.13,.04,'head',azureFin);
    // teeth: upper row with a long front fang, lower row on the jaw
    for(let i=0;i<6;i++){const z=3.26-i*.15,x=(.15+i*.018)*s,len=i===0?.24:.15-i*.012;
      spike(V(x,3.24,z),V(x*1.05,3.24-len,z-.03),.03,'head',BONE,0,.02)}
    for(let i=0;i<5;i++){const z=3.14-i*.14,x=(.13+i*.016)*s;
      spike(V(x,3.14,z),V(x*1.05,3.25,z-.02),.024,'jaw',BONE,0,.02)}
    // Eye (V8.2 fix): the old iris sat inside the skull (x .35 vs skull
    // surface ~.42) so only the black pupil bead showed. Now a dark socket
    // almond, a large glowing cyan almond iris protruding clear of the
    // skull, vertical slit pupil and glint — visible front and side.
    for(const[sc,o,dy,dz,col]of[[[.065,.09,.145],0,-.02,0,C('#08121f')],
        [[.075,.06,.11],.04,-.02,.01,new THREE.Color(.04,.7,2.2)],
        [[.042,.034,.062],.085,-.02,.015,new THREE.Color(.3,1.35,2.9)],
        [[.03,.046,.016],.11,-.02,.015,C('#04101f')],
        [[.014,.014,.014],.13,.01,.05,new THREE.Color(2.6,2.6,2.6)]]){
      const g=new THREE.SphereGeometry(1,16,12).scale(...sc).rotateX(.35)
        .translate((.42+o)*s,3.58+dy,2.58+dz);
      finish(g,2,()=>['eye'+n,'eye'+n,0],()=>col)}
    const ring=new THREE.TorusGeometry(.11,.01,6,24).rotateY(Math.PI/2).scale(1,.58,1.12).rotateX(.35).translate(.475*s,3.56,2.59);
    finish(ring,2,()=>['eye'+n,'eye'+n,0],()=>new THREE.Color(.02,.1,.22));
    const lid=new THREE.SphereGeometry(1,16,10).scale(.09,.036,.13).rotateX(.35).translate(.44*s,3.67,2.56);
    finish(lid,0,()=>['lid'+n,'lid'+n,0],()=>SIDE.clone().lerp(BACK,.35));
    // ---- legs: muscular shoulder/hip masses, knuckled toes, dark claws ----
    ell([.6*s,1.84,1.02],[.34,.5,.52],'fu'+n,bodyShade,{b2:'chest',w:.45,seg:11});  // deltoid
    ell([.72*s,1.34,.92],[.26,.42,.3],'fu'+n,bodyShade,{b2:'fl'+n,w:.3});
    ell([.8*s,.62,.95],[.2,.34,.24],'fl'+n,bodyShade);
    ell([.62*s,1.52,-.68],[.38,.56,.6],'hu'+n,bodyShade,{b2:'hips',w:.3,seg:11});   // thigh
    ell([.86*s,.68,-.42],[.24,.4,.3],'hl'+n,bodyShade);
    ell([.36*s,1.5,1.3],[.34,.42,.3],'chest',bodyShade,{seg:11});                    // pec
    ell([.34*s,2.3,1.28],[.3,.34,.44],'chest',bodyShade,{b2:'neck1',w:.5});         // trapezius
    ell([.26*s,2.64,1.66],[.2,.44,.27],'neck1',bodyShade,{b2:'neck2',w:.5,rot:[.55,0,0]}); // neck blend
    for(const[u,l,f,r]of[['fu','fl','ff',.37],['hu','hl','hf',.48]]){
      const foot=at[f+n],hip=u+n;
      loft([K(hip,r*.62,r*.62,.24),K(hip,r,r*1.14,-.12),K(l+n,r*.58),K(f+n,r*.42),
        P(foot.x,.15,foot.z+.14,.21,.15,f+n),P(foot.x,.11,foot.z+.36,.15,.1,f+n)],legCol);
      for(const dx of[-.17,-.06,.06,.17]){
        ell([foot.x+dx,.13,foot.z+.44],[.085,.075,.12],f+n,legColFn,{seg:8});       // toe knuckle
        spike(V(foot.x+dx,.11,foot.z+.52),V(foot.x+dx*1.55,.02,foot.z+.8),.055,f+n,CLAW,3,.3);
      }
    }
    // ---- wing: dark frame arm/ribs, translucent cyan membrane, glowing veins ----
    const[a,b,c]=['wa','wb','wc'].map(w=>w+n),W=(x,y,z)=>V(x*s,y,z);
    const tips=[W(5.75,2.75,.05),W(5.35,2.6,-1.05),W(4.55,2.5,-1.85),W(3.5,2.45,-2.2)];
    ell([.7*s,2.52,.72],[.26,.32,.4],a,bodyShade,{b2:'chest',w:.4,seg:11});           // wing shoulder
    const frameCol=([,,,,,v])=>FRAME.clone().lerp(AZURE_DEEP,ss(1.2,4.5,Math.abs(v.x))*.55);
    loft([K(a,.2),K(a,.155,.155,.22,-.12),K(b,.12),K(c,.09)],frameCol,{group:3});
    ell([at[b].x,at[b].y,at[b].z],[.14,.14,.14],b,FRAME,{group:3,seg:10});          // elbow knuckle
    ell([at[c].x,at[c].y,at[c].z],[.115,.115,.115],c,FRAME,{group:3,seg:10});          // wrist knuckle
    tips.forEach((t,i)=>{const mid=at[c].clone().lerp(t,.5).add(V(0,.16,0)),f='f'+i+n;
      loft([[at[c],.065,.065,f],[mid,.04,.04,f],[t,.006,.006,f]],frameCol,{sides:8,group:3});
      ell([mid.x,mid.y,mid.z],[.07,.07,.07],f,FRAME,{group:3,seg:8});               // finger knuckle
      spike(t.clone(),t.clone().add(W(.17,-.1,-.09)),.028,f,GOLD,3)});
    spike(at[c].clone(),at[c].clone().add(W(.2,.36,.5)),.09,c,goldCol,3);           // wrist claw
    spike(at[b].clone(),at[b].clone().add(W(.06,.32,.06)),.065,b,goldCol,3);        // elbow spike
    // membrane panels between ribs: [leading, bone, trailing, bone]
    const ribs=[[at[a],a,W(.55,1.95,-1.5),'chest'],[at[b],b,W(2.3,2.55,-1.8),b],
      ...[3,2,1,0].map(i=>[at[c],c,tips[i],'f'+i+n])];
    const panelPt=(A,B,u,v)=>{const l=A[0].clone().lerp(B[0],u),t=A[2].clone().lerp(B[2],u);
      t.lerp(l,Math.sin(u*Math.PI)*.2);const q=l.lerp(t,v);
      q.y-=Math.sin(u*Math.PI)*Math.sin(v*Math.PI)*.3;return q};
    for(let r=0;r<ribs.length-1;r++){
      const A=ribs[r],B=ribs[r+1],g=new THREE.PlaneGeometry(1,1,14,12),p=g.attributes.position,uv=g.attributes.uv,info=[];
      for(let i=0;i<p.count;i++){
        const u=uv.getX(i),v=1-uv.getY(i),q=panelPt(A,B,u,v);
        p.setXYZ(i,q.x,q.y,q.z);
        info.push(v<.45?[A[1],B[1],u,v]:[A[3],B[3],u,v]);
      }
      g.computeVertexNormals();
      finish(g,1,i=>info[i],i=>{const[,,u,v]=info[i];
        const col=C('#c9f4ff').lerp(C('#45bde9'),ss(v,.05,.55)).lerp(C('#1466c4'),ss(v,.5,1));
        const vein=Math.pow(1-Math.abs(((u*6+v*1.4)%1)-.5)*2,6);       // radiating vein stripes
        col.lerp(C('#eaffff'),vein*.55).lerp(FRAME,ss(v,.9,1)*.4);      // dark trailing rim
        return col.multiplyScalar(.92+noise(u*7+r,v*7,n==='L'?0:5)*.18)});
      // raised glowing veins over the membrane
      for(const u of[.22,.5,.78]){
        const lead=u<.5?A:B,keys=[0,.38,.72,1].map(v=>{
          const q=panelPt(A,B,u,v);q.y+=.025;
          return[q,.017*(1-v*.65),.017*(1-v*.65),v<.45?lead[1]:lead[3]]});
        loft(keys,new THREE.Color(.5,1.45,1.85),{seg:2,sides:5,group:2});
      }
    }
  }
  function legColFn(v,n){return shade(SIDE.clone().lerp(BACK,ss(n.y,-.1,.85)).lerp(AZURE_DEEP,ss(.5,.05,v.y)*.4),v,.08)}

  const geo=mergeGeometries(parts.map(list=>mergeGeometries(list)),true);
  const scales=canvasTexture(512,(g,s)=>{g.fillStyle='#c3d0da';g.fillRect(0,0,s,s);
    for(let row=25;row>=-1;row--)for(let col=-1;col<17;col++){const x=col*32+(row&1)*16+16,y=row*21,v=205+rnd()*45|0;
      const gr=g.createRadialGradient(x,y+4,2,x,y+4,20);gr.addColorStop(0,'#ffffff');
      gr.addColorStop(1,`rgb(${v-38|0},${v-22|0},${v-8|0})`);
      g.fillStyle=gr;g.beginPath();g.arc(x,y+2,18,0,Math.PI);g.lineTo(x,y-11);g.closePath();g.fill();
      g.strokeStyle='rgba(80,105,130,.5)';g.lineWidth=2;g.stroke()}});
  const mesh=new THREE.SkinnedMesh(geo,[
    new THREE.MeshPhysicalMaterial({vertexColors:true,map:scales,bumpMap:scales,bumpScale:2,roughness:.38,metalness:.16,
      clearcoat:.6,clearcoatRoughness:.28,iridescence:.32,iridescenceIOR:1.3}),
    new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:.32,metalness:0,transparent:true,opacity:.6,
      side:THREE.DoubleSide,depthWrite:false,emissive:'#0b4d7a',emissiveIntensity:.55,clearcoat:.5}),
    new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false}),
    new THREE.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.62,emissive:'#2a1a04',emissiveIntensity:.5})]);
  mesh.material.forEach(fadeable);root.add(mesh);root.updateMatrixWorld(true);mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false;
  return{root,mesh,bones:Object.fromEntries(bones.map(b=>[b.name,b]))};
}
