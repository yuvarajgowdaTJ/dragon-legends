// Phase 2 movement audio: fully procedural WebAudio, no assets.
// Context is created lazily on first user gesture (autoplay-safe).
// M toggles mute. All sounds are short filtered-noise / sine envelopes.
export function createAudio(){
  let ctx=null,master=null,muted=false;
  function ensure(){
    if(ctx){if(ctx.state==='suspended')ctx.resume();return true}
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC)return false;
    ctx=new AC();
    master=ctx.createGain();master.gain.value=muted?0:.5;master.connect(ctx.destination);
    return true;
  }
  addEventListener('pointerdown',ensure,{passive:true});
  addEventListener('keydown',e=>{
    if(e.code==='KeyM'&&!e.repeat){
      muted=!muted;
      if(master)master.gain.value=muted?0:.5;
    }else ensure();
  });
  function noise(dur,freq,type='lowpass',gain=.2,slideTo){
    if(!ctx||muted)return;
    const t=ctx.currentTime,len=Math.max(1,ctx.sampleRate*dur|0);
    const buf=ctx.createBuffer(1,len,ctx.sampleRate),d=buf.getChannelData(0);
    for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*(1-i/len);
    const src=ctx.createBufferSource();src.buffer=buf;
    const f=ctx.createBiquadFilter();f.type=type;f.frequency.setValueAtTime(freq,t);
    if(slideTo)f.frequency.exponentialRampToValueAtTime(slideTo,t+dur);
    const g=ctx.createGain();
    g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);
    src.connect(f).connect(g).connect(master);src.start();
  }
  function tone(freq,dur,gain=.12,slideTo){
    if(!ctx||muted)return;
    const t=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain();
    o.type='sine';o.frequency.setValueAtTime(freq,t);
    if(slideTo)o.frequency.exponentialRampToValueAtTime(slideTo,t+dur);
    g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);
    o.connect(g).connect(master);o.start();o.stop(t+dur+.02);
  }
  return{
    get muted(){return muted},
    step(sprinting,inWater){
      if(inWater)noise(.16,900,'bandpass',.10,500);
      else noise(.09,sprinting?520:420,'lowpass',sprinting?.16:.11);
    },
    jump(){noise(.18,600,'bandpass',.08,1400)},
    land(impact){noise(.22,300,'lowpass',.12+impact*.22,90);tone(72,.18,.10+impact*.12,44)},
    roll(){noise(.42,500,'bandpass',.16,1100)},
    splash(){noise(.3,1100,'bandpass',.14,600)}
  };
}
