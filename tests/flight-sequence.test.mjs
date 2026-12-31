import {test} from 'node:test';import assert from 'node:assert/strict';
import {createFlight,stepFlight,canDismount} from '../src/dragon/flight.js';
// Full V5.1 sequence, twice: takeoff, accel, turn both, dive, ascend,
// stamina out, glide, land, dismount-ready, repeat.
test('full flight sequence x2',()=>{
  const s=createFlight();let alt=0;const DT=.05;
  const step=(input,env={})=>{stepFlight(s,input,DT,{clearance:alt,...env});alt=Math.max(0,alt+s.vy*DT);return s.events};
  for(let lap=0;lap<2;lap++){
    assert.equal(s.mode,'mounted');assert.ok(canDismount(s,0));
    step({forward:true});assert.equal(s.mode,'takeoff');
    for(let i=0;i<60;i++)step({forward:true,boost:true});
    assert.equal(s.mode,'flying');assert.ok(s.speed>26,`boost ${s.speed}`);assert.ok(alt>3);
    const y0=s.yaw;for(let i=0;i<20;i++)step({forward:true,left:true});assert.ok(s.yaw>y0&&s.roll<-.3);
    for(let i=0;i<40;i++)step({forward:true,right:true});assert.ok(s.roll>.3);
    alt=Math.max(alt,45);const v0=s.speed;for(let i=0;i<40;i++)step({forward:true,descend:true});
    assert.ok(s.vy<-4&&s.speed>v0-2,`dive vy ${s.vy} speed ${s.speed}`);
    alt=Math.max(alt,30);
    for(let i=0;i<30;i++)step({forward:true,ascend:true});assert.ok(s.vy>4);
    s.stamina=3;let sawLow=false,sawEx=false;
    for(let i=0;i<200&&!s.exhausted;i++){const e=step({forward:true});sawLow ||= e.includes('lowStamina');sawEx ||= e.includes('exhausted')}
    assert.ok(s.exhausted&&sawEx);assert.ok(s.lowStamina);
    alt=Math.max(alt,25);
    for(let i=0;i<40;i++)step({left:true}); // steerable exhausted glide
    assert.ok(s.gliding&&s.wingOpen>.9&&s.flapAmp<.3,`glide open ${s.wingOpen} amp ${s.flapAmp}`);
    let landed=false;
    for(let i=0;i<2000&&s.mode!=='mounted';i++){const e=step({back:true,descend:true});landed ||= e.includes('landed')}
    assert.ok(landed&&s.mode==='mounted',`landed mode ${s.mode}`);assert.ok(canDismount(s,0));
    for(let i=0;i<200;i++)step({}); // regen
    assert.ok(s.stamina>60&&!s.exhausted,`regen ${s.stamina}`);
  }
});
test('blocked landing inside obstacle, then safe landing',()=>{
  const s=createFlight();s.mode='flying';s.airborne=true;s.speed=12;s.vy=-3;
  let blocked=0;
  for(let i=0;i<40;i++){stepFlight(s,{descend:true},.05,{clearance:.5,landable:false});blocked+=s.events.filter(e=>e==='blockedLanding').length;assert.notEqual(s.mode,'landing')}
  assert.equal(blocked,1);
  for(let i=0;i<60&&s.mode!=='landing';i++)stepFlight(s,{back:true,descend:true},.05,{clearance:.05,landable:true});
  assert.equal(s.mode,'landing');
});
