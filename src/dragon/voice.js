import * as THREE from 'three';
export function createVoice(camera,head){
  const listener=new THREE.AudioListener(),sound=new THREE.PositionalAudio(listener),ctx=listener.context;
  camera.add(listener);head.add(sound);sound.setRefDistance(9);sound.setRolloffFactor(.8);
  let volume=.8,failed=false,muted=false,pending=false;
  try{const v=parseFloat(localStorage.getItem('roarVolume'));if(v>=0&&v<=1)volume=v}catch{}
  sound.setVolume(volume);
  new THREE.AudioLoader().load(import.meta.env.BASE_URL+'audio/zephyra-roar.wav',b=>sound.setBuffer(b),undefined,
    e=>{failed=true;console.warn('Roar sound failed to load',e)});
  const unlock=()=>{if(ctx.state!=='running')ctx.resume()};
  addEventListener('pointerdown',unlock);addEventListener('keydown',unlock);
  return{
    get failed(){return failed},get volume(){return volume},
    setVolume(v){volume=v;sound.setVolume(v);try{localStorage.setItem('roarVolume',v)}catch{}},
    play(){
      if(!sound.buffer||sound.isPlaying||pending)return;
      const start=()=>{pending=false;if(!sound.isPlaying)sound.play()};
      if(ctx.state==='running')start();
      else if(navigator.userActivation?.hasBeenActive){pending=true;ctx.resume().then(start,()=>pending=false)}
    },
    stop(){if(sound.isPlaying)sound.stop()},
    setMuted(m){if(m!==muted){muted=m;listener.setMasterVolume(m?0:1)}}
  };
}
