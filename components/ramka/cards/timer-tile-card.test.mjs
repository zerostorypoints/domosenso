import {test} from 'node:test';
import assert from 'node:assert/strict';
import './testing/dom-env.mjs';
import {stepUp, stepDown, hms, clock, parseDuration} from './timer-tile-card.js';

function mount(t,states,config={entity:'timer.demo',label:'Kitchen timer'}){
  const calls=[];
  const card=document.createElement('timer-tile-card');
  card.setConfig(config);document.body.append(card);
  t.after(()=>card.remove());
  const hass={language:'en',states,callService:(domain,service,data)=>{calls.push([domain,service,data]);},connection:{connected:true}};
  card.hass=hass;
  const $=s=>card.shadowRoot.querySelector(s);
  return {card,calls,$,set:s=>{card.hass={...hass,states:s};}};
}

test('arrow steps: 1 min to 10, 5 min to an hour, 15 min to 3 h, bounded',()=>{
  assert.equal(stepUp(1),2);assert.equal(stepUp(9),10);assert.equal(stepUp(10),15);assert.equal(stepUp(55),60);
  assert.equal(stepUp(60),75);assert.equal(stepUp(180),180);
  assert.equal(stepDown(1),1);assert.equal(stepDown(10),9);assert.equal(stepDown(15),10);assert.equal(stepDown(60),55);
  assert.equal(stepDown(75),60);
  let m=1;for(let i=0;i<60;i++)m=stepUp(m);assert.equal(m,180);
  for(let i=0;i<60;i++)m=stepDown(m);assert.equal(m,1);
});
test('durations and clocks',()=>{
  assert.equal(hms(300),'0:05:00');assert.equal(hms(3725),'1:02:05');
  assert.equal(parseDuration('0:05:00'),300);assert.equal(parseDuration('x'),null);
  assert.equal(clock(252),'4:12');assert.equal(clock(3725),'1:02:05');assert.equal(clock(0.2),'0:01');
});
test('idle: arrows change the duration without typing, Start sends it and remembers it',t=>{
  globalThis.localStorage?.clear?.();
  const x=mount(t,{'timer.demo':{state:'idle',attributes:{duration:'0:10:00'}}});
  assert.equal(x.card.shadowRoot.querySelector('input'),null);
  assert.equal(x.$('.set').textContent,'5 min');
  x.$('.up').click();x.$('.up').click();assert.equal(x.$('.set').textContent,'7 min');
  x.$('.down').click();assert.equal(x.$('.set').textContent,'6 min');
  assert.equal(x.$('.run').hidden,true);assert.equal(x.$('.ring').hidden,true);
  x.$('.start').click();
  assert.deepEqual(x.calls,[['timer','start',{entity_id:'timer.demo',duration:'0:06:00'}]]);
  if(globalThis.localStorage){
    const again=mount(t,{'timer.demo':{state:'idle',attributes:{}}});
    assert.equal(again.$('.set').textContent,'6 min');
  }
  assert.match(x.$('.name').textContent,/Kitchen timer/);
  assert.equal(x.$('.down').getAttribute('aria-label'),'Shorter');
});
test('holding an arrow repeats the step',async t=>{
  const x=mount(t,{'timer.demo':{state:'idle',attributes:{}}});
  const start=x.$('.set').textContent;
  x.$('.up').dispatchEvent(new window.Event('pointerdown'));
  await new Promise(r=>setTimeout(r,1150));
  x.$('.up').dispatchEvent(new window.Event('pointerup'));
  x.$('.up').click(); // the click that ends a hold does not step again
  const after=x.$('.set').textContent;
  assert.notEqual(after,start);
  assert.equal(after,'8 min');
});
test('active: large remaining time, end time, progress, +1 min restarts with a minute more',t=>{
  const finishes=new Date(Date.now()+252000).toISOString();
  const x=mount(t,{'timer.demo':{state:'active',attributes:{duration:'0:05:00',finishes_at:finishes}}});
  assert.equal(x.$('.idle').hidden,true);assert.equal(x.$('.run').hidden,false);
  assert.match(x.$('.time').textContent,/^4:1[12]$/);
  assert.equal(x.$('.of').textContent,'of 5 min');assert.match(x.$('.ends').textContent,/^ends \d+:\d\d$/);
  assert.match(x.$('.bar>div').style.width,/^8[34]\.\d%$/);
  assert.equal(x.$('.pause').hidden,false);assert.equal(x.$('.resume').hidden,true);assert.equal(x.$('.plus').hidden,false);
  x.$('.plus').click();
  const [domain,service,data]=x.calls[0];assert.equal(service,'start');assert.match(data.duration,/^0:05:1[12]$/);
  x.$('.pause').click();x.$('.cancel').click();
  assert.deepEqual(x.calls.slice(1).map(c=>c[1]),['pause','cancel']);
});
test('paused: fixed remaining, Resume instead of Pause, no +1 min',t=>{
  const x=mount(t,{'timer.demo':{state:'paused',attributes:{duration:'0:10:00',remaining:'0:06:11'}}});
  assert.equal(x.$('.time').textContent,'6:11');assert.equal(x.$('ha-card').className,'paused');
  assert.equal(x.$('.note').textContent,'Paused'); // the narrow tile's word for the state, under the time
  assert.equal(x.$('.status').textContent,'Paused');
  assert.equal(x.$('.pause').hidden,true);assert.equal(x.$('.resume').hidden,false);assert.equal(x.$('.plus').hidden,true);
  assert.equal(x.$('.ends').textContent,'');
  x.$('.resume').click();assert.deepEqual(x.calls,[['timer','start',{entity_id:'timer.demo'}]]);
});
test('finished and not acknowledged: the tile pulses and offers Turn off and +1 min',t=>{
  const x=mount(t,{'timer.demo':{state:'idle',attributes:{}}});
  const fact={subjectId:'s',state:'idle',durationSeconds:300,remainingSeconds:0,deadline:'2026-11-02T12:04:00Z',runId:'run',stateRevision:'r',outcome:'completed',alarmDeviceId:null,acknowledged:false};
  const dismissed=[];x.card._browser.samples.set('timer.demo',{timer:fact,state:'idle',remaining:0,at:0});
  x.card._browser.online=true;x.card._browser.dismiss=(s,r)=>dismissed.push([s,r]);x.card._render();
  assert.match(x.$('ha-card').className,/^alarm/);assert.equal(x.$('.ring').hidden,false);assert.equal(x.$('.idle').hidden,true);
  assert.equal(x.$('.times-up').textContent,"Time's up");assert.match(x.$('.sub').textContent,/^5 min · finished \d+:\d\d$/);
  x.$('.off').click();assert.deepEqual(dismissed,[['s','run']]);assert.equal(x.calls.length,0);
  x.$('.snooze').click();assert.deepEqual(x.calls,[['timer','start',{entity_id:'timer.demo',duration:'0:01:00'}]]);
});
test('Turn off on the tile ends its alarm view at once (0.42.1)',t=>{
  const x=mount(t,{'timer.demo':{state:'idle',attributes:{}}});
  const fact={subjectId:'s',state:'idle',durationSeconds:300,remainingSeconds:0,deadline:'2026-11-02T12:04:00Z',runId:'run',stateRevision:'r',outcome:'completed',alarmDeviceId:null,acknowledged:false};
  x.card._browser.samples.set('timer.demo',{timer:fact,state:'idle',remaining:0,at:0});
  x.card._browser.attached=true;x.card._browser.online=true;x.card._render();
  assert.match(x.$('ha-card').className,/^alarm/);
  x.$('.off').click();x.card._render();
  assert.doesNotMatch(x.$('ha-card').className,/alarm/);assert.equal(x.$('.ring').hidden,true);assert.equal(x.$('.idle').hidden,false);
});
test('unavailable timer disables the controls; an hour shows in hours',t=>{
  const x=mount(t,{});
  assert.equal(x.$('.status').textContent,'Unavailable');assert.equal(x.$('.start').disabled,true);
  x.card._setMinutes(75);assert.equal(x.$('.set').textContent,'1 h 15 min');assert.ok(x.$('.set').classList.contains('long'));
});
test('the tile never sounds and renders in German and Polish',t=>{
  const x=mount(t,{'timer.demo':{state:'idle',attributes:{}}});
  assert.equal(x.card._browser.quiet,true);
  x.card.hass={language:'pl',states:{'timer.demo':{state:'idle',attributes:{}}},connection:{connected:true}};
  assert.equal(x.$('.status').textContent,'Gotowy');assert.equal(x.$('.start span').textContent,'Start');
  x.card.hass={language:'de',states:{'timer.demo':{state:'idle',attributes:{}}},connection:{connected:true}};
  assert.equal(x.$('.down').getAttribute('aria-label'),'Kürzer');
});
test('a bad entity is refused',()=>{
  const card=document.createElement('timer-tile-card');
  assert.throws(()=>card.setConfig({entity:'light.x'}));
});
test('a hidden control stays hidden whatever its own display, and the tile adapts to its width',t=>{
  const x=mount(t,{'timer.demo':{state:'active',attributes:{duration:'0:05:00',finishes_at:new Date(Date.now()+60000).toISOString()}}});
  const css=x.$('style').textContent;
  assert.match(css,/\[hidden\]\{display:none!important\}/);
  assert.match(css,/container-type:inline-size/);
  assert.match(css,/@container \(max-width:469px\)/);
  assert.match(css,/button\.square\.primary\{padding:0\}/);
  assert.equal(x.$('.resume').hidden,true);assert.equal(x.$('.note').textContent,'');
});
