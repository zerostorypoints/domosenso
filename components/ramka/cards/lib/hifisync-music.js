// Now Playing belongs to Lovelace. The HiFiSync overlay only covers System and Room.
import { language } from './i18n.js';
import { HiFiContextView, hiFiText } from './hifisync-context.js';

const DWELL = 15_000;
const OVERVIEW_DWELL = 4_000;
const COMPONENT_DWELL = 3_000;
const ROOM_IDLE = 30_000;
const PLAYER = 'playing';
const SYSTEM = 'system';
const ROOM = 'room';

function systemParts(system) {
  const cabinetOrder = new Map();
  for (const id of (system?.rack ?? []).flat()) {
    if (!cabinetOrder.has(id)) cabinetOrder.set(id, cabinetOrder.size);
  }
  return (system?.components ?? []).toSorted((a, b) =>
    (cabinetOrder.get(a.id) ?? Infinity) - (cabinetOrder.get(b.id) ?? Infinity)
  ).flatMap(component => Array.from({length: component.quantity}, (_, index) => ({
    key: JSON.stringify([component.id, index]), component, index,
  })));
}

function roomParts(room, equipment) {
  const order = {left: 0, right: 1, subwoofer: 2};
  const speakers = equipment.filter(part => part.component.role === 'speaker');
  const subwoofers = equipment.filter(part => part.component.role === 'subwoofer');
  const positions = (room?.placements ?? []).filter(point => Object.hasOwn(order, point.role));
  const occurrences = {left: 0, right: 0, subwoofer: 0};
  return positions.toSorted((a, b) => order[a.role] - order[b.role]).map(placement => {
    const occurrence = occurrences[placement.role]++;
    const index = placement.role === 'subwoofer' ? occurrence : order[placement.role];
    const matched = (placement.role === 'subwoofer' ? subwoofers : speakers)[index];
    return {
      key: JSON.stringify([placement.role, occurrence]), component: matched?.component,
      index, placement,
    };
  });
}

function componentTurns(parts) {
  const turns = new Map();
  for (const part of parts) {
    const role = part.component?.role ?? (part.placement?.role === 'subwoofer' ? 'subwoofer' : 'speaker');
    const pairable = role === 'speaker' || role === 'subwoofer';
    const key = pairable ? JSON.stringify(['group', role, part.component?.id]) : part.key;
    if (!turns.has(key)) turns.set(key, {...part, key, role, members: []});
    turns.get(key).members.push(part);
  }
  return [...turns.values()];
}

export class MusicPlaylist {
  pages = [PLAYER];
  page = PLAYER;
  deadline = 0;
  roomHold = null;
  equipment = [];
  positions = [];
  systemTurns = [];
  roomTurns = [];
  focusIndex = -1;

  get parts() {
    if (this.page === SYSTEM) return this.systemTurns;
    if (this.page === ROOM) return this.roomTurns;
    return [];
  }

  get drawingParts() {
    if (this.page === SYSTEM) return this.equipment;
    if (this.page === ROOM) return this.positions;
    return [];
  }

  get focus() {
    return this.parts[this.focusIndex] ?? null;
  }

  update(snapshot, now) {
    const previousFocus = this.focus?.key;
    const system = snapshot?.system?.id;
    const room = snapshot?.room?.id ?? snapshot?.room?.name;
    this.pages = !snapshot ? [PLAYER] : snapshot.room ? [PLAYER, SYSTEM, ROOM] : [PLAYER, SYSTEM];
    this.equipment = systemParts(snapshot?.system);
    this.positions = roomParts(snapshot?.room, this.equipment);
    this.systemTurns = componentTurns(this.equipment);
    this.roomTurns = componentTurns(this.positions);
    const differentSystem = system !== this.system;
    this.system = system;
    if (!this.pages.includes(this.page) || (this.page === ROOM && room !== this.room)) {
      this.select(PLAYER, now);
    } else if (system && differentSystem) {
      this.page = SYSTEM;
      this.roomHold = null;
      this.begin(-1, now);
    } else if (previousFocus) {
      const index = this.parts.findIndex(part => part.key === previousFocus);
      if (index === -1) {
        this.roomHold = null;
        this.begin(-1, now);
      } else this.focusIndex = index;
    }
    if (this.pages.length === 1) this.deadline = 0;
    else if (!this.deadline) this.deadline = now + DWELL;
    this.room = room;
  }

  begin(index, now) {
    this.focusIndex = index;
    const dwell = index >= 0 ? COMPONENT_DWELL : this.page === PLAYER || !this.system ? DWELL : OVERVIEW_DWELL;
    this.deadline = this.pages.length > 1 ? now + dwell : 0;
  }

  select(page, now) {
    if (page === this.page || !this.pages.includes(page)) return false;
    this.page = page;
    this.roomHold = null;
    this.begin(-1, now);
    return true;
  }

  selectDrawingPart(index, now) {
    const key = this.drawingParts[index]?.key;
    const turn = this.parts.findIndex(part => part.members.some(member => member.key === key));
    if (turn < 0) return false;
    this.roomHold = null;
    this.begin(turn, now);
    if (this.page === ROOM) this.interact('touch', now);
    return true;
  }

  step(direction, now) {
    if (this.pages.length < 2) return false;
    const next = (this.pages.indexOf(this.page) + direction + this.pages.length) % this.pages.length;
    return this.select(this.pages[next], now);
  }

  interact(action, now, gestureId) {
    if (this.page !== ROOM) return;
    this.resumeAfterHold(now);

    const currentGesture = this.roomHold?.gestureId;
    if (action === 'progress' || action === 'end') {
      if (!gestureId || gestureId !== currentGesture) return;
    } else if (action !== 'touch' && (action !== 'begin' || !gestureId)) {
      return;
    }

    this.roomHold ??= { remaining: Math.max(0, this.deadline - now) };
    this.roomHold.until = now + ROOM_IDLE;
    if (action === 'begin') this.roomHold.gestureId = gestureId;
    if (action === 'end') this.roomHold.gestureId = undefined;
  }

  resumeAfterHold(now) {
    if (this.roomHold && now >= this.roomHold.until) {
      this.deadline = this.roomHold.until + this.roomHold.remaining;
      this.roomHold = null;
    }
  }

  tick(now) {
    this.resumeAfterHold(now);
    if (this.roomHold || this.deadline === 0 || now < this.deadline) return false;
    if (this.focusIndex + 1 >= this.parts.length) return this.step(1, now);
    this.begin(this.focusIndex + 1, now);
    return true;
  }
}

export function musicIsShowing(config, states) {
  return states[config.mode]?.state === 'ambient' && states[config.view]?.state === 'on'
    && states[config.player]?.state === 'playing';
}

// The configured listeners entity (`sensor.<bar id>_listeners`): the count of people and, while the
// bar's pose snapshot is fresh, where they sit in HiFiSync room metres. Nothing when it is not
// configured, missing or not a number (unavailable, unknown).
export function listenersFrom(config, states) {
  const entity = config?.listeners && states?.[config.listeners];
  if (!entity || entity.state === '' || !Number.isInteger(Number(entity.state)) || Number(entity.state) < 0) return null;
  const people = Array.isArray(entity.attributes?.people) ? entity.attributes.people : [];
  return {
    count: Number(entity.state),
    people: people.flatMap(person => Number.isFinite(person?.x_m) && Number.isFinite(person?.y_m)
      ? [{xM: person.x_m, yM: person.y_m}] : []),
  };
}

export class RamkaHiFiMusic {
  queue = new MusicPlaylist();
  serial = 0;
  nextFetch = 0;

  sync(config, hass) {
    const active = config && hass?.connection?.connected && musicIsShowing(config, hass.states);
    if (!active) {
      if (this.hass) this.reset();
      return;
    }
    if (this.hass?.connection !== hass.connection || this.config?.player !== config.player) this.reset();
    this.hass = hass;
    this.config = config;
    if (this.overlay) this.show();
    if (!this.timer) this.timer = setInterval(() => this.poll(), 150);
    this.poll();
  }

  reset() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.hass = this.config = null;
    this.serial++;
    this.nextFetch = 0;
    this.pending = false;
    this.projection = null;
    this.queue.update(null, Date.now());
    this.hideFrame();
    this.tabs?.remove();
  }

  async poll() {
    const now = Date.now();
    if (this.projection && Date.parse(this.projection.validUntil) <= now) this.setProjection(null);
    if (this.queue.tick(now)) this.show();
    if (this.pending || now < this.nextFetch) return;
    this.pending = true;
    this.nextFetch = now + 4000;
    const serial = this.serial;
    try {
      const result = await this.hass.callWS({type: 'domosenso_frame/lovelace_music', entity: this.config.player});
      if (serial !== this.serial) return;
      if (result?.hifisync) {
        this.drawings ??= await import('./hifisync-context-drawings.js');
      }
      if (serial === this.serial) this.setProjection(result?.hifisync ?? null);
    } catch {
      if (serial === this.serial) this.setProjection(null);
    } finally {
      if (serial === this.serial) this.pending = false;
    }
  }

  setProjection(projection) {
    this.projection = projection && Date.parse(projection.validUntil) > Date.now() ? projection : null;
    this.queue.update(this.projection?.snapshot, Date.now());
    this.show();
  }

  step(direction) {
    if (!this.queue.step(direction, Date.now())) return false;
    this.show();
    return true;
  }

  show() {
    const {page, pages} = this.queue;
    if (!this.projection || pages.length < 2) {
      this.hideFrame();
      this.tabs?.remove();
      return;
    }
    const locale = language(this.hass);
    if (page === PLAYER) this.hideFrame();
    else this.showFrame(page, locale);
    this.showTabs(locale);
  }

  hideFrame() {
    this.view?.dispose();
    this.overlay?.remove();
    this.overlay = this.view = null;
    this.drawn = null;
  }

  showFrame(page, locale) {
    const {stale, snapshot: {system, room, revision}} = this.projection;
    const {parts: turns, drawingParts: parts, focus} = this.queue;
    const listeners = listenersFrom(this.config, this.hass.states);
    const signature = [revision, page, focus?.key, locale, stale, JSON.stringify(listeners)];
    if (this.drawn?.every((value, index) => value === signature[index])) return;
    if (!this.overlay) {
      this.overlay = document.createElement('section');
      this.overlay.setAttribute('data-own-tap', '');
      this.overlay.setAttribute('data-ramka-hifisync', 'context');
      Object.assign(this.overlay.style, {position: 'fixed', inset: '0', zIndex: '9800'});
      this.view = new HiFiContextView(this.overlay, this.drawings.mountContextDrawing, {
        step: direction => this.step(direction),
        interact: (action, gesture) => this.queue.interact(action, Date.now(), gesture),
        selectPart: index => {
          if (this.queue.selectDrawingPart(index, Date.now())) this.show();
        },
      }, {font: this.drawings.hiFiBrandFont, medallion: this.drawings.hiFiMedallion});
      document.body.append(this.overlay);
    }
    this.view.show({page, locale, parts, turns, focus, room, stale, roomKey: this.queue.room,
      listeners: listeners?.people ?? [], listenerCount: listeners?.count ?? null,
      name: page === SYSTEM ? system.name : room.name, rack: system.rack});
    this.drawn = signature;
  }

  showTabs(locale) {
    if (!this.tabs) {
      this.tabs = document.createElement('nav');
      this.tabs.setAttribute('data-own-tap', '');
      this.tabs.setAttribute('data-ramka-hifisync', '');
      Object.assign(this.tabs.style, {
        position: 'fixed', zIndex: '9801', bottom: '8px', left: '50%', transform: 'translateX(-50%)',
        display: 'flex', width: 'max-content', maxWidth: 'calc(100% - 24px)', gap: '4px',
        padding: '3px', borderRadius: '22px', background: '#211b15', boxShadow: '0 1px 8px #0008',
        fontFamily: 'system-ui, sans-serif',
      });
    }
    const signature = [locale, this.queue.page, ...this.queue.pages].join('/');
    if (this.tabSignature !== signature) {
      this.tabSignature = signature;
      this.tabs.setAttribute('aria-label', hiFiText(locale, 'music'));
      this.tabs.replaceChildren(...this.queue.pages.map(page => {
        const button = document.createElement('button');
        const selected = page === this.queue.page;
        button.type = 'button';
        button.textContent = hiFiText(locale, page);
        button.setAttribute('aria-pressed', String(selected));
        Object.assign(button.style, {
          minHeight: '40px', padding: '4px 11px', border: 'none', borderRadius: '19px', font: 'inherit',
          color: selected ? '#211b15' : '#fff6e6', background: selected ? '#eca54b' : 'transparent',
        });
        button.onclick = () => { if (this.queue.select(page, Date.now())) this.show(); };
        return button;
      }));
    }
    if (!this.tabs.isConnected) document.body.append(this.tabs);
  }
}
