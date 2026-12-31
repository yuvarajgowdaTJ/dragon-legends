import * as THREE from 'three';
import {canvasTexture,glowPoints} from '../world/noise.js';

// One excellent egg prototype; variants come from palette + pattern.
// Shell is a lathed egg profile with a painted canvas texture (spots /
// stripes / swirls / runes), a crack overlay whose opacity is driven by
// the hatching timeline, and two shell halves for the opening moment.
export const EGG_TYPES=[
 {id:'meadow',name:'Meadow Egg',species:'Sproutwing',pattern:'spots',
  shell:'#bfe8a8',mark:'#3f9a5c',glow:'#8dff9a',pos:[7,20],
  lore:'Warm as sunlit grass. Something small dreams of leaves inside.'},
 {id:'river',name:'River Egg',species:'Brookfin',pattern:'swirls',
  shell:'#a8dcf0',mark:'#1f7fa8',glow:'#5fd6ff',pos:[42,14],
  lore:'Cool and smooth, with currents painted under the shell.'},
 {id:'ember',name:'Ember Egg',species:'Cinderpup',pattern:'stripes',
  shell:'#f5c48a',mark:'#c24a1e',glow:'#ff9a4d',pos:[-30,-20],
  lore:'It ticks softly, like a coal that refuses to go out.'},
 {id:'grove',name:'Grove Egg',species:'Mosshorn',pattern:'spots',
  shell:'#d8e6b0',mark:'#6a8a2e',glow:'#d6ff7a',pos:[-50,16],
  lore:'Moss grows on it in perfect rings. It hums when birds sing.'},
 {id:'storm',name:'Storm Egg',species:'Galewing',pattern:'runes',
  shell:'#c9c2f0',mark:'#5a3fd6',glow:'#a88dff',pos:[24,-40],
  lore:'Static prickles your fingers. The runes rearrange when unwatched.'},
 {id:'dusk',name:'Dusk Egg',species:'Umbrakit',pattern:'swirls',
  shell:'#8a7ab8',mark:'#2e1d5e',glow:'#c45cff',pos:[-20,50],
  lore:'It only glows at the edge of sight. Handle with kindness.'},
 {id:'frost',name:'Frost Egg',species:'Snowcrest',pattern:'runes',shell:'#dff4ff',mark:'#4d9fd6',glow:'#aee9ff',pos:[38,-248],lore:'Cold as moonlit snow, yet a tiny heartbeat thumps inside.'},
 {id:'magma',name:'Magma Egg',species:'Emberwyrm',pattern:'stripes',shell:'#3a2a33',mark:'#ff6a2a',glow:'#ffb03d',pos:[-262,48],lore:'Veins of fire crawl across black shell. It is very warm.'},
 {id:'dune',name:'Dune Egg',species:'Sandskipper',pattern:'spots',shell:'#f2d492',mark:'#b57a2e',glow:'#ffd85a',pos:[258,18],lore:'Half-buried in golden sand, humming with desert heat.'},
 {id:'sky',name:'Sky Egg',species:'Cloudancer',pattern:'swirls',shell:'#efe6ff',mark:'#8a5cff',glow:'#d6b8ff',pos:[8,-146],y:63.8,lore:'It floats a finger-width above its nest, dreaming of clouds.'},
];
const BABY_NAMES=['Pip','Momo','Suki','Bibo','Taro','Nixie','Puff','Kiko','Lumo','Wisp','Dodo','Fenn'];

function eggTexture(type){
  return canvasTexture(256,(g,s)=>{
    const grad=g.createLinearGradient(0,0,0,s);
    grad.addColorStop(0,type.shell);grad.addColorStop(1,type.mark);
    g.fillStyle=grad;g.fillRect(0,0,s,s);
    g.fillStyle=type.mark;g.strokeStyle=type.mark;
    let seed=type.id.length*997+13;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
    if(type.pattern==='spots'){
      for(let i=0;i<46;i++){g.globalAlpha=.25+rnd()*.5;g.beginPath();
        g.ellipse(rnd()*s,rnd()*s,4+rnd()*15,3+rnd()*10,rnd()*3,0,7);g.fill()}
    }else if(type.pattern==='stripes'){
      for(let i=0;i<9;i++){g.globalAlpha=.35+rnd()*.4;g.lineWidth=5+rnd()*9;g.beginPath();
        const y=i*s/8+rnd()*8;g.moveTo(0,y);
        for(let x=0;x<=s;x+=16)g.lineTo(x,y+Math.sin(x*.05+i)*7);g.stroke()}
    }else if(type.pattern==='swirls'){
      g.lineWidth=4;
      for(let i=0;i<22;i++){g.globalAlpha=.3+rnd()*.45;g.beginPath();
        const x=rnd()*s,y=rnd()*s,r=6+rnd()*20;
        g.arc(x,y,r,rnd()*6,rnd()*6+3.5);g.stroke()}
    }else{ // runes
      g.lineWidth=3;g.font='bold 22px serif';g.textAlign='center';
      const glyphs='ᚱᚨᚾᛞᚱᛟᚾᛋᛏᚨᚱ';
      for(let i=0;i<30;i++){g.globalAlpha=.45+rnd()*.5;
        g.fillText(glyphs[i%glyphs.length],rnd()*s,rnd()*s)}
    }
    g.globalAlpha=1;
  });
}
function crackTexture(){
  const cv=document.createElement('canvas');cv.width=cv.height=256;
  const g=cv.getContext('2d');g.strokeStyle='rgba(40,24,16,.92)';g.lineCap='round';
  let seed=4242;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
  for(let i=0;i<16;i++){ // jagged radial cracks from a few impact points
    let x=40+rnd()*176,y=40+rnd()*176;const a=rnd()*6.28;
    g.lineWidth=2.4;g.beginPath();g.moveTo(x,y);
    for(let j=0;j<7;j++){x+=Math.cos(a+(rnd()-.5)*1.1)*(10+rnd()*16);
      y+=Math.sin(a+(rnd()-.5)*1.1)*(10+rnd()*16);g.lineTo(x,y)}
    g.stroke();
  }
  const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const profile=()=>{const pts=[];for(let i=0;i<=20;i++){const u=i/20,a=u*Math.PI;
  pts.push(new THREE.Vector2(Math.max(.001,Math.sin(a)*(.62-.18*Math.cos(a))),u*1.5))}return pts};

export function createEgg(type){
  const root=new THREE.Group(),body=new THREE.Group();root.add(body);
  const tex=eggTexture(type);
  const shellMat=new THREE.MeshStandardMaterial({map:tex,roughness:.35,metalness:.08,
    emissive:new THREE.Color(type.glow),emissiveIntensity:.14,emissiveMap:tex});
  const shell=new THREE.Mesh(new THREE.LatheGeometry(profile(),36),shellMat);
  shell.castShadow=true;body.add(shell);
  const crackMat=new THREE.MeshBasicMaterial({map:crackTexture(),transparent:true,opacity:0,depthWrite:false});
  const cracks=new THREE.Mesh(new THREE.LatheGeometry(profile(),36),crackMat);
  cracks.scale.setScalar(1.012);body.add(cracks);
  // shell halves (hidden until opening): top cap + bottom cup
  const pts=profile(),half=11;
  const top=new THREE.Mesh(new THREE.LatheGeometry(pts.slice(half),36),shellMat.clone());
  const bottom=new THREE.Mesh(new THREE.LatheGeometry(pts.slice(0,half+1),36),shellMat.clone());
  top.material.side=bottom.material.side=THREE.DoubleSide;
  top.visible=bottom.visible=false;body.add(top,bottom);
  // nest: twig ring + soft glow motes
  const nest=new THREE.Group();
  const twig=new THREE.MeshStandardMaterial({color:'#6a4a2e',roughness:1,flatShading:true});
  for(let i=0;i<14;i++){const a=i/14*6.28;
    const t=new THREE.Mesh(new THREE.CylinderGeometry(.045,.06,1.15,5),twig);
    t.position.set(Math.cos(a)*.62,.08,Math.sin(a)*.62);
    t.rotation.set(Math.PI/2.25*Math.sin(a),0,-Math.PI/2.25*Math.cos(a)+.5);t.castShadow=true;nest.add(t)}
  const cushion=new THREE.Mesh(new THREE.CylinderGeometry(.66,.78,.22,20),
    new THREE.MeshStandardMaterial({color:'#4d7f45',roughness:1,flatShading:true}));
  cushion.position.y=.05;cushion.receiveShadow=true;nest.add(cushion);root.add(nest);
  const motes=glowPoints(Array.from({length:26},()=>[(Math.random()-.5)*2.2,.3+Math.random()*1.9,(Math.random()-.5)*2.2]).flat(),
    type.glow,.32,.75);
  root.add(motes);
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:motes.material.map,color:type.glow,
    transparent:true,opacity:.34,depthWrite:false,blending:THREE.AdditiveBlending}));
  halo.scale.setScalar(3.4);halo.position.y=.85;root.add(halo);
  body.position.y=.16;
  let phase=Math.random()*6.28;
  return{root,body,type,shell,cracks,top,bottom,halo,motes,
    setGlow(k){shellMat.emissiveIntensity=.14+k*1.5;halo.material.opacity=.34+k*.5;
      halo.scale.setScalar(3.4+k*2.4)},
    setCracks(k){crackMat.opacity=Math.min(1,k)},
    openShell(k){ // k 0..1
      shell.visible=cracks.visible=k<.02;top.visible=bottom.visible=k>=.02;
      top.position.set(-k*.9,.16+k*1.05,-k*.35);top.rotation.z=k*2.1;top.rotation.x=-k*.7;
      bottom.position.y=.16-k*.05;bottom.rotation.z=k*.32;bottom.rotation.x=k*.18;
    },
    update(t,near){
      body.position.y=.16+Math.sin(t*1.6+phase)*.055;       // gentle float
      body.rotation.y=Math.sin(t*.5+phase)*.14;
      motes.rotation.y=t*.35;motes.position.y=Math.sin(t*1.1+phase)*.12;
      halo.material.opacity=(near?.5:.34)+Math.sin(t*2.2+phase)*.08;
    }};
}
export const babyName=()=>BABY_NAMES[Math.random()*BABY_NAMES.length|0];
