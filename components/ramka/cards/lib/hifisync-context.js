import { createT } from './i18n.js';
import en from '../../translations/en.json' with { type: 'json' };
import de from '../../translations/de.json' with { type: 'json' };
import pl from '../../translations/pl.json' with { type: 'json' };

export function hiFiText(locale, key, vars) {
  return translate({language: locale}, `card.hifisync.${key}`, vars);
}

const translate = createT({en, de, pl});
const knownRoles = new Set(['speaker', 'subwoofer', 'amplifier', 'source', 'dac', 'processor', 'headphone_amp', 'headphones']);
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
  header { border-bottom: 1px solid var(--line); }
  header strong { color: var(--ink); }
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
  dl {
    display: flex; flex-wrap: wrap; gap: 13px 20px; margin: 20px 0 0; padding-top: 14px;
    border-top: 1px solid var(--line); font-variant-numeric: tabular-nums;
  }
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
    dl { margin-top: 12px; padding-top: 8px; gap: 8px 15px; }
  }
`;

const fontDocuments = new WeakSet();

export class HiFiContextView {
  constructor(host, mount, callbacks, font) {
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
      <header><strong>HiFiSync</strong><span class="stale" hidden></span><span class="page"></span></header>
      <div class="stage"><div class="copy"><span class="eyebrow"></span><h2></h2><p class="role"></p><dl hidden></dl></div>
      <div class="picture"><div class="drawing"></div><div class="actions" hidden></div></div></div>
      <footer><span></span><span></span></footer>
    </main>`;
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
    const {focus, name, parts, page} = state;
    const position = focus?.placement?.role;
    const role = focus?.component?.role;
    const index = focus ? parts.findIndex(part => part.key === focus.key) : -1;
    const quantity = position === 'subwoofer' ? parts.filter(part => part.placement?.role === position).length
      : focus?.component?.quantity ?? 1;
    const roleName = role === 'speaker' && focus.component.quantity === 2
      ? this.text(focus.index === 0 ? 'left' : 'right')
      : this.text(knownRoles.has(role) ? role : 'other');
    const numbered = quantity > 1 && role !== 'speaker' && !['left', 'right'].includes(position);
    const descriptor = position ? this.text(position) : roleName;
    this.root.querySelector('.page').textContent = this.text(page);
    const stale = this.root.querySelector('.stale');
    stale.textContent = this.text('stale');
    stale.hidden = !state.stale;
    this.root.querySelector('.eyebrow').textContent = focus ? name : '';
    this.root.querySelector('h2').textContent = focus?.component?.label ?? (focus ? descriptor : name);
    this.root.querySelector('.role').textContent = focus
      ? numbered ? `${descriptor} · ${focus.index + 1}` : descriptor : '';
    this.root.querySelector('footer span').textContent = focus
      ? this.text('position', {index: index + 1, total: parts.length})
      : this.text(page === 'room' ? 'overview_room' : 'overview_system');
    this.root.querySelector('footer span:last-child').textContent = focus ? '3 s' : '';
    this.showMeasurements();
    this.showControls();
    this.paint();
  }

  showMeasurements() {
    const list = this.root.querySelector('dl');
    list.replaceChildren();
    const {room, focus, locale} = this.state;
    const point = focus?.placement;
    list.hidden = !point;
    if (!point || !room) return;
    const decimal = new Intl.NumberFormat(locale, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const metres = value => decimal.format(value) + ' m';
    const seat = room.placements.find(place => place.role === 'listening');
    const side = Math.min(point.xM, room.widthM - point.xM);
    const rows = [
      ...(seat ? [['listener', metres(Math.hypot(point.xM - seat.xM, point.yM - seat.yM))]] : []),
      ['front_wall', metres(point.yM)], ['side_wall', metres(side)],
      ...(point.rotationDeg === null ? [] : [['angle', new Intl.NumberFormat(locale, {maximumFractionDigits: 1}).format(signedAngle(point.rotationDeg)) + '°']]),
    ];
    for (const [label, value] of rows) {
      const cell = list.ownerDocument.createElement('div');
      const title = list.ownerDocument.createElement('dt');
      const detail = list.ownerDocument.createElement('dd');
      title.textContent = this.text(label);
      detail.textContent = value;
      cell.append(title, detail);
      list.append(cell);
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
