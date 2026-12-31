// V10.5 keyframed lighting: pure, deterministic, testable.
export const LIGHT_KEYS=[
 {u:0,name:'morning',fog:0xcfe4d8,hemi:0xd8ecff,sun:0xffe0b0,horizon:0xf6c9a8,zenith:0x4a7fd4,cloud:0xffffff,hemiI:1.55,sunI:2.2,exposure:1.12,star:0,glow:.25},
 {u:.22,name:'day',fog:0xc4e6ee,hemi:0xd6efff,sun:0xfff3e0,horizon:0xbfe3f2,zenith:0x2f6fd0,cloud:0xffffff,hemiI:1.8,sunI:2.85,exposure:1.14,star:0,glow:.15},
 {u:.42,name:'afternoon',fog:0xe8d9b8,hemi:0xffe4c0,sun:0xffd9a0,horizon:0xf2c48d,zenith:0x4a72c8,cloud:0xfff0dd,hemiI:1.6,sunI:2.5,exposure:1.13,star:0,glow:.3},
 {u:.53,name:'sunset',fog:0xe8956a,hemi:0xffb98a,sun:0xff8a3c,horizon:0xff9a5c,zenith:0x5a4a9e,cloud:0xffc4a3,hemiI:1.05,sunI:1.55,exposure:1.12,star:.08,glow:.65},
 {u:.60,name:'twilight',fog:0x5a5f9e,hemi:0x7a86c8,sun:0xb8c8ff,horizon:0xe87a8a,zenith:0x1c2a66,cloud:0x9a8fc0,hemiI:.78,sunI:.55,exposure:1.10,star:.45,glow:.9},
 {u:.72,name:'night',fog:0x1a2448,hemi:0x44548f,sun:0x9db8ff,horizon:0x2a3566,zenith:0x070d2e,cloud:0x4a5480,hemiI:.62,sunI:.48,exposure:1.08,star:1,glow:1},
 {u:.90,name:'deep-night',fog:0x141c3c,hemi:0x3c4a80,sun:0x9db8ff,horizon:0x222c58,zenith:0x050922,cloud:0x404a72,hemiI:.58,sunI:.46,exposure:1.08,star:1,glow:1},
 {u:.94,name:'dawn',fog:0xd8a8b8,hemi:0xffc8c0,sun:0xffb070,horizon:0xffb08a,zenith:0x4a5aa8,cloud:0xffd0c0,hemiI:1.0,sunI:1.3,exposure:1.11,star:.12,glow:.6},
];
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const lerp=(a,b,k)=>a+(b-a)*k;
function lerpColor(a,b,k){const r=lerp(a>>16&255,b>>16&255,k),g=lerp(a>>8&255,b>>8&255,k),bl=lerp(a&255,b&255,k);return (Math.round(r)<<16)|(Math.round(g)<<8)|Math.round(bl)}
export function sampleLighting(t,cycle=240){
 const u=(((t%cycle)+cycle)%cycle)/cycle;
 let i=LIGHT_KEYS.length-1;
 for(let j=0;j<LIGHT_KEYS.length;j++){const next=LIGHT_KEYS[(j+1)%LIGHT_KEYS.length];const end=next.u===0?1:next.u;if(u>=LIGHT_KEYS[j].u&&(j===LIGHT_KEYS.length-1||u<LIGHT_KEYS[j+1].u)){i=j;break}}
 const a=LIGHT_KEYS[i],b=LIGHT_KEYS[(i+1)%LIGHT_KEYS.length];
 const span=(b.u>a.u?b.u:1)-a.u,raw=span>0?clamp((u-a.u)/span,0,1):0,k=raw*raw*(3-2*raw);
 const out={u,name:k<.5?a.name:b.name};
 for(const key of ['fog','hemi','sun','horizon','zenith','cloud'])out[key]=lerpColor(a[key],b[key],k);
 for(const key of ['hemiI','sunI','exposure','star','glow'])out[key]=lerp(a[key],b[key],k);
 // Visibility floors: never black trees/player (V7.1/V8.3 lesson)
 out.hemiI=Math.max(.55,out.hemiI);out.sunI=Math.max(.42,out.sunI);out.exposure=clamp(out.exposure,1.05,1.18);
 out.star=clamp(out.star,0,1);out.glow=clamp(out.glow,0,1);
 return out;
}
export const PARTICLE_CAPS={weather:900,fireflies:130,motes:260};
