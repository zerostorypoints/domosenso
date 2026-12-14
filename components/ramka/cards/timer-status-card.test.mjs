import {test} from 'node:test';
import assert from 'node:assert/strict';
import './testing/dom-env.mjs';
import {remainingAt} from './timer-status-card.js';

test('active countdown is anchored once then uses monotonic elapsed time',()=>{
 const sample={state:'active',remaining:65,at:1000};
 assert.equal(remainingAt(sample,6000),60);
 assert.equal(remainingAt(sample,100000),0);
 assert.equal(remainingAt(sample,0),65);
});
test('paused countdown stays fixed and invalid readings are unknown',()=>{
 assert.equal(remainingAt({state:'paused',remaining:65,at:1000},70000),65);
 assert.equal(remainingAt({state:'active',remaining:NaN,at:1000},3000),null);
});
test('labels are text, click uses existing HA more-info, disconnect removes interval',()=>{
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.demo',label:'<img src=x>'}]});
 document.body.append(card);
 card.hass={language:'en',states:{'timer.demo':{state:'paused',attributes:{remaining:'0:01:05'}}}};
 assert.equal(card.layer.querySelector('img'),null);
 assert.match(card.layer.querySelector('.timer').getAttribute('aria-label'),/<img src=x>/);
 assert.match(card.layer.textContent,/1:05/);
 let detail;card.addEventListener('hass-more-info',e=>detail=e.detail);
 card.layer.querySelector('button').click();
 assert.deepEqual(detail,{entityId:'timer.demo'});
 card.remove();assert.equal(card._tick,null);
});
test('idle is hidden, unavailable stays explicit, native host never enables browser sound',()=>{
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});document.body.append(card);
 card.hass={language:'en',states:{'timer.demo':{state:'idle',attributes:{}}}};
 assert.equal(card.layer.querySelector('.timer'),null);
 card.hass={language:'en',states:{}};
 assert.match(card.layer.textContent,/Unavailable/);
 window.ReactNativeWebView={postMessage(){}};
 card.hass={language:'en',states:{'timer.demo':{state:'active',attributes:{finishes_at:new Date(Date.now()+30000).toISOString()}}}};
 assert.equal(card.layer.querySelector('.sound'),null);
 delete window.ReactNativeWebView;card.remove();
});

test('countdown ticks preserve keyboard focus and unavailable retained attributes do not look current',(t)=>{
 const card=document.createElement('timer-status-card');card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});document.body.append(card);t.after(()=>card.remove());
 card.hass={language:'en',states:{'timer.demo':{state:'paused',attributes:{remaining:'0:01:05'}}}};
 const button=card.layer.querySelector('.timer');button.focus();card._render();
 assert.equal(card.layer.querySelector('.timer'),button);
 assert.equal(card.layer.activeElement,button);
 card.hass={language:'en',states:{'timer.demo':{state:'unavailable',attributes:{remaining:'0:01:05'}}}};
 assert.match(card.layer.textContent,/Unavailable/);assert.doesNotMatch(button.textContent,/1:05/);card.remove();
});
test('disconnection is shown alongside last confirmed active countdown',(t)=>{
 const card=document.createElement('timer-status-card');card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});document.body.append(card);t.after(()=>card.remove());
 card.hass={language:'en',connection:{connected:false},states:{'timer.demo':{state:'paused',attributes:{remaining:'0:01:05'}}}};
 assert.match(card.layer.textContent,/Offline/);card.remove();
});

test('server remaining wins over a tablet wall clock offset',async(t)=>{
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});
 document.body.append(card);t.after(()=>card.remove());
 t.mock.method(Date,'now',()=>Date.parse('2040-01-01T00:00:00Z'));
 card.hass={language:'en',connection:{connected:true},states:{'timer.demo':{state:'active',attributes:{finishes_at:'2026-11-02T12:01:05Z'}}},
   callWS:async request=>{
     assert.equal(request.type,'domosenso_frame/timer_browser_snapshot');
     assert.deepEqual(request.entities,['timer.demo']);
     return {version:1,asOf:'2026-11-02T12:00:00Z',installationId:'test-installation',timers:[{entity:'timer.demo',label:'Timer',timer:{id:'timer-fact',subjectId:'subject',state:'active',durationSeconds:65,remainingSeconds:65,deadline:'2026-11-02T12:01:05Z',runId:'run',stateRevision:'revision',outcome:'none',alarmDeviceId:null,acknowledged:false,evidenceRefs:[]}}]};
   }};
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(card.layer.querySelector('.timer').textContent,/1:05/);
});

const browserFact=(overrides={})=>({id:'fact',subjectId:'subject',state:'idle',durationSeconds:65,remainingSeconds:0,deadline:'2026-11-02T11:59:55Z',runId:'run',stateRevision:'revision',outcome:'completed',alarmDeviceId:null,acknowledged:false,evidenceRefs:[],...overrides});
const browserSnapshot=timer=>({version:1,asOf:'2026-11-02T12:00:00Z',installationId:'installation',timers:[{entity:'timer.demo',label:'<img src=x>',timer}]});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function browserCard(t,{language='en',timer=browserFact()}={}){
 const card=document.createElement('timer-status-card');card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});
 const output={unlocks:0,plays:0,stops:0,async unlockAudioContext(){this.unlocks++;return true;},play(){this.plays++;return true;},stop(){this.stops++;},close(){}};
 card._browser.sound=output;const calls=[];
 card.hass={language,connection:{connected:true},states:{'timer.demo':{state:timer.state,attributes:{}}},callWS:async r=>{calls.push(r);return r.type.endsWith('_snapshot')?browserSnapshot(timer):{version:1,asOf:'2026-11-02T12:00:00Z',claimed:true,timer};}};
 document.body.append(card);t.after(()=>card.remove());return {card,output,calls};
}
test('real badge click opts into sound, preserves focus, and dismisses through exact browser ack',async t=>{
 const {card,output,calls}=browserCard(t);await settle();assert.equal(output.plays,0);
 assert.equal(card.layer.querySelector('img'),null);
 const sound=card.layer.querySelector('.sound');assert.match(sound.textContent,/foreground only.*no background alarm/);
 sound.focus();sound.click();await settle();assert.equal(output.unlocks,1);assert.equal(output.plays,1);
 card._render();assert.equal(card.layer.activeElement,sound);assert.equal(sound.getAttribute('aria-pressed'),'true');
 card.layer.querySelector('.dismiss').click();await settle();assert.equal(card._browser.playing,null);
 assert.deepEqual(calls.find(r=>r.type.endsWith('_acknowledge')),{type:'domosenso_frame/timer_browser_acknowledge',version:1,subjectId:'subject',runId:'run'});
});
test('native handshake before document hides opt-in and routes dismiss to host',async t=>{
 window.__domosensoFrameTimerHost={version:1,managed:true};t.after(()=>delete window.__domosensoFrameTimerHost);
 const {card,output,calls}=browserCard(t);await settle();assert.equal(card.layer.querySelector('.sound'),null);
 let detail;const listener=e=>{detail=e.detail;};window.addEventListener('domosenso-frame-timer-dismiss',listener);t.after(()=>window.removeEventListener('domosenso-frame-timer-dismiss',listener));
 card.layer.querySelector('.dismiss').click();await settle();assert.deepEqual(detail,{subjectId:'subject',runId:'run'});
 assert.equal(output.plays,0);assert.equal(calls.some(r=>!r.type.endsWith('_snapshot')),false);
});
test('a tap on Turn off closes the alarm at once, before Home Assistant confirms (0.42.1)',async t=>{
 window.__domosensoFrameTimerHost={version:1,managed:true};t.after(()=>delete window.__domosensoFrameTimerHost);
 const {card,calls}=browserCard(t);await settle();const veil=card.layer.querySelector('.veil');
 card._render();assert.equal(veil.hidden,false);
 card.layer.querySelector('.dismiss').click();
 assert.equal(veil.hidden,true,'the dialog goes with the tap, not with the next poll');
 // The snapshot still says "not acknowledged": the frame's acknowledgement has not reached it.
 const before=calls.length;card._browser.refresh();await settle();assert.ok(calls.length>before);
 card._render();assert.equal(veil.hidden,true);assert.equal(card.layer.querySelector('.timer'),null);
});
test('a browser acknowledgement that fails brings the alarm back',async t=>{
 const {card}=browserCard(t);await settle();const veil=card.layer.querySelector('.veil');
 const call=card._hass.callWS;card._hass.callWS=async r=>{if(r.type.endsWith('_acknowledge'))throw Error('refused');return call(r);};
 card._render();card.layer.querySelector('.dismiss').click();assert.equal(veil.hidden,true);
 await settle();card._render();assert.equal(veil.hidden,false);
});
test('a later run of the same timer rings although the earlier one was turned off here',async t=>{
 window.__domosensoFrameTimerHost={version:1,managed:true};t.after(()=>delete window.__domosensoFrameTimerHost);
 let timer=browserFact();const {card}=browserCard(t);const veil=card.layer.querySelector('.veil');
 card._hass.callWS=async()=>browserSnapshot(timer);await settle();card._browser.refresh();await settle();
 card._render();card.layer.querySelector('.dismiss').click();assert.equal(veil.hidden,true);
 timer=browserFact({runId:'next-run',stateRevision:'next'});card._browser.refresh();await settle();
 card._render();assert.equal(veil.hidden,false);
});
test('native handshake during output stops sound and removes opt-in without replacing helper button',async t=>{
 const {card,output}=browserCard(t);await settle();const helper=card.layer.querySelector('.timer');
 card.layer.querySelector('.sound').click();await settle();assert.equal(output.plays,1);
 window.dispatchEvent(new window.CustomEvent('domosenso-frame-timer-host',{detail:{version:1,managed:true}}));
 assert.equal(card._browser.playing,null);assert.equal(card.layer.querySelector('.sound'),null);assert.equal(card.layer.querySelector('.timer'),helper);
});
for(const language of ['en','de','pl'])test(`timer foreground warning and completion are translated in ${language}`,async t=>{
 const {card}=browserCard(t,{language,timer:browserFact({outcome:'inferred_completed'})});await settle();
 assert.doesNotMatch(card.layer.textContent,/card\.timers\./);
 const warning=card.layer.querySelector('.sound').textContent;
 assert.match(warning,language==='en'?/no background alarm/:language==='de'?/kein Hintergrundalarm/:/bez alarmu w tle/);
});
test('bridge absent keeps active count unavailable and core more-info usable',async t=>{
 const card=document.createElement('timer-status-card');card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});document.body.append(card);t.after(()=>card.remove());
 card.hass={states:{'timer.demo':{state:'active',attributes:{finishes_at:'2040-01-01T00:00:00Z'}}},callWS:async()=>{throw Error('unknown_command');}};await settle();
 assert.match(card.layer.querySelector('.timer').textContent,/Unavailable/);assert.equal(card.layer.querySelector('.sound'),null);
 let opened=false;card.addEventListener('hass-more-info',()=>{opened=true;});card.layer.querySelector('.timer').click();assert.equal(opened,true);
});

test('SPEC-073: one pill, hidden on the controls, tap shows the controls through the dashboard script',t=>{
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.a',label:'A'},{entity:'timer.b',label:'B'}],mode_entity:'input_select.demo_mode',show:'script.demo_show_controls'});
 document.body.append(card);t.after(()=>card.remove());
 const calls=[];const states=mode=>({'input_select.demo_mode':{state:mode},'timer.a':{state:'paused',attributes:{remaining:'0:09:00'}},'timer.b':{state:'paused',attributes:{remaining:'0:02:00'}}});
 card.hass={language:'en',states:states('ambient'),callService:(...a)=>calls.push(a)};
 const pills=card.layer.querySelectorAll('.timer');assert.equal(pills.length,1);
 assert.match(pills[0].textContent,/2:00/);assert.match(pills[0].textContent,/\+1/);assert.equal(pills[0].hidden,false);
 pills[0].click();assert.deepEqual(calls,[['script','turn_on',{entity_id:'script.demo_show_controls'}]]);
 card.hass={language:'en',states:states('controls'),callService:()=>{}};assert.equal(card.layer.querySelector('.timer').hidden,true);
});
test('SPEC-073: an older Frame keeps its own badge, a handoff Frame hands the pill to Ramka',t=>{
 const told=[];const listener=e=>told.push(e.detail);window.addEventListener('domosenso-frame-timer-pill',listener);t.after(()=>window.removeEventListener('domosenso-frame-timer-pill',listener));
 for(const [host,hidden] of [[{version:1,managed:true},true],[{version:1,managed:true,badgeHandoff:true},false]]){
  window.__domosensoFrameTimerHost=host;
  const card=document.createElement('timer-status-card');card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});document.body.append(card);
  card.hass={language:'en',states:{'timer.demo':{state:'paused',attributes:{remaining:'0:01:05'}}}};
  assert.equal(card.layer.querySelector('.timer').hidden,hidden);card.remove();
 }
 delete window.__domosensoFrameTimerHost;
 assert.deepEqual(told,[{version:1,drawn:true}]);
});
test('SPEC-073: a finished run covers the page with the alarm, +1 min acknowledges and starts a minute',async t=>{
 const {card,calls}=browserCard(t);await settle();
 const veil=card.layer.querySelector('.veil');assert.equal(veil.hidden,false);
 assert.match(card.layer.querySelector('.title').textContent,/Time's up/);
 assert.equal(card.layer.querySelector('.dismiss').textContent,'Turn off');
 assert.equal(card.layer.querySelector('.timer').hidden,true);
 const services=[];card._hass.callService=(...a)=>services.push(a);
 card.layer.querySelector('.snooze').click();await settle();
 assert.deepEqual(calls.find(r=>r.type.endsWith('_acknowledge')),{type:'domosenso_frame/timer_browser_acknowledge',version:1,subjectId:'subject',runId:'run'});
 assert.deepEqual(services,[['timer','start',{entity_id:'timer.demo',duration:'0:01:00'}]]);
});
test('the pill and the alarm stack above the HiFiSync music view',async()=>{
 const {readFile}=await import('node:fs/promises');
 const music=await readFile(new URL('./lib/hifisync-music.js',import.meta.url),'utf8');
 const top=Math.max(...[...music.matchAll(/zIndex:\s*'(\d+)'/g)].map(m=>Number(m[1])));
 assert.ok(top>=9800,'the music view layers were found');
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});
 document.body.append(card);
 card.hass={language:'en',states:{'timer.demo':{state:'paused',attributes:{remaining:'0:01:05'}}}};
 const layer=[...document.body.children].find(e=>e.shadowRoot?.querySelector('.timer'));
 assert.ok(layer,'the pill is drawn in a layer of the page body, where a z-index can beat the music view');
 assert.ok(Number(layer.style.zIndex)>top,`layer z-index ${layer.style.zIndex} is above ${top}`);
 assert.ok(layer.shadowRoot.querySelector('.veil'),'the full-screen alarm is in the same layer');
 card.remove();
 assert.equal(layer.isConnected,false,'the layer leaves with the card');
});

test('beside the HiFiSync tabs the pill and the sound button end before them',()=>{
 const tabs=document.createElement('nav');tabs.setAttribute('data-ramka-hifisync','');
 tabs.getBoundingClientRect=()=>({left:425,right:675,width:250,top:674,bottom:712,height:38,x:425,y:674});
 document.body.append(tabs);
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.demo',label:'Timer'}]});document.body.append(card);
 card.hass={language:'en',states:{'timer.demo':{state:'paused',attributes:{remaining:'0:01:05'}}}};
 const dock=card.layer.querySelector('.dock');
 assert.equal(dock.style.maxWidth,'401px','12 px margin and 12 px gap before the tabs at 425 px');
 assert.equal(dock.style.flexWrap,'nowrap','one line: the button wraps its text, the pill stays at the bottom');
 tabs.remove();card._render();
 assert.equal(dock.style.maxWidth,'','without the tabs the dock keeps its own width');
 assert.equal(dock.style.flexWrap,'');
 card.remove();
});

test('the timer layer keeps its own taps and swipes, so Turn off does not count as a tap on the page',t=>{
 const card=document.createElement('timer-status-card');
 card.setConfig({timers:[{entity:'timer.demo',label:'Tea'}]});
 document.body.append(card);t.after(()=>card.remove());
 const layer=document.body.querySelector('[data-ramka-timer]');
 assert.ok(layer.hasAttribute('data-own-tap')&&layer.hasAttribute('data-own-swipe'));
});
