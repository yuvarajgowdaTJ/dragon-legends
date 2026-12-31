import * as THREE from 'three';
import {riverX} from './terrain.js';
import {glowPoints,rnd} from './noise.js';
export function createWater(scene){
  const time={value:0};
  const mat=(frag,transparent=true)=>new THREE.ShaderMaterial({transparent,side:THREE.DoubleSide,depthWrite:!transparent,fog:true,
    uniforms:{time,sunDir:{value:new THREE.Vector3(.45,.3,-.84)},nightF:{value:0},glowF:{value:.25},...THREE.UniformsUtils.clone(THREE.UniformsLib.fog)},
    vertexShader:`varying vec2 v;varying vec3 w;
      #include <fog_pars_vertex>
      void main(){v=uv;w=(modelMatrix*vec4(position,1.)).xyz;vec4 mvPosition=viewMatrix*vec4(w,1.);gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader:`uniform float time;uniform vec3 sunDir;uniform float nightF;uniform float glowF;varying vec2 v;varying vec3 w;
      #include <fog_pars_fragment>
      void main(){${frag}
      #include <colorspace_fragment>
      #include <fog_fragment>
      }`});
  // Smooth surface: only low-frequency swell (wavelengths ~7-20m, gentle
  // slopes) plus a whisper of finer ripple that fades out with distance.
  // The old k~2-3 terms + pow120 specular aliased into a blue/white
  // checkerboard moire at grazing angles, worst on the far sea.
  const surface=alpha=>`vec2 p=w.xz;
    float dist=length(cameraPosition-w);
    float detail=1.-smoothstep(20.,110.,dist);
    float dx=cos(p.x*.32+p.y*.18+time*.7)*.028
      +cos(p.x*.58-p.y*.34+time*1.05)*.018
      +cos((p.x+p.y)*1.15+time*1.7)*.010*detail;
    float dz=cos(p.y*.36-p.x*.16+time*.85)*.028
      +cos(p.y*.62+p.x*.30+time*1.2)*.018
      +cos((p.y-p.x)*1.25-time*1.55)*.010*detail;
    vec3 n=normalize(vec3(-dx,1.,-dz)),e=normalize(cameraPosition-w),r=reflect(-e,n);
    float fr=pow(1.-max(dot(n,e),0.),3.);
    float swell=.5+.5*sin(p.x*.16-p.y*.11+time*.45);
    vec3 deep=mix(mix(vec3(.03,.27,.42),vec3(.05,.35,.48),swell),vec3(.02,.08,.22),nightF*.75);
    vec3 refl=mix(vec3(.92,.58,.48),vec3(.35,.55,.78),clamp(r.y*1.6+.25,0.,1.));
    float sun=max(dot(r,normalize(sunDir)),0.);float moon=max(dot(r,normalize(vec3(-sunDir.x,.45,.42))),0.);
    float spec=pow(sun,48.)*.55*(.35+.65*detail)+pow(sun,8.)*.10;
    vec3 c=mix(deep,refl*(1.-nightF*.55),.28+.55*fr)+vec3(1.,.8,.5)*spec*(1.-nightF*.8)+vec3(.7,.85,1.)*pow(moon,60.)*.35*nightF+vec3(.2,.5,.9)*glowF*nightF*.06;
    gl_FragColor=vec4(c,clamp(${alpha}+fr*.18,0.,1.));`;
  const pos=[],uv=[],idx=[];
  for(let i=0;i<=110;i++){const z=-52+i*1.35,x=riverX(z);pos.push(x-9,1,z,x+9,1,z);uv.push(0,i,1,i);
    if(i<110){const a=i*2;idx.push(a,a+2,a+1,a+1,a+2,a+3)}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);
  scene.add(new THREE.Mesh(g,mat(surface('.62'))));
  const sea=new THREE.Mesh(new THREE.CircleGeometry(650,64).rotateX(-Math.PI/2),mat(surface('1.'),false));sea.position.y=-1.5;scene.add(sea);
  const fallMat=mat(`float x=v.x*18.,s=sin(x+sin(x*2.7)*2.)*sin(v.y*14.+time*9.+sin(x*1.3)*4.);
    float foam=smoothstep(.2,.9,s)+smoothstep(.25,0.,v.y);float edge=smoothstep(0.,.18,v.x)*smoothstep(1.,.82,v.x);
    gl_FragColor=vec4(mix(vec3(.2,.6,.85),vec3(1.),clamp(foam,0.,1.)),(.6+.35*foam)*edge);`);
  const fx=riverX(-52);
  [[9,0],[6,.5]].forEach(([width,off])=>{const f=new THREE.PlaneGeometry(width,18,1,20),p=f.attributes.position;
    for(let i=0;i<p.count;i++)p.setZ(i,Math.pow((9-p.getY(i))/18,2)*2.5);
    const m=new THREE.Mesh(f,fallMat);m.position.set(fx,9.8,-49.8+off);scene.add(m)});
  const N=180,splash=glowPoints(new Array(N*3).fill(0),'#dff6ff',.7,.8);splash.frustumCulled=false;scene.add(splash);
  const seeds=Array.from({length:N},()=>[rnd()-.5,rnd(),rnd()]);
  const mist=glowPoints(Array.from({length:30},()=>[fx+(rnd()-.5)*14,1.5+rnd()*3,-49+rnd()*7]).flat(),'#8fc8ff',9,.14);scene.add(mist);
  return t=>{time.value=t;const p=splash.geometry.attributes.position;
    seeds.forEach(([a,b,c],i)=>{const k=(t*(.6+c*.5)+b)%1;p.setXYZ(i,fx+a*9+a*k*5,1+Math.sin(k*3.14)*(1+c*2.5),-47.5+k*c*4)});
    p.needsUpdate=true;mist.position.x=Math.sin(t*.4)*.8};
}
