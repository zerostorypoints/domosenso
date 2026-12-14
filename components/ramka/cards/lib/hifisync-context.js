import { createT } from './i18n.js';
import { ZONE_EVENT, ZONE_GAP, ZONE_H, zoneOn, reportLeftEnd } from './ramka-zone.js';
import en from '../../translations/en.json' with { type: 'json' };
import de from '../../translations/de.json' with { type: 'json' };
import pl from '../../translations/pl.json' with { type: 'json' };

export function hiFiText(locale, key, vars) {
  return translate({language: locale}, `card.hifisync.${key}`, vars);
}

const translate = createT({en, de, pl});
const knownRoles = new Set(['speaker', 'subwoofer', 'amplifier', 'source', 'dac', 'processor', 'headphone_amp', 'headphones']);
const catalogRoles = {tt: 'turntable', phono: 'phono', dac: 'dac'};
const signedAngle = angle => ((angle + 540) % 360) - 180;
const clamp = (number, min, max) => Math.min(max, Math.max(min, number));

const CSS = `
  :host {
    --ink: #f4ecdb; --muted: #b6c1ca; --line: #455764;
    --schematic-line: #a6bbc5; --schematic-line-soft: #698796;
    --schematic-fill: #263945; --schematic-accent: #efad7a;
    color: var(--ink); background: radial-gradient(ellipse at 76% 50%, #25333e, #151a20 76%);
    font-family: system-ui, sans-serif;
  }
  [hidden] { display: none !important; }
  main { height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; box-sizing: border-box; }
  header, footer {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: clamp(12px, 2.7vh, 28px) clamp(17px, 4vw, 56px); color: var(--muted);
    font-size: 14px; touch-action: none;
  }
  /* The classic Ramka's notice pill (notices-card, SPEC-083) covers the top right corner while it shows: the
     page name keeps clear of its published box; without one the padding is the shared one. */
  header { border-bottom: 1px solid var(--line); padding-right: max(clamp(17px, 4vw, 56px), var(--ramka-notice-pill-w, 0px)); }
  header strong { color: var(--ink); }
  /* Without the classic Ramka's ambient top zone (NG, a classic dashboard without it) the group is no box:
     brand, stale and page lie in the header as before. With the zone (SPEC-083) the page name follows the
     brand in the zone's left half as one group, which never moves (not for the pill, not for the weather
     banner, which starts after it); the right half is the pill's. */
  .group { display: contents; }
  .sep { display: none; }
  .stale { order: 1; }
  .page { order: 2; }
  :host([data-zone]) header { justify-content: flex-start; padding-right: clamp(17px, 4vw, 56px); }
  /* The group's centre on the zone's centre line (zone top + 24 px), level with the pill and the weather
     banner: shifted from the header's own centre (its top padding and half the medallion, the tallest
     part), so the header and its bottom line stay where they are. */
  :host([data-zone]) .group { display: flex; align-items: center; gap: 10px; min-width: 0; position: relative;
    top: calc(var(--ramka-zone-y, 0px) + ${ZONE_H / 2}px - clamp(12px, 2.7vh, 28px) - clamp(30px, 4vw, 46px) / 2);
    max-width: calc(var(--ramka-zone-x, 0px) + var(--ramka-zone-w, 100vw) / 2 - ${ZONE_GAP}px - clamp(17px, 4vw, 56px)); }
  :host([data-zone]) .brand { flex: none; }
  :host([data-zone]) .sep { display: inline; }
  :host([data-zone]) .page { order: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :host([data-zone]) .stale { order: 0; white-space: nowrap; }
  .brand { display: flex; align-items: center; gap: 10px; }
  .medallion svg { display: block; width: clamp(30px, 4vw, 46px); height: auto; }
  .stale { color: var(--schematic-accent); text-align: center; }
  footer { border-top: 1px solid var(--line); padding-bottom: clamp(52px, 9vh, 68px); }
  .stage {
    display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    gap: clamp(12px, 3vw, 42px); min-height: 0; align-items: stretch;
    padding: clamp(12px, 3vh, 36px) clamp(17px, 4vw, 56px);
  }
  .copy { align-self: center; min-width: 0; touch-action: none; }
  .eyebrow { color: #a1bfcd; font-size: 12px; letter-spacing: .15em; text-transform: uppercase; font-weight: 680; }
  h2 {
    margin: .26em 0 .2em; font-family: "Ramka HiFiSync", Georgia, serif; font-weight: 400;
    font-size: clamp(28px, 5vw, 72px); line-height: 1.06; overflow-wrap: anywhere;
  }
  .role { color: var(--muted); font-size: clamp(15px, 2vw, 24px); }
  .listeners { margin: 8px 0 0; color: var(--schematic-accent); font-size: clamp(15px, 2vw, 24px); }
  .context-listener { fill: var(--schematic-accent); stroke: #151a20; stroke-width: 2; vector-effect: non-scaling-stroke; pointer-events: none; }
  .measurements { margin: 17px 0 0; padding-top: 12px; border-top: 1px solid var(--line); }
  .measurements section + section { margin-top: 13px; }
  .position-title { margin: 0 0 7px; color: var(--schematic-accent); font-size: 13px; font-weight: 600; }
  dl { display: flex; flex-wrap: wrap; gap: 9px 16px; margin: 0; font-variant-numeric: tabular-nums; }
  dt { font-size: 12px; color: var(--muted); }
  dd { margin: 4px 0 0; font-size: clamp(16px, 2vw, 24px); }
  .picture { min-width: 0; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
  .drawing { min-height: 0; touch-action: none; display: grid; place-items: center; }
  .drawing > svg { width: 100%; height: 100%; display: block; }
  .context-grid, .context-floor, .context-wall, .context-range { stroke-width: 1; vector-effect: non-scaling-stroke; }
  .context-grid { fill: none; stroke: #4c606d; }
  .context-floor { fill: #1d2a33; stroke: #8096a2; }
  .context-wall { fill: #273742; stroke: #8096a2; }
  .context-range { fill: none; stroke: var(--schematic-accent); stroke-width: 2; stroke-dasharray: 5 4; pointer-events: none; }
  .position-marker { fill: var(--schematic-accent); pointer-events: none; }
  .position-marker text { fill: #151a20; text-anchor: middle; dominant-baseline: central; font-weight: 700; }
  [data-context-part] { cursor: pointer; }
  .actions { display: flex; gap: 7px; align-items: center; flex-wrap: wrap; justify-content: center; }
  button {
    min-height: 44px; min-width: 44px; padding: 6px 12px; color: var(--ink); font: inherit;
    background: #23303a; border: 1px solid #657887; border-radius: 7px;
  }
  button[aria-pressed=true] { color: #1b2228; background: #efad7a; border-color: #efad7a; }
  @media (orientation: portrait) {
    .stage { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    .copy { align-self: start; }
    h2 { font-size: clamp(25px, 7vw, 60px); }
    .measurements { margin-top: 10px; padding-top: 7px; }
    .measurements section + section { margin-top: 8px; }
    dl { gap: 6px 12px; }
  }
`;

const fontDocuments = new WeakSet();

export class HiFiContextView {
  constructor(host, mount, callbacks, {font, medallion} = {}) {
    const document = host.ownerDocument;
    const {FontFace} = document.defaultView;
    if (font && FontFace && document.fonts && !fontDocuments.has(document)) {
      fontDocuments.add(document);
      const face = new FontFace('Ramka HiFiSync', `url(${font}) format("truetype")`, {display: 'swap'});
      document.fonts.add(face);
      face.load().catch(() => {});
    }
    this.callbacks = callbacks;
    this.root = host.attachShadow({mode: 'open'});
    this.root.innerHTML = `<style>${CSS}</style><main>
      <header><span class="group"><span class="brand"><span class="medallion" aria-hidden="true"></span><strong>HiFiSync</strong></span>
      <span class="sep" aria-hidden="true">·</span><span class="page"></span><span class="stale" hidden></span></span></header>
      <div class="stage"><div class="copy"><span class="eyebrow"></span><h2></h2><p class="role"></p><p class="listeners" hidden></p><div class="measurements" hidden></div></div>
      <div class="picture"><div class="drawing"></div><div class="actions" hidden></div></div></div>
      <footer><span></span><span></span></footer>
    </main>`;
    if (medallion) this.root.querySelector('.medallion').innerHTML = medallion;
    this.art = this.root.querySelector('.drawing');
    this.draw = mount(this.art);
    this.yaw = -32;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.plan = false;
    this.pointers = new Map();
    this.zoomControls();
    this.gestures();
    this.zone();
  }

  // The classic Ramka's zone, on the page's own window only (NG and other documents never have one): the
  // host carries data-zone while it exists, and the group's right edge is reported where the weather banner
  // starts, read when the zone changes and when the group resizes (its text, the font), never per show().
  zone() {
    const host = this.root.host, win = host.ownerDocument.defaultView;
    if (typeof window === 'undefined' || win !== window) return;
    const group = this.root.querySelector('.group');
    this.zoneSync = () => {
      const on = zoneOn();
      host.toggleAttribute('data-zone', on);
      reportLeftEnd(this, on && host.isConnected ? group.getBoundingClientRect().right : null);
    };
    window.addEventListener(ZONE_EVENT, this.zoneSync);
    if (typeof ResizeObserver === 'function') (this.zoneRO = new ResizeObserver(this.zoneSync)).observe(group);
    this.zoneSync();
  }

  text(key, vars) {
    return hiFiText(this.state.locale, key, vars);
  }

  show(state) {
    if (state.page !== this.state?.page || state.roomKey !== this.state?.roomKey) {
      this.plan = state.room?.heightM === null;
      this.resetCamera();
      this.pointers.clear();
      this.stopHeartbeat();
    }
    this.state = state;
    const {focus, name, turns = state.parts, page} = state;
    const role = focus?.role ?? focus?.component?.role;
    const count = focus?.members?.length || 1;
    const index = focus ? turns.findIndex(part => part.key === focus.key) : -1;
    const type = focus?.component?.drawing?.rackKind;
    const roleKey = count > 1 && (role === 'speaker' || role === 'subwoofer')
      ? count === 2 ? role + '_pair' : role + 's'
      : (Object.hasOwn(catalogRoles, type) ? catalogRoles[type] : knownRoles.has(role) ? role : 'other');
    const descriptor = this.text(roleKey);
    const numbered = count === 1 && focus?.component?.quantity > 1 && role !== 'speaker' && role !== 'subwoofer';
    this.root.querySelector('.page').textContent = this.text(page);
    const stale = this.root.querySelector('.stale');
    stale.textContent = this.text('stale');
    stale.hidden = !state.stale;
    this.root.querySelector('.eyebrow').textContent = focus ? name : '';
    this.root.querySelector('h2').textContent = focus?.component?.label ?? (focus ? descriptor : name);
    this.root.querySelector('.role').textContent = focus
      ? numbered ? `${descriptor} · ${focus.index + 1}` : descriptor : '';
    const listeners = this.root.querySelector('.listeners');
    const people = page === 'room' ? state.listenerCount : null;
    listeners.hidden = !(people >= 1);
    listeners.textContent = listeners.hidden ? '' : this.text('listeners_count', {count: people});
    this.root.querySelector('footer span').textContent = focus
      ? this.text('position', {index: index + 1, total: turns.length})
      : this.text(page === 'room' ? 'overview_room' : 'overview_system');
    this.root.querySelector('footer span:last-child').textContent = focus ? '3 s' : '';
    this.showMeasurements();
    this.showControls();
    this.paint();
  }

  showMeasurements() {
    const container = this.root.querySelector('.measurements');
    container.replaceChildren();
    const {room, focus, locale} = this.state;
    const positions = (focus?.members ?? (focus ? [focus] : [])).flatMap(part => part.placement ? [part.placement] : []);
    container.hidden = !positions.length;
    if (!positions.length || !room) return;
    const document = container.ownerDocument;
    const decimal = new Intl.NumberFormat(locale, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const angle = new Intl.NumberFormat(locale, {maximumFractionDigits: 1});
    const metres = value => decimal.format(value) + ' m';
    const seat = room.placements.find(place => place.role === 'listening');
    for (const [index, point] of positions.entries()) {
      const section = document.createElement('section');
      if (positions.length > 1) {
        const label = document.createElement('p');
        label.className = 'position-title';
        label.textContent = this.text('placement', {number: index + 1});
        section.append(label);
      }
      const list = document.createElement('dl');
      const rows = [
        ...(seat ? [['listener', metres(Math.hypot(point.xM - seat.xM, point.yM - seat.yM))]] : []),
        ['front_wall', metres(point.yM)], ['side_wall', metres(Math.min(point.xM, room.widthM - point.xM))],
        ...(point.rotationDeg === null ? [] : [['angle', angle.format(signedAngle(point.rotationDeg)) + '°']]),
      ];
      for (const [label, value] of rows) {
        const cell = document.createElement('div');
        const title = document.createElement('dt');
        const detail = document.createElement('dd');
        title.textContent = this.text(label);
        detail.textContent = value;
        cell.append(title, detail);
        list.append(cell);
      }
      section.append(list);
      container.append(section);
    }
  }

  resetCamera() {
    this.yaw = -32;
    this.zoom = 1;
    this.panX = this.panY = 0;
  }

  paint() {
    const {plan, yaw, zoom, panX, panY} = this;
    this.draw.update({...this.state, plan, yaw, zoom, panX, panY});
  }

  dispose() {
    if (this.zoneSync) {
      window.removeEventListener(ZONE_EVENT, this.zoneSync);
      this.zoneRO?.disconnect();
      reportLeftEnd(this, null);
      this.zoneSync = null;
    }
    this.stopHeartbeat();
    this.draw.dispose?.();
  }

  stopHeartbeat() {
    clearInterval(this.heartbeat);
    this.heartbeat = undefined;
  }

  zoomControls() {
    this.actions = this.root.querySelector('.actions');
    const buttons = {
      isometric: () => { this.plan = false; this.resetCamera(); },
      plan: () => { this.plan = true; this.resetCamera(); },
      zoom_in: () => { this.zoom = clamp(this.zoom * 1.24, 1, 3); },
      zoom_out: () => { this.zoom = clamp(this.zoom / 1.24, 1, 3); },
      fit: () => this.resetCamera(),
    };
    for (const [name, action] of Object.entries(buttons)) {
      const button = this.actions.ownerDocument.createElement('button');
      button.type = 'button';
      button.dataset.action = name;
      button.addEventListener('click', () => {
        action();
        this.callbacks.interact?.('touch');
        this.showControls();
        this.paint();
      });
      this.actions.append(button);
    }
  }

  showControls() {
    this.actions.hidden = this.state.page !== 'room';
    for (const button of this.actions.children) {
      const key = button.dataset.action;
      button.textContent = {zoom_in: '+', zoom_out: '−'}[key] ?? this.text(key);
      button.setAttribute('aria-label', this.text(key));
      if (key === 'isometric' || key === 'plan') {
        button.hidden = this.state.room?.heightM === null;
        button.setAttribute('aria-pressed', String(this.plan === (key === 'plan')));
      }
    }
  }

  gestures() {
    let swipe;
    this.root.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button')) return;
      if (this.state.page === 'room' && this.art.contains(event.target)) {
        this.pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
        if (this.pointers.size === 1) {
          this.gesture = String(event.pointerId);
          this.callbacks.interact?.('begin', this.gesture);
          this.heartbeat = setInterval(() => this.callbacks.interact?.('progress', this.gesture), 5000);
        }
      } else swipe = {id: event.pointerId, x: event.clientX, y: event.clientY};
    });
    this.root.addEventListener('pointermove', event => this.moveRoom(event));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.root.addEventListener(type, event => {
      if (this.pointers.delete(event.pointerId)) {
        if (!this.pointers.size) {
          this.stopHeartbeat();
          this.callbacks.interact?.('end', this.gesture);
        }
        return;
      }
      if (!swipe || swipe.id !== event.pointerId) return;
      const dx = event.clientX - swipe.x;
      const dy = event.clientY - swipe.y;
      if (type === 'pointerup' && Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        this.suppressClickUntil = Date.now() + 350;
        this.callbacks.step?.(dx > 0 ? -1 : 1);
      }
      swipe = null;
    });
    const select = event => {
      if (Date.now() < this.suppressClickUntil) return;
      const box = event.target.closest('[data-context-part]');
      if (box) this.callbacks.selectPart?.(Number(box.dataset.contextPart));
    };
    this.art.addEventListener('click', select);
    this.art.addEventListener('keydown', event => {
      if (!['Enter', ' '].includes(event.key) || !event.target.closest('[data-context-part]')) return;
      event.preventDefault();
      select(event);
    });
  }

  moveRoom(event) {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    const point = {x: event.clientX, y: event.clientY};
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (Math.hypot(dx, dy) < 3) return;
    if (this.art.setPointerCapture && !this.art.hasPointerCapture(event.pointerId)) {
      this.art.setPointerCapture(event.pointerId);
    }
    this.pointers.set(event.pointerId, point);
    if (other) {
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      if (before > 1) this.zoom = clamp(this.zoom * Math.hypot(point.x - other.x, point.y - other.y) / before, 1, 3);
    } else if (this.plan && this.zoom > 1) {
      this.panX = clamp(this.panX + dx / Math.max(1, this.art.clientWidth), -1, 1);
      this.panY = clamp(this.panY + dy / Math.max(1, this.art.clientHeight), -1, 1);
    } else if (!this.plan) {
      this.yaw = clamp(this.yaw + dx * 0.32, -72, 72);
    }
    this.suppressClickUntil = Date.now() + 350;
    this.callbacks.interact?.('progress', this.gesture);
    this.paint();
  }
}
