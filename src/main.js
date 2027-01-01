import * as THREE from 'three';
import './style.css';
import {createTracker} from './ui/tracker.js';
import {fadeFocus} from './world/fade.js';
import {createVoice} from './dragon/voice.js';
import {createDragon} from './dragon/brain.js';
import {createDragonUI} from './ui/dragon.js';
import {createEggSystem} from './dragon/eggsystem.js';
import {createRiding} from './dragon/riding.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createTerrain} from './world/terrain.js';
import {createWater} from './world/water.js';
import {createSky} from './world/sky.js';
import {createScenery} from './world/scenery.js';
import {createCharacter} from './player/character.js';
import {createController} from './player/controller.js';
import {createCamera} from './player/camera.js';
import {createHud} from './ui/hud.js';
import {createEffects} from './player/effects.js';
import {createAudio} from './player/audio.js';
import {createCombat} from './combat/combat.js';
import {createRegions} from './world/regions3d.js';
import {createEmerald} from './world/emerald.js';
import {createKingdoms} from './world/kingdoms.js';
import {createPalace} from './world/palace.js';
import {createSanctuary} from './dragon/sanctuary.js';
import {createAdventure} from './adventure/adventure.js';
import {createAtmosphere} from './world/atmosphere.js';
import {createDungeons} from './dungeon/dungeons.js';
import {createWorldPolish} from './world/world-polish.js';

// Async init: yields between creation steps (see bootStep) without
// requiring top-level-await browser support.
(async()=>{
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.25)); // start conservative, adaptive quality steps up with headroomrenderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.14; // V7.1 brighter, sunset-safe
document.body.prepend(renderer.domElement);
// Yield between heavy creation steps so the boot screen actually paints
// and updates instead of freezing for the whole synchronous build.
const bootStep=async msg=>{const m=document.getElementById('boot-msg');if(m)m.textContent=msg;await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)))};
await bootStep('waking the dragons…');

const scene=new THREE.Scene(),hud=createHud();
const sky=createSky(scene),water=createWater(scene);scene.add(createTerrain());
const world=createScenery(scene),hero=createCharacter();scene.add(hero.root);
await bootStep('building the kingdoms…');
const regions3d=createRegions(scene,world.colliders,world.islands);
createEmerald(scene,world.colliders);
world.landmarks=createKingdoms(scene,world.colliders);
// Stage 10: palace progression hooks. Closures reference systems
// created below; they are only called after the first frame.
await bootStep('raising the Dragon Palace…');
const palace=createPalace(scene,world.colliders,{
  getState:()=>eggs.state,
  persist:()=>eggs.persist(),
  onRestore:()=>sanctuary.refresh(true),
  grantCache:(reward,label)=>combat.grant(reward,label),
  openInventory:()=>dispatchEvent(new KeyboardEvent('keydown',{code:'KeyI'})),
});
world.landmarks.push(palace.landmark);
const worldPolish=createWorldPolish(scene,world.colliders,world.islands);
const view=createCamera(renderer.domElement,hero.root.position,world.colliders,world.islands);
const move=createController(hero,world.colliders,hud.state,world.islands);
const fx=createEffects(scene),sfx=createAudio();
await bootStep('summoning Zephyra…');
const dragon=createDragon(scene,world.colliders),voice=createVoice(view.cam,dragon.model.bones.head);
const ridingRef={mounted:false};
const eggs=createEggSystem(scene,{hud,dragon,sfx,islands:world.islands,riding:ridingRef});
const riding=createRiding(scene,{dragon,hero,move,view,hud,eggs,world,sfx,fx});
Object.defineProperty(ridingRef,'mounted',{get:()=>riding.mounted});
const dragonUI=createDragonUI(dragon,hud,voice,eggs,riding);
const sanctuary=createSanctuary(scene,{eggs,hud,riding,colliders:world.colliders});
await bootStep('arming for adventure…');
const combat=createCombat(scene,{hero,dragon,hud,view,riding,sfx,eggs,world});
dragon.voice=voice;
const adventure=createAdventure(scene,{hero,hud,eggs,combat,dragon,move,riding,sfx,world});
const tracker=createTracker(world.landmarks);
const atmosphere=createAtmosphere(scene,{sky});
await bootStep('carving the dungeons…');
const dungeons=createDungeons(scene,{hero,hud,eggs,combat,dragon,move,riding,view,world,adventure,atmosphere});
let wasRolling=false,rollDustT=0,crystalT=0,booted=false;
addEventListener('resize',()=>{view.cam.aspect=innerWidth/innerHeight;view.cam.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});

await bootStep('lighting the world…');
const composer=new EffectComposer(renderer,new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:4}));
composer.addPass(new RenderPass(scene,view.cam));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth/2,innerHeight/2),.45,.5,.95));
composer.addPass(new OutputPass());
const fit=()=>{composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(innerWidth,innerHeight)};
fit();addEventListener('resize',fit);
let bloom=true;addEventListener('keydown',e=>{if(e.code==='KeyB'&&!e.repeat)bloom=!bloom});

// Stage 12 adaptive quality: frame-time EMA steps pixel ratio, shadow
// map, particle density and (last) bloom down on slow devices, and
// back up when there is headroom. One step per check, with hysteresis.
const QUALITY=[
  {pr:Math.min(devicePixelRatio,1.5),shadow:2048,fx:1,bloom:true},
  {pr:Math.min(devicePixelRatio,1.25),shadow:2048,fx:.75,bloom:true},
  {pr:1,shadow:1024,fx:.55,bloom:true},
  {pr:1,shadow:1024,fx:.4,bloom:false},
];
let quality=0,qualityNext=0,frameEma=16,bootNow=performance.now();
const perf={frameMs:16,quality:0,subsystems:{},drawCalls:0,triangles:0};
function applyQuality(q){
  quality=q;perf.quality=q;
  const def=QUALITY[q];
  renderer.setPixelRatio(def.pr);renderer.setSize(innerWidth,innerHeight);fit();
  const sun=sky.sun;
  if(sun&&sun.shadow.mapSize.x!==def.shadow){
    sun.shadow.mapSize.set(def.shadow,def.shadow);
    if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}
  }
  combat.setFxQuality(def.fx);
}
renderer.info.autoReset=false; // perf: count the whole frame incl. composer

// Start at a quality the device can sustain: software renderers and
// low-power/mobile devices begin stepped down; adaptive quality below
// steps back up when there is headroom, so capable GPUs lose nothing.
try{
  const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
  const gpu=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):'';
  const software=/swiftshader|llvmpipe|software/i.test(gpu);
  const lowPower=(navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=4||/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  if(software)applyQuality(3);else if(lowPower)applyQuality(2);
}catch{/* quality detection is best-effort */}
perf.initialQuality=quality;
// Debug/automation handle (headless checks drive the real game through it)
window.__dragonLegends={scene,hero,palace,sanctuary,eggs,move,view,dragon,riding,hud,world,combat,adventure,dungeons,atmosphere,worldPolish,renderer,perf};
const clock=new THREE.Clock();let t=0,tick=0;
// Subsystem isolation: a throw inside one system must not kill the
// animation loop (three stops scheduling frames after a callback
// throw). Errors are logged once per subsystem, never silently eaten,
// and the rest of the frame still runs.
const safeErrors=new Set();
const safe=(name,fn,fallback)=>{
  const t0=performance.now();
  try{return fn()}catch(err){
    if(!safeErrors.has(name)){safeErrors.add(name);console.error(name+' error (loop continues)',err)}
    return fallback}
  finally{
    const ms=Math.min(250,performance.now()-t0),prev=perf.subsystems[name]; // cap shader-compile first frame
    perf.subsystems[name]=prev===undefined?ms:prev*.92+ms*.08;
  }};
const palaceOpts={hud,mounted:false,suppressPrompt:false};
let lastFrameNow=performance.now();
renderer.setAnimationLoop(()=>{
  const rawDt=clock.getDelta(),dt=Math.min(rawDt,.05);t+=dt;
  const nowMs=performance.now();
  frameEma=frameEma*.9+Math.min(100,nowMs-lastFrameNow)*.1;
  lastFrameNow=nowMs;perf.frameMs=frameEma;
  renderer.info.reset();
  // Real-time based (game dt is clamped, so it lags under heavy load).
  if(nowMs-bootNow>1500&&nowMs>qualityNext){
    qualityNext=nowMs+1500;
    if(frameEma>26&&quality<3)applyQuality(quality+1);
    else if(frameEma<12.5&&quality>0)applyQuality(quality-1);
  }
  const ride=safe('Riding',()=>riding.update(dt,t),{mounted:false,motion:null});
  const motion=ride.mounted?ride.motion:safe('Player controller',()=>move(dt,t,view.yaw),
    {speed:0,grounded:true,rolling:false,landImpact:0,inWater:false});
  safe('Camera',()=>view.update(dt,motion,!ride.mounted&&dragon.following?dragon.pos:null));
  view.cam.updateMatrixWorld();fadeFocus.value.copy(hero.root.position).setY(hero.root.position.y+1.4).applyMatrix4(view.cam.matrixWorldInverse);
  if(fx.update(dt,t,hero.root,motion,world.crystals))sfx.step(motion.sprinting,motion.inWater);
  if(motion.justJumped)sfx.jump();
  if(motion.justRolled)sfx.roll();
  if(motion.rolling&&(rollDustT-=dt)<=0){rollDustT=.09;fx.burst(hero.root.position,4,1.6,'#d8c9a8',.8)}
  if(motion.landImpact>0){
    fx.burst(hero.root.position,10+motion.landImpact*14,2.2+motion.landImpact*2.4,'#e2d3ac',1.2);
    if(motion.inWater)sfx.splash();else sfx.land(motion.landImpact);
  }
  wasRolling=motion.rolling;
  if((crystalT+=dt)>.1){crystalT=0;for(const c of world.crystals)if(c.visible&&Math.hypot(c.position.x-hero.root.position.x,c.position.z-hero.root.position.z)<1.6&&Math.abs(c.position.y-hero.root.position.y-1.3)<2){c.visible=false;hud.collect()}}
  if((tick+=dt)>.25){tick=0;hud.state.hp=Math.min(hud.state.maxHp||100,hud.state.hp+.35);hud.update()}
  voice.setMuted(sfx.muted);
  if(!ride.mounted)safe('Dragon AI',()=>dragon.update(dt,hero.root.position,view.yaw));
  safe('Dragon UI',()=>dragonUI(hero.root.position));
  safe('Combat',()=>combat.update(dt,t,motion));
  safe('Egg system',()=>eggs.update(dt,t,hero.root.position,motion));
  safe('Sanctuary',()=>sanctuary.update(dt,t,hero.root.position));
  palaceOpts.mounted=ride.mounted;palaceOpts.suppressPrompt=!!sanctuary.nearId;
  safe('Palace',()=>palace.update(dt,t,hero.root.position,palaceOpts));
  safe('Tracker',()=>tracker.update(hero.root.position,view.yaw));
  safe('Scenery',()=>world.update(t));
  safe('World polish',()=>worldPolish.update(t));
  safe('Water',()=>water(t));
  safe('Sky',()=>sky(t,hero.root.position));
  safe('Regions',()=>regions3d.update(dt,t,hero.root.position));
  safe('Adventure',()=>adventure.update(dt,t));
  safe('Dungeons',()=>dungeons.update(dt,t,motion));
  safe('Atmosphere',()=>{const at=atmosphere.update(dt,t,hero.root.position,adventure.region);if(at?.exposure)renderer.toneMappingExposure=at.exposure;atmosphere.setMuted?.(sfx.muted)});
  safe('Render',()=>{(bloom&&QUALITY[quality].bloom)?composer.render():renderer.render(scene,view.cam)});
  if(!booted){booted=true;window.__dragonLegendsReady=performance.now();dispatchEvent(new Event('dragon-legends-ready'));const b=document.getElementById('boot');if(b){b.style.opacity='0';setTimeout(()=>b.remove(),500)}}
  perf.drawCalls=renderer.info.render.calls;
  perf.triangles=renderer.info.render.triangles;
});

})().catch(err=>{console.error('Dragon Legends failed to start',err);const m=document.getElementById('boot-msg');if(m)m.textContent='Something went wrong loading — please refresh.';window.__dragonLegendsBootError=String(err&&err.message||err)});
