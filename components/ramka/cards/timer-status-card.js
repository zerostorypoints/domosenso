import en from '../translations/en.json' with { type: 'json' };
import de from '../translations/de.json' with { type: 'json' };
import pl from '../translations/pl.json' with { type: 'json' };
import {createT} from './lib/i18n.js';
import {TimerBrowser, remainingAt} from './timer-browser.js';
const t=createT({en,de,pl});
export {remainingAt} from './timer-browser.js';

function duration(value) {
  if(typeof value !== 'string' || !/^\d+:\d{2}:\d{2}$/.test(value)) return null;
  const [h,m,s]=value.split(':').map(Number);
  return m<60 && s<60 ? h*3600+m*60+s : null;
}
function time(value) {
  const seconds=Math.max(0,Math.ceil(value)),h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=String(seconds%60).padStart(2,'0');
  return h?`${h}:${String(m).padStart(2,'0')}:${s}`:`${m}:${s}`;
}
function minutes(hass,secs){
  const total=Math.round(secs/60),h=Math.floor(total/60),m=total%60;
  if(!h)return t(hass,'card.timers.minutes',{m});
  return m?t(hass,'card.timers.hours_minutes',{h,m}):t(hass,'card.timers.hours',{h});
}
function hhmm(ms){const d=new Date(ms);return `${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`;}
const ICON='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 13V9M9 2h6M12 2v3"/></svg>';
const BELL='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
// The layer sits in the page body above everything the Ramka draws there, the HiFiSync music view
// (z-index 9800 and 9801) included: inside Home Assistant's dashboard no z-index can beat a layer
// of the body, and the pill and the alarm were hidden whenever music played (0.39.1).
const LAYER_Z='9900';
const STYLE=`
.dock{position:fixed;bottom:12px;left:12px;display:flex;flex-wrap:wrap;align-items:center;gap:8px;max-width:calc(100vw - 120px)}
button{pointer-events:auto;font:inherit;cursor:pointer;touch-action:manipulation}
button:focus-visible{outline:3px solid var(--primary-color,#03a9f4);outline-offset:2px}
button:disabled{opacity:.6}
.timer{flex:none;height:52px;border:0;border-radius:26px;padding:0 18px 0 14px;background:var(--primary-color,#039be5);color:#fff;display:inline-flex;align-items:center;gap:10px;
 font-size:22px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:0 0 0 4px rgba(3,155,229,.25)}
.timer.paused{background:#5c4300;box-shadow:0 0 0 4px rgba(255,183,77,.25)}
.timer svg{width:24px;height:24px;flex:none}
.timer .more{font-size:16px;font-weight:500;opacity:.85}
.timer .note{font-size:15px;font-weight:500}
.sound{box-sizing:border-box;min-width:0;min-height:44px;border:1px solid var(--divider-color,#666);border-radius:22px;background:var(--card-background-color,#222);color:var(--primary-text-color,#fff);padding:6px 12px;white-space:normal;max-width:min(420px,100%)}
[hidden]{display:none!important}
.veil{position:fixed;inset:0;pointer-events:auto;display:flex;align-items:center;justify-content:center;background:rgba(120,40,0,.72);transition:background .2s}
.veil.dim{background:rgba(0,0,0,.72)}
.alarm{box-sizing:border-box;width:min(600px,92vw);padding:32px 36px;border-radius:24px;border:3px solid #ff9100;background:#b33c00;color:#fff;
 display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center}
.veil.dim .alarm{background:#5c2000}
.alarm svg{width:60px;height:60px}
.label,.when{font-size:19px;color:#ffe0c2}
.title{font-size:48px;line-height:1.05;font-weight:700}
.actions{display:flex;gap:14px;width:100%;margin-top:8px}
.snooze{flex:1 1 0;height:72px;border-radius:14px;border:2px solid #ffd0a8;background:transparent;color:#fff;font-size:22px;font-weight:500}
.dismiss{flex:2 1 0;height:72px;border-radius:14px;border:0;background:#fff;color:#8a2d00;font-size:26px;font-weight:700}`;

// SPEC-073: one pill on the pages that do not show the timer tile, and a full-screen alarm on every
// page. Browser sound is foreground-only; server claims and the native-host handshake decide who
// may produce it. An older Frame draws its own badge, so the pill stays hidden; a Frame that offers
// badgeHandoff is told the Ramka draws it and stops drawing its own.
class TimerStatusCard extends HTMLElement {
  constructor(){
    super();this._tick=null;
    this._layer=document.createElement('div');this._layer.setAttribute('data-ramka-timer','');
    // The layer keeps its own taps and swipes: a tap on Turn off, +1 min, the sound badge or the alarm's
    // veil is not a tap on the page (corner-taps-card would bring up the controls).
    this._layer.setAttribute('data-own-tap','');this._layer.setAttribute('data-own-swipe','');
    Object.assign(this._layer.style,{position:'fixed',inset:'0',zIndex:LAYER_Z,pointerEvents:'none'});
    this._root=this._layer.attachShadow({mode:'open'});
    this._browser=new TimerBrowser({onChange:()=>this._render()});
  }
  setConfig(config){
    if(!Array.isArray(config.timers) || config.timers.some(x=>!x || typeof x.label!=='string')) throw Error('Invalid timer mapping');
    this._browser.configure(config.timers.map(x=>x.entity));
    this._config={...config,timers:config.timers.map(x=>({...x}))};this._render();
  }
  // Its shadow root: the pill, the sound button and the alarm, drawn in the layer.
  get layer(){return this._root;}
  connectedCallback(){
    document.body.append(this._layer);
    this._browser.connect();
    if(!this._tick)this._tick=setInterval(()=>this._render(),500);
    this._render();
  }
  disconnectedCallback(){
    clearInterval(this._tick);this._tick=null;this._browser.disconnect();this._layer.remove();
  }
  set hass(hass){this._hass=hass;this._browser.updateHass(hass);this._render();}
  _items(){
    const items=[];
    for(const item of this._config?.timers||[]){
      const sample=this._browser.samples.get(item.entity),core=this._hass?.states?.[item.entity];
      const state=sample?.state ?? core?.state ?? 'unknown';
      const fact=sample?.timer;
      // Turned off on this screen counts at once (0.42.1); Home Assistant's receipt follows.
      const ringing=!!fact && this._browser.ringing(fact);
      if(state==='idle' && !ringing)continue;
      // Core paused remaining is a duration; an active core deadline needs server time.
      const seconds=sample ? (['active','paused'].includes(state)?remainingAt(sample,performance.now()):null) :
        (state==='paused'?duration(core?.attributes?.remaining):null);
      items.push({entity:item.entity,name:sample?.label ?? item.label,state,seconds,fact,ringing});
    }
    return items;
  }
  _onControls(){
    const mode=this._config?.mode_entity;
    return !!mode && this._hass?.states?.[mode]?.state===(this._config.mode_state ?? 'controls');
  }
  _open(entity){
    const show=this._config?.show;
    if(show && typeof this._hass?.callService==='function'){this._hass.callService('script','turn_on',{entity_id:show});return;}
    this.dispatchEvent(new window.CustomEvent('hass-more-info',{detail:{entityId:entity},bubbles:true,composed:true}));
  }
  _build(){
    this._root.innerHTML=`<style>${STYLE}</style><div class="dock"></div>
      <div class="veil" hidden><div class="alarm" role="alertdialog" aria-modal="true">${BELL}<div class="label"></div><div class="title"></div><div class="when"></div>
      <div class="actions"><button type="button" class="snooze"></button><button type="button" class="dismiss"></button></div></div></div>`;
    const $=s=>this._root.querySelector(s);
    $('.dismiss').addEventListener('click',()=>{const d=$('.dismiss').dataset;this._browser.dismiss(d.subject,d.run);});
    $('.snooze').addEventListener('click',()=>{const d=$('.dismiss').dataset;this._browser.dismiss(d.subject,d.run);
      this._hass?.callService?.('timer','start',{entity_id:d.entity,duration:'0:01:00'});});
  }
  _render(){
    if(!this._root.querySelector('.dock'))this._build();
    const $=s=>this._root.querySelector(s),h=this._hass,items=this._items(),dock=$('.dock');
    // Beside the HiFiSync tabs (bottom centre) the pill and the sound button end before them
    // instead of covering them (0.39.2): 12 px margin, 12 px gap. They stay on one line, the
    // button's text wraps: a second line would lift the pill over the music view's caption.
    const tabs=document.querySelector('nav[data-ramka-hifisync]'),edge=tabs?.isConnected?tabs.getBoundingClientRect().left:0;
    dock.style.maxWidth=edge>0?`${Math.max(160,Math.round(edge)-24)}px`:'';
    dock.style.flexWrap=edge>0?'nowrap':'';
    const ringing=items.find(i=>i.ringing),counting=items.filter(i=>!i.ringing);
    // The full-screen alarm, on every page.
    const veil=$('.veil');veil.hidden=!ringing;
    if(ringing){
      veil.classList.toggle('dim',Math.floor(Date.now()/500)%2===1);
      const f=ringing.fact;
      $('.label').textContent=[ringing.name,f.durationSeconds?minutes(h,f.durationSeconds):''].filter(Boolean).join(' · ');
      $('.title').textContent=t(h,f.outcome==='inferred_completed'?'card.timers.inferred_completed':'card.timers.times_up');
      $('.when').textContent=f.deadline?t(h,'card.timers.ended',{time:hhmm(Date.parse(f.deadline))}):'';
      const dismiss=$('.dismiss');
      Object.assign(dismiss.dataset,{subject:f.subjectId,run:f.runId,entity:ringing.entity});
      dismiss.textContent=t(h,'card.timers.turn_off');
      dismiss.setAttribute('aria-label',t(h,'card.timers.dismiss')+' · '+ringing.name);
      $('.snooze').textContent=t(h,'card.timers.plus_minute');
      dismiss.disabled=$('.snooze').disabled=!this._browser.online && !this._browser.managed;
    }
    // The pill: the timer that ends first, plus how many more run.
    const shown=counting.length ? counting : items;
    let pill=dock.querySelector('.timer');
    if(!shown.length){pill?.remove();}
    else{
      if(!pill){
        pill=document.createElement('button');pill.type='button';pill.className='timer';
        pill.addEventListener('click',()=>this._open(pill.dataset.entity));dock.prepend(pill);
      }
      const first=[...shown].sort((a,b)=>(a.state==='paused')-(b.state==='paused')||(a.seconds??Infinity)-(b.seconds??Infinity))[0];
      pill.dataset.entity=first.entity;
      let label=first.seconds===null?t(h,'card.timers.unavailable'):time(first.seconds);
      if(first.ringing)label=t(h,'card.timers.times_up');
      const notes=[];
      if(first.state==='paused')notes.push(t(h,'card.timers.paused'));
      if(!this._browser.online)notes.push(t(h,'card.timers.offline'));
      pill.innerHTML=ICON;
      const value=document.createElement('span');value.className='value';value.textContent=label;pill.append(value);
      if(notes.length){const note=document.createElement('span');note.className='note';note.textContent=notes.join(' · ');pill.append(note);}
      if(shown.length>1){const more=document.createElement('span');more.className='more';more.textContent='+'+(shown.length-1);pill.append(more);}
      pill.classList.toggle('paused',first.state==='paused');
      pill.setAttribute('aria-label',t(h,'card.timers.open_controls',{name:first.name,time:label}));
      pill.hidden=!!ringing || this._onControls() || this._browser.nativeBadge();
      if(!this._browser.nativeBadge())this._browser.claimBadge();
    }
    let sound=dock.querySelector('.sound');
    const canOptIn=!this._browser.managed && this._browser.available && [...this._browser.samples.values()].some(s=>s.timer.alarmDeviceId===null);
    if(canOptIn){
      if(!sound){
        sound=document.createElement('button');sound.type='button';sound.className='sound';
        sound.addEventListener('click',()=>{if(this._browser.enabled)this._browser.disableSound();else void this._browser.enableSound();});dock.append(sound);
      }
      sound.textContent=t(h,this._browser.enabled?'card.timers.sound_enabled':'card.timers.sound_enable');
      sound.setAttribute('aria-pressed',String(this._browser.enabled));
      sound.disabled=!this._browser.online;
    }else sound?.remove();
  }
  getCardSize(){return 0;}
  getGridOptions(){return {columns:0,rows:0};}
}
if(!customElements.get('timer-status-card'))customElements.define('timer-status-card',TimerStatusCard);
