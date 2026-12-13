import en from '../translations/en.json' with { type: 'json' };
import de from '../translations/de.json' with { type: 'json' };
import pl from '../translations/pl.json' with { type: 'json' };
import {createT} from './lib/i18n.js';
import {TimerBrowser, remainingAt} from './timer-browser.js';
const t=createT({en,de,pl});

// SPEC-073: one timer as a tile of the controls' Home group. It is set with arrows, never with
// typed digits. Core services drive it; the Frame bridge observes them (SPEC-031). The tile reads the
// shared facts for "finished, not acknowledged" but never sounds: timer-status-card owns the alarm.
export const MIN_MINUTES=1, MAX_MINUTES=180, DEFAULT_MINUTES=5;
export function stepUp(m){return Math.min(MAX_MINUTES,m+(m<10?1:m<60?5:15));}
export function stepDown(m){return Math.max(MIN_MINUTES,m-(m<=10?1:m<=60?5:15));}
export function hms(seconds){
  const s=Math.max(0,Math.round(seconds));
  return `${Math.floor(s/3600)}:${String(Math.floor(s%3600/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
}
export function parseDuration(value){
  if(typeof value!=='string'||!/^\d+:\d{2}:\d{2}$/.test(value))return null;
  const [h,m,s]=value.split(':').map(Number);
  return m<60&&s<60?h*3600+m*60+s:null;
}
export function clock(seconds){
  const s=Math.max(0,Math.ceil(seconds)),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=String(s%60).padStart(2,'0');
  return h?`${h}:${String(m).padStart(2,'0')}:${r}`:`${m}:${r}`;
}
const HOLD_DELAY=500, HOLD_REPEAT=300;
const storageKey=entity=>'domosenso.ramka.timer_minutes.'+entity;

const ICON='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 13V9M9 2h6M12 2v3"/></svg>';
const DOWN='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
const UP='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>';
const PLAY='<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>';
const PAUSE='<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const CLOSE='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

const STYLE=`:host{display:block;height:100%;container-type:inline-size}
[hidden]{display:none!important}
ha-card{box-sizing:border-box;height:100%;min-height:150px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;overflow:hidden;
 background:var(--ha-card-background,var(--card-background-color));border:2px solid transparent;transition:background .2s}
ha-card.alarm{background:#b33c00;border-color:#ff9100;color:#fff}
ha-card.alarm.dim{background:#5c2000}
.head{display:flex;align-items:center;gap:10px;min-width:0}
.icon{width:28px;height:28px;flex:none;color:var(--state-icon-color,#4fc3f7)}
.paused .icon,.paused .time,.paused .status{color:var(--warning-color,#ffb74d)}
.alarm .icon{color:#fff}
.name{font-size:20px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.status{margin-left:auto;font-size:15px;color:var(--secondary-text-color);white-space:nowrap}
.alarm .status,.alarm .sub{color:#ffe0c2}
.row{display:flex;align-items:center;gap:12px;flex:1;min-height:0}
.row[hidden],.bar[hidden],.hint[hidden]{display:none}
.big{font-size:44px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap}
.big.long{font-size:32px}
.set{min-width:4.2em;text-align:center}
.time{font-size:52px}.time.long{font-size:38px}
.meta{display:flex;flex-direction:column;gap:2px;font-size:14px;color:var(--secondary-text-color);white-space:nowrap}
.sub{font-size:15px}
.end{margin-left:auto;display:flex;gap:10px}
button{height:52px;min-width:52px;border:0;border-radius:12px;background:var(--secondary-background-color,#333);color:var(--primary-text-color,#e1e1e1);
 font:inherit;font-size:17px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:0 14px;cursor:pointer;touch-action:manipulation}
button svg{width:24px;height:24px}
button.square{padding:0;width:56px;height:56px}
button.primary{background:var(--primary-color,#039be5);color:#fff;font-weight:700;font-size:19px;padding:0 24px}
button.square.primary{padding:0}
button.off{background:#fff;color:#8a2d00;font-weight:700;font-size:20px;height:58px;padding:0 26px}
button.ghost{background:transparent;border:2px solid #ffd0a8;color:#fff;height:58px}
button:focus-visible{outline:3px solid var(--primary-color,#03a9f4);outline-offset:2px}
button:disabled{opacity:.5}
.times-up{font-size:30px;font-weight:700}
.bar{height:6px;border-radius:3px;background:var(--divider-color,#3a3a3a);overflow:hidden;flex:none}
.bar>div{height:100%;border-radius:3px;background:var(--primary-color,#039be5);width:0}
.paused .bar>div{background:var(--warning-color,#ffb74d)}
.hint{font-size:13px;color:var(--secondary-text-color);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.note{display:none}
/* The Home group gives the tile half a section (about 170 px on the tablet): two columns of
   controls, the arrows or Pause and Cancel stacked on the left, the value over the main action. */
@container (max-width:469px){
 ha-card{padding:10px;gap:6px}
 .head{gap:8px}.icon{width:22px;height:22px}.name{font-size:17px}.status{display:none}
 .row{display:grid;grid-template-columns:52px minmax(0,1fr);grid-template-rows:52px 52px;gap:6px 8px;align-items:center;align-content:center}
 .end{display:contents}
 button.square{width:52px;height:52px}
 .up,.pause,.resume{grid-area:1/1}.down,.cancel{grid-area:2/1}
 .set,.time{grid-area:1/2;min-width:0;text-align:center}
 .start,.plus,.note{grid-area:2/2}
 .set{font-size:30px}.set.long{font-size:20px;line-height:1.1;white-space:normal}
 .time{font-size:32px}.time.long{font-size:22px}
 .start,.plus{width:100%;min-width:0;padding:0 6px}.plus{font-size:16px}
 .run .meta{display:none}
 .paused .note{display:block;text-align:center;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .ring{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:auto 52px}
 .ring .meta{grid-column:1/-1;white-space:normal}
 .times-up{font-size:22px}.sub{font-size:13px}
 .ring button{height:52px;width:100%;min-width:0;padding:0;font-size:16px;white-space:nowrap}
}`;

class TimerTileCard extends HTMLElement{
  constructor(){
    super();this.attachShadow({mode:'open'});this._tick=null;this._hold=null;
    this._browser=new TimerBrowser({quiet:true,onChange:()=>this._render()});
  }
  setConfig(config){
    if(!config||typeof config.entity!=='string'||!/^timer\.[a-z0-9_]+$/.test(config.entity))throw Error('timer-tile-card needs a timer entity');
    this._config={...config};
    this._browser.configure([config.entity]);
    this._minutes=this._stored();
    this._render();
  }
  connectedCallback(){
    this._browser.connect();
    if(!this._tick)this._tick=setInterval(()=>this._render(),500);
    this._render();
  }
  disconnectedCallback(){
    clearInterval(this._tick);this._tick=null;this._endHold();this._browser.disconnect();
  }
  set hass(hass){this._hass=hass;this._browser.updateHass(hass);this._render();}
  _stored(){
    try{const v=Number(globalThis.localStorage?.getItem(storageKey(this._config.entity)));
      if(Number.isInteger(v)&&v>=MIN_MINUTES&&v<=MAX_MINUTES)return v;}catch{/* storage may be off */}
    return DEFAULT_MINUTES;
  }
  _store(m){try{globalThis.localStorage?.setItem(storageKey(this._config.entity),String(m));}catch{/* storage may be off */}}
  _call(service,data={}){
    return this._hass?.callService?.('timer',service,{entity_id:this._config.entity,...data});
  }
  _minutesLabel(m){
    const h=Math.floor(m/60),r=m%60;
    if(!h)return t(this._hass,'card.timers.minutes',{m});
    return r?t(this._hass,'card.timers.hours_minutes',{h,m:r}):t(this._hass,'card.timers.hours',{h});
  }
  _clockAt(ms){
    const d=new Date(ms);return `${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`;
  }
  // The visible state: a finished, unacknowledged run outranks the core state.
  _view(){
    const core=this._hass?.states?.[this._config.entity];
    const sample=this._browser.samples.get(this._config.entity),fact=sample?.timer;
    if(fact&&fact.state==='idle'&&!fact.acknowledged&&fact.runId&&['completed','inferred_completed'].includes(fact.outcome))
      return {mode:'alarm',fact,core};
    const state=core?.state;
    if(state==='active'||state==='paused'){
      let remaining=null;
      if(sample&&sample.state===state)remaining=remainingAt(sample,performance.now());
      else if(state==='active'&&core.attributes?.finishes_at){
        const end=Date.parse(core.attributes.finishes_at);if(Number.isFinite(end))remaining=Math.max(0,(end-Date.now())/1000);
      }else if(state==='paused')remaining=parseDuration(core.attributes?.remaining);
      return {mode:state,remaining,total:parseDuration(core.attributes?.duration),core};
    }
    return {mode:state==='idle'?'idle':'unavailable',core};
  }
  _build(){
    this.shadowRoot.innerHTML=`<style>${STYLE}</style><ha-card>
      <div class="head"><span class="icon">${ICON}</span><span class="name"></span><span class="status"></span></div>
      <div class="row idle">
        <button type="button" class="square down">${DOWN}</button>
        <span class="big set"></span>
        <button type="button" class="square up">${UP}</button>
        <span class="end"><button type="button" class="primary start">${PLAY}<span></span></button></span>
      </div>
      <div class="row run">
        <span class="big time"></span>
        <span class="meta"><span class="of"></span><span class="ends"></span></span>
        <span class="end">
          <button type="button" class="plus"></button>
          <button type="button" class="square pause">${PAUSE}</button>
          <button type="button" class="square resume primary">${PLAY}</button>
          <button type="button" class="square cancel">${CLOSE}</button>
        </span>
        <span class="note"></span>
      </div>
      <div class="row ring">
        <span class="meta"><span class="times-up"></span><span class="sub"></span></span>
        <span class="end"><button type="button" class="ghost snooze"></button><button type="button" class="off"></button></span>
      </div>
      <div class="bar"><div></div></div>
    </ha-card>`;
    const $=s=>this.shadowRoot.querySelector(s);
    this._holdable($('.down'),()=>this._setMinutes(stepDown(this._minutes)));
    this._holdable($('.up'),()=>this._setMinutes(stepUp(this._minutes)));
    $('.start').addEventListener('click',()=>{this._store(this._minutes);this._call('start',{duration:hms(this._minutes*60)});});
    $('.pause').addEventListener('click',()=>this._call('pause'));
    $('.resume').addEventListener('click',()=>this._call('start'));
    $('.cancel').addEventListener('click',()=>this._call('cancel'));
    // timer.change cannot go past the run's starting duration (HA 2026.9.2), so +1 min restarts
    // the run with the remaining time plus a minute.
    $('.plus').addEventListener('click',()=>{const v=this._view();if(v.mode==='active'&&v.remaining!==null)this._call('start',{duration:hms(Math.ceil(v.remaining)+60)});});
    $('.off').addEventListener('click',()=>{const v=this._view();if(v.mode==='alarm')this._browser.dismiss(v.fact.subjectId,v.fact.runId);});
    $('.snooze').addEventListener('click',()=>{const v=this._view();if(v.mode!=='alarm')return;
      this._browser.dismiss(v.fact.subjectId,v.fact.runId);this._call('start',{duration:hms(60)});});
  }
  // A press steps once; holding repeats after HOLD_DELAY every HOLD_REPEAT. Keyboard uses click.
  _holdable(button,step){
    let held=false;
    button.addEventListener('pointerdown',e=>{
      if(e.button!==undefined&&e.button!==0)return;
      held=false;this._endHold();
      this._hold=setTimeout(()=>{held=true;step();this._hold=setInterval(step,HOLD_REPEAT);},HOLD_DELAY);
    });
    for(const type of ['pointerup','pointerleave','pointercancel'])button.addEventListener(type,()=>this._endHold());
    button.addEventListener('click',()=>{if(held){held=false;return;}step();});
  }
  _endHold(){clearTimeout(this._hold);clearInterval(this._hold);this._hold=null;}
  _setMinutes(m){this._minutes=m;this._render();}
  _render(){
    if(!this._config)return;
    if(!this.shadowRoot.querySelector('ha-card'))this._build();
    const $=s=>this.shadowRoot.querySelector(s),h=this._hass,v=this._view(),card=$('ha-card');
    const name=this._config.name??this._config.label??v.core?.attributes?.friendly_name??this._config.entity;
    $('.name').textContent=name;
    card.className=v.mode==='alarm'?'alarm'+(Math.floor(Date.now()/500)%2?' dim':''):v.mode==='paused'?'paused':'';
    const status={idle:'card.timers.ready',active:'card.timers.running',paused:'card.timers.paused',alarm:'card.timers.ringing',unavailable:'card.timers.unavailable'}[v.mode];
    $('.status').textContent=t(h,status);
    $('.idle').hidden=v.mode!=='idle'&&v.mode!=='unavailable';
    $('.run').hidden=v.mode!=='active'&&v.mode!=='paused';
    $('.ring').hidden=v.mode!=='alarm';
    $('.bar').hidden=$('.run').hidden;
    // idle
    const set=$('.set');set.textContent=this._minutesLabel(this._minutes);set.classList.toggle('long',this._minutes>=60);
    $('.down').setAttribute('aria-label',t(h,'card.timers.shorter'));$('.down').disabled=v.mode==='unavailable'||this._minutes<=MIN_MINUTES;
    $('.up').setAttribute('aria-label',t(h,'card.timers.longer'));$('.up').disabled=v.mode==='unavailable'||this._minutes>=MAX_MINUTES;
    $('.start span').textContent=t(h,'card.timers.start');$('.start').disabled=v.mode==='unavailable';
    // active and paused
    if(v.mode==='active'||v.mode==='paused'){
      const time=$('.time');time.textContent=v.remaining===null?'—':clock(v.remaining);time.classList.toggle('long',(v.remaining??0)>=3600);
      $('.of').textContent=v.total?t(h,'card.timers.of',{total:this._minutesLabel(Math.round(v.total/60))}):'';
      $('.ends').textContent=v.mode==='active'&&v.remaining!==null?t(h,'card.timers.ends',{time:this._clockAt(Date.now()+v.remaining*1000)}):'';
      $('.bar>div').style.width=v.total&&v.remaining!==null?Math.max(0,Math.min(100,v.remaining/v.total*100)).toFixed(1)+'%':'0%';
    }
    const plus=$('.plus');plus.textContent=t(h,'card.timers.plus_minute');plus.hidden=v.mode!=='active';
    $('.pause').hidden=v.mode!=='active';$('.pause').setAttribute('aria-label',t(h,'card.timers.pause'));
    $('.resume').hidden=v.mode!=='paused';$('.resume').setAttribute('aria-label',t(h,'card.timers.resume'));
    $('.cancel').setAttribute('aria-label',t(h,'card.timers.cancel'));
    $('.note').textContent=v.mode==='paused'?t(h,'card.timers.paused'):'';
    // finished
    if(v.mode==='alarm'){
      $('.times-up').textContent=t(h,v.fact.outcome==='inferred_completed'?'card.timers.inferred_completed':'card.timers.times_up');
      const total=v.fact.durationSeconds?this._minutesLabel(Math.round(v.fact.durationSeconds/60)):'';
      const ended=v.fact.deadline?t(h,'card.timers.ended',{time:this._clockAt(Date.parse(v.fact.deadline))}):'';
      $('.sub').textContent=[total,ended].filter(Boolean).join(' · ');
    }
    $('.snooze').textContent=t(h,'card.timers.plus_minute');
    $('.off').textContent=t(h,'card.timers.turn_off');
    const busy=!this._browser.online&&!this._browser.managed;$('.off').disabled=busy;$('.snooze').disabled=busy;
  }
  getCardSize(){return 3;}
  getGridOptions(){return {columns:6,rows:3,min_rows:3};}
}
if(!customElements.get('timer-tile-card'))customElements.define('timer-tile-card',TimerTileCard);
