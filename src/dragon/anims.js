import * as THREE from 'three';
const TAU=Math.PI*2,{sin,cos,max,min}=Math;
const NAMES=['hips','spine','chest','neck1','neck2','look','head','jaw',...[0,1,2,3,4,5].map(i=>'tail'+i),
  ...['L','R'].flatMap(n=>['fu','fl','ff','hu','hl','hf','wa','wb','wc','f0','f1','f2','f3'].map(b=>b+n))];
const clamp01=v=>max(0,min(1,v));
const smooth=v=>{v=clamp01(v);return v*v*(3-2*v)};
// Keyframe track: keys are [u,value] pairs, smoothstep-interpolated.
function key(u,keys){
  if(u<=keys[0][0])return keys[0][1];
  for(let i=1;i<keys.length;i++){
    if(u<=keys[i][0]){
      const[a,va]=keys[i-1],[b,vb]=keys[i];
      return va+(vb-va)*smooth((u-a)/(b-a||1));
    }
  }
  return keys[keys.length-1][1];
}
// Two-phase wingbeat waveform, +1 = wings fully raised, -1 = fully down.
// The downstroke (power phase) takes ~42% of the cycle and the recovery
// upstroke the slower remainder, with a soft dwell at each extreme —
// unlike a plain sine, which spends equal time going each way.
function flapWave(q){
  const u=((q/TAU)%1+1)%1,down=.42;
  return u<down?1-2*smooth(u/down):-1+2*smooth((u-down)/(1-down));
}
const flapRate=q=>(flapWave(q+.12)-flapWave(q-.12))/.24; // >0 recovering, <0 driving down

// Wing pose. open: 0 folded .. 1 spread. flap: root (shoulder) flap angle.
// lag: extra angle on the outer wing (wb/wc) so it trails the shoulder.
// opts: dihedral (raised V when spread), sweep (tips swept back),
// pitch (membrane pronation/supination), finger (feather-finger flex),
// fan (finger spread gradient), flutter (per-finger micro motion phase).
function wings(p,open,flap=0,lag=0,opts={}){
  const f=1-open,{dihedral=0,sweep=0,pitch=0,fan=0,flutter=null}=opts;
  const finger=opts.finger??lag;
  for(const[n,s]of[['L',1],['R',-1]]){
    p['wa'+n]=[pitch,s*(1.25*f-sweep*open),s*(flap+dihedral*open-.1*f)];
    p['wb'+n]=[pitch*.65,s*(-2.3*f+sweep*.5*open),s*(-.15*f+lag+dihedral*.38*open)];
    p['wc'+n]=[pitch*.4,s*(1.6*f-sweep*.3*open),s*(lag*.92+dihedral*.22*open)];
    [.19,.74,1.22,1.65].forEach((th,i)=>{
      p['f'+i+n]=[
        pitch*(.3-i*.08)+(flutter!==null?sin(flutter+i*1.7)*.018*open:0),
        s*((1-th)*f*.88+(sweep*(.35+i*.22)-fan*(i-1.5)*.09)*open),
        s*(finger*(.3+i*.17)+dihedral*(.05+i*.035)*open)];
    });
  }
}
// Tail sway waveform: main travelling wave + a smaller second harmonic so
// the tip flicks instead of swinging like a rigid pendulum. Harmonic weight
// comes from the personality tailWave value.
function tail(p,q,amp,lift=0,curl=0){const h=(ZEPHYRA_PERSONALITY.tailWave-1)*.9;
  for(let i=0;i<6;i++)p['tail'+i]=[lift*(1-i*.08),
    (sin(q-i*.7)+h*sin(q*2-i*1.15))*amp+curl,0]}
// Tucked flight legs with a slight trailing sway; reach=1 extends them
// down/forward for landing or hovering.
function flightLegs(p,reach=0,sway=0){
  for(const n of['L','R']){
    p['fu'+n]=[.72-1.25*reach+sway,0,0];p['fl'+n]=[.95+.15*reach,0,0];
    p['ff'+n]=[.35-.85*reach,0,0];
    p['hu'+n]=[.82-1.35*reach+sway*.8,0,0];p['hl'+n]=[.32+.65*reach,0,0];
    p['hf'+n]=[.55-1.05*reach,0,0];
  }
}
// two-bone IK so planted feet move back at exactly the ground speed
const LEGS={f:[[1.75,1],[.95,.82],[.22,1.05]],h:[[1.65,-.75],[1,-.3],[.22,-.8]]};
const ang=(a,b)=>Math.atan2(b[1]-a[1],-(b[0]-a[0])),len=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function step(p,u,{stride,duty,lift},bob){
  for(const[n,off]of[['L',0],['R',.5]])for(const[kind,o]of[['f',off],['h',off+.5]]){
    const[U,K,A]=LEGS[kind],c=(u+o)%1,w=(c-duty)/(1-duty);
    const dz=c<duty?stride*(.5-c/duty):stride*(w*w*(3-2*w)-.5),dy=(c<duty?0:sin(w*Math.PI)*lift)-bob;
    const T=[A[0]+dy,A[1]+dz],l1=len(U,K),l2=len(K,A),d=min(l1+l2-.002,len(U,T)),side=Math.sign(ang(U,K)-ang(U,A));
    const a1=ang(U,T)+side*Math.acos(max(-1,min(1,(l1*l1+d*d-l2*l2)/(2*l1*d)))),knee=[U[0]-l1*cos(a1),U[1]+l1*sin(a1)];
    const t1=ang(U,K)-a1,t2=ang(K,A)-ang(knee,T)-t1;
    p[kind+'u'+n]=[t1,0,0];p[kind+'l'+n]=[t2,0,0];p[kind+'f'+n]=[-t1-t2,0,0];
  }
}
const GAIT={walk:{stride:1.2,duty:.6,lift:.28,dur:1.1},run:{stride:1.5,duty:.4,lift:.45,dur:.68}};
export const SPEED=Object.fromEntries(Object.entries(GAIT).map(([k,g])=>[k,g.stride/(g.duty*g.dur)]));
// V8.2 Zephyra personality: proud + curious. Same field names as the
// legendaries' def.anim personality params (see legendary.js), so brain /
// riding overlays can treat all six dragons uniformly. headTilt = curious
// head-roll amplitude, blinkRate/breathRate = multipliers on the base
// blink/breathing cadence, jawAmp = idle jaw micro-movement, tailWave =
// tail waveform character, idleEnergy = how lively idle fidgets are.
export const ZEPHYRA_PERSONALITY={headTilt:.34,blinkRate:1.15,jawAmp:.08,
  tailWave:1.12,idleEnergy:.78,breathRate:1.08};
// V8.2 ability phasing: every ability clip is authored prep -> attack ->
// recovery. Boundaries are clip-u fractions; animator.chargePhase (brain.js)
// reports which phase is live so combat/FX can sync to the wind-up.
export const ABILITY_PHASES={
  breath:{prep:.32,attack:.78},wingblast:{prep:.3,attack:.62},
  roar:{prep:.32,attack:.75},shield:{prep:.38,attack:.82}};
export function abilityPhase(name,u){
  const b=ABILITY_PHASES[name];
  if(!b)return{mode:name||null,phase:'none',amount:0,u:0};
  const x=clamp01(u);
  if(x<b.prep)return{mode:name,phase:'prep',amount:smooth(x/b.prep),u:x};
  if(x<b.attack)return{mode:name,phase:'attack',amount:1,u:x};
  return{mode:name,phase:'recovery',amount:1-smooth((x-b.attack)/(1-b.attack||1)),u:x};
}
// Prep / recovery envelopes shared by the ability poses below.
const prepEnv=u=>key(u,[[0,0],[.2,1],[.42,0],[1,0]]);
const recEnv=u=>key(u,[[0,0],[.68,0],[.85,1],[1,0]]);
const POSES={
  // Idle (proud/curious): breathing chest, neck sway, head turning with an
  // occasional curious tilt, jaw micro-movement, and a periodic half wing
  // stretch before the wings fold away again. Rates/amplitudes are driven
  // by ZEPHYRA_PERSONALITY.
  idle:[4,(p,q)=>{const P=ZEPHYRA_PERSONALITY,stretch=max(0,sin(q*(.65+P.idleEnergy*.45)))**8;
    const br=sin(q*2*P.breathRate);
    wings(p,.04+stretch*(.18+P.idleEnergy*.16),stretch*.2,stretch*.11,{fan:.4});
    tail(p,q,.13);p.neck1=[sin(q)*.04,sin(q)*.12*P.idleEnergy,sin(q*.5)*.03];
    p.neck2=[sin(q*2*P.breathRate)*.02,sin(q+.6)*.07,0];
    p.head=[sin(q*2)*.05,sin(q)*.2*P.idleEnergy,
      max(0,sin(q*.5+1.2))**3*P.headTilt*(sin(q*.25)>0?1:-1)];
    p.jaw=[.02+max(0,sin(q*.75+2))**6*P.jawAmp+max(0,br)*.012,0,0];
    p.chest=[br*.017,0,0];return br*.012}],
  // Ground turn: pivot-stepping in place — feet shuffle around the turn,
  // spine/chest twist into it, head leads, wings half-open for balance and
  // the tail counter-curls. Root yaw itself is driven by brain.js.
  turn:[.95,(p,q,u)=>{const bob=-.1+sin(q*2)*.035;
    wings(p,.34+sin(q*2)*.05,.1+sin(q*2-1)*.06,sin(q*2-1.4)*.07,{sweep:.08,fan:.5});
    step(p,u,{stride:.62,duty:.55,lift:.34},bob);
    tail(p,q,.09,.06,.3+sin(q)*.06);
    p.hips=[0,sin(q)*.1,sin(q)*.05];p.spine=[.04,.2+sin(q)*.07,-.06];
    p.chest=[.03,.18,sin(q*2)*.03];
    p.neck1=[-.04,.3,sin(q)*.05];p.neck2=[0,.16,0];
    p.head=[-.06,.3+sin(q*2)*.05,-ZEPHYRA_PERSONALITY.headTilt*.45];
    p.jaw=[.05,0,0];return bob}],
  // Rest: settled loaf/sit — hips down, hind legs folded, front legs
  // braced, wings draped half-folded, tail curled round, head up but
  // drowsy with slow deep breathing. Awake (unlike sleep), so she can be
  // mounted straight out of it.
  rest:[5,(p,q)=>{const P=ZEPHYRA_PERSONALITY,br=sin(q*P.breathRate);
    wings(p,.13+max(0,sin(q*.5))**6*.1,-.04+br*.015,br*.01,{fan:.3});
    tail(p,q*.7,.05,.02,.42);
    for(const n of['L','R']){
      p['fu'+n]=[-.32,0,0];p['fl'+n]=[.42,0,0];p['ff'+n]=[-.1,0,0];
      p['hu'+n]=[-.95,0,0];p['hl'+n]=[1.85,0,0];p['hf'+n]=[-.9,0,0]}
    p.spine=[.12+br*.012,0,0];p.chest=[.08+br*.02,0,0];
    p.neck1=[.34+br*.025,sin(q*.5)*.14,0];p.neck2=[.14,sin(q*.5+.7)*.08,0];
    p.head=[-.3+br*.02,sin(q*.5+1.1)*.12,
      max(0,sin(q*.5+2.4))**4*P.headTilt*.7];
    p.jaw=[.03+max(0,sin(q*.5+4))**8*P.jawAmp*1.4,0,0]; // occasional yawn
    return -.58+br*.02}],
  // Wing stretch (one-shot): crouch, unfold both wings up and out to full
  // span with fingers fanned, arch the neck, yawn, hold with a tremble,
  // then fold everything away. Prep / hold / recovery keyframed.
  stretch:[2.8,(p,q,u)=>{
    const open=key(u,[[0,.05],[.18,.35],[.42,1],[.68,1],[.88,.3],[1,.05]]);
    const flap=key(u,[[0,0],[.18,-.15],[.42,.72],[.68,.6],[.88,.08],[1,0]]);
    const tremble=key(u,[[0,0],[.42,0],[.5,1],[.68,1],[.76,0],[1,0]])*sin(u*95)*.012;
    wings(p,open,flap+tremble,flap*.45+tremble,{sweep:key(u,[[0,0],[.42,-.18],[.68,-.12],[1,0]]),
      fan:key(u,[[0,.2],[.42,1],[.68,1],[1,.2]]),flutter:q*3});
    tail(p,q,.07,key(u,[[0,0],[.42,.16],[.68,.12],[1,0]]),key(u,[[0,.1],[.42,-.06],[1,.1]]));
    const crouch=key(u,[[0,0],[.16,1],[.42,.25],[.68,.25],[1,0]]);
    for(const n of['L','R']){
      p['fu'+n]=[-crouch*.5,0,0];p['fl'+n]=[crouch*.85,0,0];p['ff'+n]=[crouch*.35,0,0];
      p['hu'+n]=[-crouch*.6,0,0];p['hl'+n]=[crouch*1.0,0,0];p['hf'+n]=[-crouch*.4,0,0]}
    p.spine=[key(u,[[0,0],[.16,.14],[.42,-.14],[.68,-.12],[1,0]]),0,0];
    p.chest=[key(u,[[0,0],[.42,-.16],[.68,-.14],[1,0]]),0,0];
    p.neck1=[key(u,[[0,0],[.16,.12],[.42,-.34],[.68,-.3],[1,0]]),0,0];
    p.neck2=[key(u,[[0,0],[.42,-.18],[1,0]]),0,0];
    p.head=[key(u,[[0,0],[.42,-.26],[.68,-.2],[1,0]]),0,
      key(u,[[0,0],[.5,ZEPHYRA_PERSONALITY.headTilt*.6],[.68,ZEPHYRA_PERSONALITY.headTilt*.6],[1,0]])];
    p.jaw=[key(u,[[0,0],[.35,.1],[.5,.55],[.68,.45],[.85,.05],[1,0]]),0,0];
    return key(u,[[0,0],[.16,-.34],[.42,.14],[.68,.1],[1,0]])}],
  // Dive: wings swept back and partly tucked against the airflow, fingers
  // trailing, neck/head streamlined into the descent, tail straight as a
  // rudder, legs tucked. Small flutter corrections only.
  dive:[1.6,(p,q)=>{
    const flutter=sin(q*3)*.02+sin(q*7+1)*.008;
    wings(p,.52+sin(q*2)*.03,-.28+flutter,-.16+flutter*1.4,
      {sweep:.58,dihedral:-.12,pitch:.14+sin(q*3)*.03,finger:-.22,fan:.25,flutter:q*4});
    tail(p,q,.035,.1+sin(q*2)*.02);
    p.spine=[.1+sin(q*2)*.015,0,0];p.chest=[.12,0,0];
    p.neck1=[.46,sin(q)*.03,0];p.neck2=[.12,0,0];p.head=[-.46,sin(q+1)*.04,0];
    p.jaw=[.06,0,0];
    flightLegs(p,0,sin(q*3)*.012);
    return sin(q*2)*.03}],
  walk:[GAIT.walk.dur,(p,q,u)=>{const bob=-.14+sin(q*2)*.03;wings(p,.02,sin(q*2)*.02,sin(q*2-1)*.03);step(p,u,GAIT.walk,bob);tail(p,q,.2,sin(q*2)*.025);p.neck1=[sin(q*2)*.06,sin(q)*.06,0];p.head=[-sin(q*2)*.06,-sin(q)*.04,0];return bob}],
  run:[GAIT.run.dur,(p,q,u)=>{const bob=-.22+sin(q*2)*.08;wings(p,.2,sin(q*2)*.07,sin(q*2-1.1)*.09,{sweep:.12});step(p,u,GAIT.run,bob);tail(p,q,.1,sin(q*2)*.06);p.neck1=[.3+sin(q*2)*.06,0,0];p.head=[-.25,0,0];return bob}],
  // Powered flight: fast deep downstroke, slower folded recovery. The
  // outer wing and feather fingers trail the shoulder by a phase lag, the
  // wing sweeps back and pronates on the drive, then partly folds and
  // supinates on recovery so it slips back up with less drag.
  fly:[1.15,(p,q)=>{
    const w=flapWave(q),wMid=flapWave(q-.65),wTip=flapWave(q-1.2),rate=flapRate(q);
    const root=w>0?w*.52:w*.68;                       // deeper below than above
    const lag=.34*(wMid-w)+.1*wMid;                   // elbow/wrist trail
    const recover=max(0,min(1,rate*.9));              // 1 mid-recovery
    wings(p,1,root+.06,lag,{sweep:.05+recover*.17,pitch:-rate*.13,
      finger:.3*(wTip-w)+.08*wTip,fan:.55-recover*.3,flutter:q*2});
    tail(p,q,.09,-.04+wMid*.06);
    p.spine=[w*.045,0,0];p.chest=[w*.06,0,0];
    p.neck1=[.4-w*.05,0,0];p.neck2=[.1,0,0];p.head=[-.4+w*.04,0,0];
    flightLegs(p,0,wMid*.05);
    return -.17*w-.05*wMid}],
  // Hover: upright body, broad slower beats, legs dangling, tail fanned
  // down as a brake. Deliberately subtle — a held station-keeping pose,
  // not a second takeoff.
  hover:[1.05,(p,q)=>{
    const w=flapWave(q),wMid=flapWave(q-.7),wTip=flapWave(q-1.25),rate=flapRate(q);
    wings(p,1,.14+(w>0?w*.34:w*.44),.3*(wMid-w)+.08*wMid,
      {dihedral:.1,sweep:.16+max(0,rate)*.1,pitch:-.18-rate*.1,
       finger:.26*(wTip-w),fan:.8,flutter:q*2});
    tail(p,q,.07,-.34+wMid*.05);
    p.spine=[-.16+w*.04,0,0];p.chest=[-.2+w*.05,0,0];
    p.neck1=[.12-w*.04,0,0];p.neck2=[.05,0,0];p.head=[-.12+w*.03,0,0];
    flightLegs(p,.72,wMid*.04);
    return -.1*w}],
  // Takeoff: crouch and unfold, one huge first downstroke with a leg
  // launch, a folded recovery, then a second driving beat into the climb.
  takeoff:[1.0,(p,q,u)=>{
    const open=key(u,[[0,.05],[.16,.6],[.3,1],[1,1]]);
    const flap=key(u,[[0,.05],[.18,.95],[.5,-.88],[.72,.72],[.93,-.55],[1,-.1]]);
    const lag=key(u,[[0,0],[.18,-.3],[.5,.42],[.72,-.28],[.93,.3],[1,.08]]);
    const sweep=key(u,[[0,0],[.18,-.05],[.5,.3],[.72,.12],[1,.18]]);
    wings(p,open,flap,lag,{sweep,pitch:key(u,[[0,0],[.18,.14],[.5,-.22],[.72,.12],[.93,-.16],[1,-.04]]),
      finger:lag*1.15,fan:key(u,[[0,0],[.3,.7],[.5,.35],[.72,.65],[1,.5]])});
    tail(p,q,.06,key(u,[[0,.05],[.18,.22],[.5,-.18],[1,-.28]]));
    const crouch=key(u,[[0,0],[.16,1],[.42,0],[1,0]]);
    const launch=key(u,[[0,0],[.18,0],[.5,1],[1,1]]);
    for(const n of['L','R']){
      p['fu'+n]=[-crouch*.85+launch*1.05,0,0];p['fl'+n]=[crouch*1.5-launch*.35,0,0];
      p['ff'+n]=[crouch*.7+launch*.55,0,0];
      p['hu'+n]=[-crouch*1.05+launch*1.3,0,0];p['hl'+n]=[crouch*1.75-launch*.9,0,0];
      p['hf'+n]=[-crouch*.55+launch*.95,0,0];
    }
    p.spine=[key(u,[[0,0],[.16,.16],[.5,-.1],[1,.05]]),0,0];
    p.chest=[key(u,[[0,0],[.16,.12],[.5,-.14],[1,.06]]),0,0];
    p.neck1=[key(u,[[0,0],[.16,-.18],[.5,.3],[1,.38]]),0,0];
    p.head=[key(u,[[0,0],[.16,.16],[.5,-.22],[1,-.36]]),0,0];
    return key(u,[[0,0],[.16,-.52],[.42,.05],[.65,.28],[1,.48]])}],
  // Glide: wings held out in a shallow dihedral V, fingers spread, with
  // small independent corrections — shoulder, outer wing and fingers each
  // micro-adjust on different harmonics so the wing feels alive in the air.
  glide:[2.6,(p,q)=>{
    const adjust=sin(q)*.032+sin(q*3+1.3)*.016;
    const lag=sin(q*2-.8)*.045+sin(q*5+.4)*.012;
    wings(p,1,.13+adjust,lag,{dihedral:.17+sin(q*2+2)*.02,sweep:.14+sin(q+2.1)*.025,
      pitch:-.05+sin(q*3-.6)*.03,finger:lag*1.3+sin(q*4+1)*.02,fan:1,flutter:q*3});
    tail(p,q,.11,-.02+sin(q-1)*.045,sin(q)*.03);
    p.spine=[.03+sin(q*2)*.012,0,0];p.chest=[.04,0,0];
    p.neck1=[.38+sin(q*2+.5)*.02,sin(q)*.05,0];p.neck2=[.08,0,0];
    p.head=[-.38,sin(q+1.2)*.07,0];
    flightLegs(p,0,sin(q*2)*.015);
    return sin(q)*.05+sin(q*3)*.012}],
  // Landing: flare with wings high and braking, legs reaching for the
  // ground, a second smaller brake, then touchdown crouch as the wings
  // fold away and the feet take the weight.
  land:[1.1,(p,q,u)=>{
    const open=key(u,[[0,1],[.55,1],[.78,.72],[1,.07]]);
    const flap=key(u,[[0,.42],[.3,-.3],[.52,.5],[.72,-.12],[.88,.16],[1,0]]);
    const lag=key(u,[[0,-.12],[.3,.34],[.52,-.2],[.72,.18],[1,0]]);
    wings(p,open,flap,lag,{dihedral:key(u,[[0,.2],[.52,.16],[.78,.05],[1,0]]),
      sweep:key(u,[[0,-.14],[.3,.22],[.52,-.08],[.78,.1],[1,0]]),
      pitch:key(u,[[0,.3],[.3,-.12],[.52,.26],[.78,0],[1,0]]),
      finger:lag*1.2,fan:key(u,[[0,1],[.7,.8],[1,0]])});
    tail(p,q,.07,key(u,[[0,-.3],[.55,-.38],[.8,-.1],[1,.02]]));
    const reach=key(u,[[0,.55],[.35,1],[.68,1],[.85,.35],[1,0]]);
    const absorb=key(u,[[0,0],[.72,0],[.88,1],[1,.55]]);
    flightLegs(p,reach,0);
    for(const n of['L','R']){
      p['fu'+n][0]-=absorb*.55;p['fl'+n][0]+=absorb*1.05;p['ff'+n][0]-=absorb*.5;
      p['hu'+n][0]-=absorb*.65;p['hl'+n][0]+=absorb*1.25;p['hf'+n][0]-=absorb*.6;
    }
    p.spine=[key(u,[[0,-.12],[.55,-.16],[.88,.14],[1,.02]]),0,0];
    p.chest=[key(u,[[0,-.1],[.55,-.12],[.88,.12],[1,0]]),0,0];
    p.neck1=[key(u,[[0,.18],[.55,.24],[.88,-.05],[1,.05]]),0,0];
    p.head=[key(u,[[0,-.2],[.55,-.26],[1,-.02]]),0,0];
    return key(u,[[0,.12],[.4,.02],[.72,-.08],[.88,-.46],[1,-.2]])}],
  // Roar, phased: prep = inhale crouch, head low, wings half-raised;
  // attack = head thrown up, wings flared, jaw wide with a shake;
  // recovery = head shake-off and settle.
  roar:[2.4,(p,q,u)=>{const prep=prepEnv(u),rec=recEnv(u);
    const e=key(u,[[0,0],[.25,.22],[.38,1],[.72,1],[1,0]]),sh=sin(u*90)*.03*e;
    wings(p,.04+prep*.3+e*.85,prep*.14+e*.34,e*.16,{sweep:e*.1-prep*.06,fan:e*.7+prep*.2});
    tail(p,q*2,.2,e*.1-prep*.04);
    p.chest=[-e*.12+prep*.1,0,0];p.neck1=[-e*.35+prep*.3,0,0];p.neck2=[-e*.2+prep*.14,0,0];
    p.head=[-e*.2+prep*.18+sh,sh+rec*sin(u*60)*.09,rec*.06];
    p.jaw=[prep*.16+e*(.72+sin(u*75)*.08),0,0];p.spine=[-e*.05+prep*.08,sh,0];
    return -prep*.16+e*.08+rec*sin(u*55)*.02}],
  // V6 combat: fire breath, phased — prep: rear back and inhale, head
  // raised, jaw cracking open as the glow builds; attack: head thrusts
  // forward, jaw wide; recovery: head lifts, jaw closes, shake-off.
  breath:[1.6,(p,q,u)=>{const prep=prepEnv(u),rec=recEnv(u);
    const e=key(u,[[0,0],[.3,.35],[.42,1],[.78,1],[1,0]]),sh=sin(u*70)*.02*e;
    wings(p,.3+prep*.25+e*.55,prep*.22+e*.3,e*.12,{sweep:e*.15-prep*.1,fan:e*.6+prep*.25});
    tail(p,q*2,.16,e*.08+prep*.05);
    p.chest=[-e*.16-prep*.1,0,0];
    p.neck1=[key(u,[[0,0],[.28,-.46],[.44,.34],[.78,.3],[1,0]]),0,0];
    p.neck2=[key(u,[[0,0],[.28,-.27],[.44,.18],[1,0]]),0,0];
    p.head=[key(u,[[0,0],[.28,-.34],[.44,.22],[1,0]])+sh,sh+rec*sin(u*58)*.07,0];
    p.jaw=[prep*.22+e*.82,0,0];p.spine=[-e*.07-prep*.04,0,0];
    return prep*.1+e*.1-rec*.03}],
  // V6 combat: wing blast, phased — prep: crouch and raise both wings
  // high; attack: huge double wing slam forward; recovery: rebound flap
  // and settle back to a folded stance.
  wingblast:[1.2,(p,q,u)=>{const prep=prepEnv(u),rec=recEnv(u);
    const open=key(u,[[0,.15],[.3,1],[.55,1],[1,.15]]);
    const flap=key(u,[[0,0],[.3,1.05],[.55,-1.0],[.78,.45],[1,0]]);
    wings(p,open,flap,flap*.4,{sweep:key(u,[[0,0],[.3,-.3],[.55,.45],[1,0]]),
      pitch:key(u,[[0,0],[.3,.16],[.55,-.35],[1,0]]),fan:key(u,[[0,.2],[.3,.85],[.55,1],[1,.2]])});
    tail(p,q*2,.12,key(u,[[0,0],[.3,.14],[.55,-.2],[1,0]]));
    p.chest=[key(u,[[0,0],[.3,-.18],[.55,.3],[1,0]]),0,0];
    p.neck1=[key(u,[[0,0],[.3,-.3],[.55,.42],[1,0]]),0,0];
    p.head=[key(u,[[0,0],[.3,.25],[.55,-.35],[1,0]]),rec*sin(u*52)*.06,0];
    p.jaw=[prep*.18+key(u,[[0,0],[.55,.5],[1,0]]),0,0];
    return key(u,[[0,0],[.18,-.18],[.3,.3],[.55,-.15],[.78,.06],[1,0]])}],
  // V6 combat: guardian shield, phased — prep: gather, wings rising and
  // drawing back; attack/hold: wings wrap forward around the rider;
  // recovery: unwrap and shake the wings out.
  shield:[1.8,(p,q,u)=>{const prep=prepEnv(u),rec=recEnv(u);
    const e=key(u,[[0,0],[.3,.3],[.44,1],[.8,1],[1,0]]);
    wings(p,.12+prep*.4+e*.62,prep*.38+e*.1,e*.2+prep*.08,
      {sweep:prep*.22-e*.85,fan:e*.9+prep*.3,pitch:e*.3-prep*.1});
    tail(p,q,.1,e*.12+prep*.04,.08*e);p.chest=[e*.1-prep*.08,0,0];
    p.neck1=[e*.28-prep*.16,0,0];p.neck2=[e*.1-prep*.06,0,0];
    p.head=[-e*.3+prep*.1,sin(q)*.08*e+rec*sin(u*50)*.08,0];
    p.jaw=[prep*.1+e*.13,0,0];return e*.08-prep*.05}],
  sleep:[5,(p,q)=>{const br=sin(q*ZEPHYRA_PERSONALITY.breathRate);
    wings(p,.02,br*.008,0);tail(p,0,0,.02,.36);
    for(const n of['L','R']){p['fu'+n]=[-1.25,0,0];p['fl'+n]=[-.2,0,0];p['ff'+n]=[1.45,0,0];p['hu'+n]=[-1,0,0];p['hl'+n]=[2.1,0,0];p['hf'+n]=[-1.1,0,0]}
    p.neck1=[1.05,.45,0];p.neck2=[.45,.45,0];p.head=[-.75,.3,0];
    p.chest=[br*.025,0,0];p.jaw=[.02+max(0,br)*.015,0,0];return -1.1+br*.025}]
};
export const ANIM_MODES=Object.keys(POSES);
export function createClips(hipsRest){
  const e=new THREE.Euler(),Q=new THREE.Quaternion();
  return Object.entries(POSES).map(([name,[dur,pose]])=>{
    const N=72,times=[],rot=Object.fromEntries(NAMES.map(b=>[b,[]])),hip=[];
    for(let i=0;i<=N;i++){
      const u=i/N,p={},y=pose(p,u*TAU,u)||0;times.push(u*dur);hip.push(hipsRest.x,hipsRest.y+y,hipsRest.z);
      for(const b of NAMES){e.set(...(p[b]||[0,0,0]));Q.setFromEuler(e);rot[b].push(Q.x,Q.y,Q.z,Q.w)}
    }
    return new THREE.AnimationClip(name,dur,[new THREE.VectorKeyframeTrack('hips.position',times,hip),
      ...NAMES.map(b=>new THREE.QuaternionKeyframeTrack(b+'.quaternion',times,rot[b]))]);
  });
}
