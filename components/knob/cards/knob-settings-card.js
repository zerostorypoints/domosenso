// custom:knob-settings-card, the knob's per-room settings for administrators (SPEC-059, the step-2
// "Per-room settings"): one card on the knob settings dashboard of each language.
//
//   type: custom:knob-settings-card
//   entry_id: <config entry id>   # optional: without it, the one loaded domosenso_knob entry
//   lang: en                      # optional: the dashboard's language, else Home Assistant's
//
// It reads and writes the integration's store through its websocket commands (admins only):
// `domosenso_knob/settings` {entry_id} -> {settings, areas, players, scenes, actions_available,
// radar_candidates}, and `domosenso_knob/settings/update` {entry_id, patch} -> {settings}, a deep
// merge (lib/settings.js). A change shows at once and the answer's settings replace it; a refused
// change puts the stored settings back and says why. The store is the truth: last write wins.
//
// Groups, as Pocket's settings rows (components/pocket/DESIGN.md 4.5, 4.7: rows of 48 px, the name
// left with a grey line under it, a native drop-down or a switch right, tools of 44 px):
//   - Rooms, in the knob's order: per room, shown or hidden, up / down, its views (which also decide
//     whether it is in the menu's modes), its player (Default or any player), favourite scenes
//     (a checklist with order) and its quick actions;
//   - Apartment quick actions;
//   - Radar: the switch and the presence sensor;
//   - Screen and steps: the integration's number entities on the knob's device, found by platform
//     and translation key in hass.entities (the device's config_entries name this entry), each a row
//     that opens Home Assistant's more-info.

import { createT } from "./lib/i18n.js";
import {
  MAX_ACTIONS, MAX_SCENES, VIEWS, actionsPatch, areaSettings, merge, movePatch, moved, movedScene, newAction,
  orderedAreas, sceneRows, toggledScenes, viewsWith,
} from "./lib/settings.js";
import en from "../translations/en.json" with { type: "json" };
import de from "../translations/de.json" with { type: "json" };
import pl from "../translations/pl.json" with { type: "json" };

const translate = createT({ en, de, pl });
const DOMAIN = "domosenso_knob";
// The firmware's label limit (SPEC-059: 48 characters).
const MAX_LABEL = 48;
const DEFAULT_ICON = "mdi:gesture-tap-button";
// The integration's number entities (number.py SPECS), in the order the card lists them.
export const NUMBER_KEYS = ["dim_after", "off_after", "wifi_off_after", "dim_level", "active_level", "volume_step", "brightness_step"];

const STYLE = `
  :host { display: block; }
  ha-card { box-sizing: border-box; max-width: 760px; margin: 0 auto; padding: 8px 16px 16px;
    --fg: var(--primary-text-color); --mut: var(--secondary-text-color); --line: var(--divider-color);
    --acc: var(--primary-color); --chip: var(--secondary-background-color); color: var(--fg); }
  h1 { margin: 12px 0 2px; font-size: 24px; font-weight: 650; letter-spacing: -.4px; }
  h2 { margin: 18px 0 2px; font-size: 13px; font-weight: 600; color: var(--mut); text-transform: none; }
  h3 { margin: 12px 0 2px; font-size: 15px; font-weight: 600; }
  .hint { margin: 2px 0 8px; font-size: 12.5px; line-height: 1.35; color: var(--mut); }
  .error { margin: 8px 0; padding: 8px 12px; border-radius: 12px; background: var(--chip); color: var(--error-color, #c62828); font-size: 14px; }
  .group { margin: 0 0 6px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; min-height: 48px;
    border-top: 1px solid var(--line); font-size: 15px; }
  .row .label { flex: 1 1 7em; min-width: 0; overflow-wrap: break-word; }
  .row .label small { display: block; font-size: 12.5px; color: var(--mut); }
  .row.sub { padding-left: 14px; }
  .area { border-top: 1px solid var(--line); }
  .area > .row { border-top: 0; }
  .area-name { font-weight: 600; }
  .area.off .area-name { color: var(--mut); }
  .area .body { padding: 0 0 10px 14px; }
  .area .body[hidden] { display: none; }
  .expand { min-width: 44px; min-height: 44px; border: 0; background: none; color: var(--mut); cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; --mdc-icon-size: 22px; }
  .tools { display: flex; gap: 2px; flex: 0 0 auto; margin-left: auto; align-items: center; }
  .tool { min-width: 44px; min-height: 44px; margin: 0; padding: 0; border: 0; border-radius: 10px; background: none;
    color: var(--mut); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; --mdc-icon-size: 20px; }
  .tool:disabled { opacity: .35; cursor: default; }
  .switch { box-sizing: border-box; flex: 0 0 auto; width: 56px; min-height: 44px; margin: 0; padding: 0 4px;
    border: 0; background: none; cursor: pointer; display: flex; align-items: center; }
  .switch i { position: relative; display: block; width: 46px; height: 28px; border-radius: 14px; background: var(--line); }
  .switch i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%;
    background: var(--card-background-color, #fff); box-shadow: 0 1px 2px rgba(0, 0, 0, .25); }
  .switch[aria-checked="true"] i { background: var(--acc); }
  .switch[aria-checked="true"] i::after { left: 21px; }
  .switch:disabled { opacity: .4; cursor: default; }
  select { flex: 0 1 auto; max-width: 100%; min-height: 44px; margin: 0 0 0 auto; padding: 0 26px 0 8px; border: 0;
    border-radius: 10px; background: transparent; color: var(--mut); font: inherit; font-size: 15px; text-align: right;
    text-align-last: right; -webkit-appearance: none; appearance: none; cursor: pointer;
    background-image: linear-gradient(45deg, transparent 50%, var(--mut) 50%), linear-gradient(135deg, var(--mut) 50%, transparent 50%);
    background-position: calc(100% - 13px) 50%, calc(100% - 8px) 50%; background-size: 5px 5px; background-repeat: no-repeat; }
  select:disabled { opacity: .6; cursor: default; }
  select.add { color: var(--acc); }
  option { color: initial; }
  input { box-sizing: border-box; min-height: 40px; min-width: 0; padding: 0 10px; border: 1px solid var(--line);
    border-radius: 10px; background: transparent; color: var(--fg); font: inherit; font-size: 15px; }
  .action { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 6px 0; border-top: 1px solid var(--line); }
  .action input.label { flex: 2 1 10em; }
  .action input.icon { flex: 1 1 8em; }
  .action .confirm-row { display: flex; align-items: center; gap: 4px; font-size: 13px; color: var(--mut); }
  .action ha-icon { color: var(--mut); --mdc-icon-size: 22px; }
  .scene.gone .scene-name, .muted { color: var(--mut); }
  .not-found { flex: 1 0 100%; font-size: 12.5px; color: var(--error-color, #c62828); }
  .label .not-found { display: block; }
  .linkish { min-height: 44px; margin: 0; padding: 0 4px; border: 0; background: none; color: var(--acc); font: inherit;
    font-size: 14px; cursor: pointer; }
  button.row.number { box-sizing: border-box; width: 100%; margin: 0; padding: 6px 0; border: 0; border-top: 1px solid var(--line);
    background: none; color: var(--fg); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
  .number .value { color: var(--mut); }
  button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
`;

// A node with attributes, properties (`on*` a listener) and children (text or nodes): text is
// always set as text, never as markup.
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node && typeof value !== "string") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

const icon = (name) => h("ha-icon", { icon: name });

// Equal settings, whatever the order of their keys (the answer's may differ from the card's merge).
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  }
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same(a[k] ?? null, b[k] ?? null));
}

function errorText(err) {
  return err?.message || err?.code || String(err);
}

// The knob's number entities: platform domosenso_knob and their translation keys in the entity
// registry's display entries; with several knobs, those on the device of this config entry.
export function numberEntities(hass, entryId) {
  const all = Object.values(hass?.entities ?? {}).filter((e) => e.platform === DOMAIN && NUMBER_KEYS.includes(e.translation_key)
    && String(e.entity_id).startsWith("number."));
  const mine = all.filter((e) => hass?.devices?.[e.device_id]?.config_entries?.includes(entryId));
  const devices = new Set(all.map((e) => e.device_id));
  const use = mine.length ? mine : devices.size <= 1 ? all : [];
  return Object.fromEntries(NUMBER_KEYS.map((key) => [key, use.find((e) => e.translation_key === key)?.entity_id ?? null]));
}

class KnobSettingsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._open = new Set();       // the rooms shown opened, kept across renders
    this._status = "loading";
    this._error = "";
    this._pending = [];           // patches shown but not answered yet, in the order they go out
  }

  // A new entry_id loads that knob's settings; the same config again (the dashboard editor) does not.
  setConfig(config) {
    const before = this._config?.entry_id || null;
    this._config = { ...(config || {}) };
    const wanted = this._config.entry_id || null;
    if (wanted !== before) {
      this._entry = wanted;
      if (this._hass) this._load();
    } else if (!this._entry) {
      this._entry = wanted;
    }
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._load();
    else this._updateNumbers();
  }

  get hass() { return this._hass; }

  // Back on the page (a dashboard switch, the app from the background): the choices (areas,
  // players, scenes) may have changed meanwhile, so they are read again, unless a write is out.
  connectedCallback() {
    if (this._away && this._hass && !this._pending.length) this._load();
    this._away = false;
  }

  disconnectedCallback() { this._away = true; }

  getCardSize() { return 12; }

  getGridOptions() { return { columns: "full" }; }

  t(key, vars) {
    const lang = this._config?.lang;
    const hass = lang ? { ...this._hass, locale: { language: lang } } : this._hass;
    return translate(hass, `settings.${key}`, vars);
  }

  name(entityId) {
    return this._hass?.states?.[entityId]?.attributes?.friendly_name || entityId;
  }

  // An entity the settings name that Home Assistant does not have (renamed, deleted): the knob
  // leaves it out, and the card says so.
  missing(entityId) {
    return !!entityId && !!this._hass?.states && !(entityId in this._hass.states);
  }

  async _load() {
    const run = (this._loads = (this._loads || 0) + 1);
    const answered = this._answered || 0;
    if (this._status !== "ready") this._render();
    try {
      let entry = this._config?.entry_id || null;
      if (!entry) {
        const entries = (await this._hass.callWS({ type: "config_entries/get", domain: DOMAIN }))
          .filter((e) => e.domain === DOMAIN && (e.state === undefined || e.state === "loaded"));
        if (run !== this._loads) return;
        if (entries.length !== 1) {
          this._status = entries.length ? "many" : "none";
          this._render();
          return;
        }
        entry = entries[0].entry_id;
      }
      const data = await this._hass.callWS({ type: `${DOMAIN}/settings`, entry_id: entry });
      if (run !== this._loads) return;   // a newer load (another entry_id) wins
      // Patches made while this load was out stay on top of what it read (their writes are still
      // queued); those of another knob are dropped.
      const same = entry === this._loadedEntry;
      if (!same) this._pending = [];
      this._entry = entry;
      this._loadedEntry = entry;
      // A write answered meanwhile is newer than what this load read: its settings stay.
      if (!same || answered === (this._answered || 0)) this._stored = data.settings;
      this._data = { ...data, settings: this._stored };
      this._data.settings = this._shown();
      this._status = "ready";
    } catch (err) {
      if (run !== this._loads) return;
      this._status = "failed";
      this._error = errorText(err);
    }
    this._render();
  }

  // What the card shows: the stored settings with every pending patch on top.
  _shown() {
    return this._pending.reduce((settings, patch) => merge(settings, patch), this._stored);
  }

  // Shows the patch at once and sends it; writes go one after another. An answer replaces the
  // stored settings and the patches still out stay on top of them. A refusal puts the stored ones
  // back and drops the patches queued after it, since each was built on the refused state.
  // `render: false` (a text field's change) leaves the page as it is: the field shows it already.
  _patch(patch, { render = true } = {}) {
    this._pending.push(patch);
    this._data.settings = this._shown();
    this._error = "";
    if (render) this._render();
    this._queue = (this._queue || Promise.resolve()).then(async () => {
      if (!this._pending.includes(patch)) return;   // dropped after an earlier refusal
      const before = this._data.settings;
      try {
        const answer = await this._hass.callWS({ type: `${DOMAIN}/settings/update`, entry_id: this._entry, patch });
        this._stored = answer.settings;
        this._answered = (this._answered || 0) + 1;
        this._pending = this._pending.filter((p) => p !== patch);
      } catch (err) {
        this._error = this.t("save_failed", { error: errorText(err) });
        this._pending = [];
      }
      this._data.settings = this._shown();
      if (this._error || !same(before, this._data.settings)) this._render();
    });
    return this._queue;
  }

  // Rebuilds the card; the focused control (its data-focus key) gets the focus back.
  _render() {
    const root = this.shadowRoot;
    const active = root.activeElement;
    const key = active?.dataset?.focus;
    const caret = key && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
    const card = h("ha-card", {}, h("h1", {}, this.t("title")));
    if (this._status !== "ready") {
      const k = { loading: "loading", none: "no_knob", many: "many_knobs", failed: "load_failed" }[this._status];
      card.append(h("p", { class: this._status === "failed" ? "error" : "hint" }, this.t(k, { error: this._error })));
    } else {
      card.append(h("p", { class: "hint" }, this.t("intro")));
      if (this._error) card.append(h("p", { class: "error", role: "alert" }, this._error));
      card.append(this._rooms(), this._actionsGroup("home"), this._radar(), this._device());
    }
    root.replaceChildren(h("style", {}, STYLE), card);
    if (!key) return;
    const again = [...root.querySelectorAll("[data-focus]")].find((n) => n.dataset.focus === key);
    if (!again) return;
    again.focus();
    if (caret && typeof again.setSelectionRange === "function") {
      try { again.setSelectionRange(caret[0], caret[1]); } catch { /* not a text field */ }
    }
  }

  // --- rooms ---

  _rooms() {
    const { areas, settings } = this._data;
    const order = orderedAreas(areas, settings);
    return h("section", { class: "group rooms" },
      h("h2", {}, this.t("rooms")),
      h("p", { class: "hint" }, this.t("rooms_hint")),
      order.map((area, i) => this._area(area, i, order.length)));
  }

  _area(area, index, count) {
    const s = areaSettings(this._data.settings, area.id);
    const open = this._open.has(area.id);
    const hidden = !s.visible || !s.views.length;
    const toggleOpen = () => { if (open) this._open.delete(area.id); else this._open.add(area.id); this._render(); };
    return h("div", { class: `area${hidden ? " off" : ""}`, dataset: { area: area.id } },
      h("div", { class: "row" },
        h("button", { class: "expand", "aria-expanded": String(open), "aria-label": area.name, onclick: toggleOpen },
          icon(open ? "mdi:chevron-down" : "mdi:chevron-right")),
        h("span", { class: "label" }, h("span", { class: "area-name" }, area.name),
          hidden ? h("small", {}, this.t("hidden")) : null),
        h("span", { class: "tools" },
          h("button", { class: "tool up", title: this.t("up"), "aria-label": this.t("up"), disabled: index === 0,
            onclick: () => this._patch(movePatch(this._data.areas, this._data.settings, area.id, -1)) }, icon("mdi:arrow-up")),
          h("button", { class: "tool down", title: this.t("down"), "aria-label": this.t("down"), disabled: index === count - 1,
            onclick: () => this._patch(movePatch(this._data.areas, this._data.settings, area.id, 1)) }, icon("mdi:arrow-down")),
          this._switch("visible", s.visible, this.t("visible"), (on) => ({ areas: { [area.id]: { visible: on } } }), false,
            `visible:${area.id}`))),
      h("div", { class: "body", hidden: !open },
        this._views(area, s), this._player(area, s), this._scenes(area, s), this._actionsGroup(area.id)));
  }

  _switch(cls, on, label, patchOf, disabled = false, focus = cls) {
    return h("button", { class: `switch ${cls}`, role: "switch", "aria-checked": String(on), "aria-label": label, title: label,
      dataset: { focus },
      disabled, onclick: () => this._patch(patchOf(!on)) }, h("i"));
  }

  _views(area, s) {
    return h("div", { class: "views" }, h("h3", {}, this.t("views")),
      VIEWS.map((view) => h("div", { class: "row sub" },
        h("span", { class: "label" }, this.t(`view_${view}`), area.has?.[view] ? null : h("small", {}, this.t("view_missing"))),
        h("button", { class: "switch view", role: "switch", dataset: { view, focus: `view:${area.id}:${view}` }, "aria-checked": String(s.views.includes(view)),
          "aria-label": this.t(`view_${view}`),
          onclick: () => this._patch({ areas: { [area.id]: { views: viewsWith(s.views, view, !s.views.includes(view)) } } }) },
        h("i")))),
      s.views.length ? null : h("p", { class: "hint views-empty" }, this.t("views_empty")));
  }

  _player(area, s) {
    const players = this._data.players || [];
    const select = h("select", { class: "player", "aria-label": this.t("player"), dataset: { focus: `player:${area.id}` },
      onchange: (ev) => this._patch({ areas: { [area.id]: { media_player: ev.target.value || null } } }) },
    h("option", { value: "" }, this.t("player_default")),
    players.map((id) => h("option", { value: id }, this.name(id))),
    s.media_player && !players.includes(s.media_player)
      ? h("option", { value: s.media_player }, this.t("player_gone", { name: this.name(s.media_player) })) : null);
    select.value = s.media_player || "";
    return h("label", { class: "row sub" },
      h("span", { class: "label" }, this.t("player"), h("small", {}, this.t("player_hint"))), select);
  }

  _scenes(area, s) {
    const available = this._data.scenes?.[area.id] || [];
    const box = h("div", { class: "scenes" }, h("h3", {}, this.t("scenes")));
    if (!available.length && !s.scenes?.length) {
      box.append(h("p", { class: "hint" }, this.t("no_scenes")));
      return box;
    }
    box.append(h("p", { class: "hint" }, s.scenes == null ? this.t("scenes_default") : this.t("scenes_hint", { max: MAX_SCENES })));
    const rows = sceneRows(available, s.scenes);
    const chosen = rows.filter((r) => r.on);
    const send = (scenes) => this._patch({ areas: { [area.id]: { scenes } } });
    rows.forEach((row) => {
      const at = chosen.indexOf(row);
      box.append(h("div", { class: `row sub scene${row.gone ? " gone" : ""}`, dataset: { scene: row.id } },
        h("span", { class: "label scene-name" }, row.gone ? this.t("scene_gone", { name: row.label }) : row.label),
        h("span", { class: "tools" },
          h("button", { class: "tool up", "aria-label": this.t("up"), title: this.t("up"), disabled: !row.on || at === 0,
            onclick: () => send(movedScene(available, s.scenes, row.id, -1)) }, icon("mdi:arrow-up")),
          h("button", { class: "tool down", "aria-label": this.t("down"), title: this.t("down"), disabled: !row.on || at === chosen.length - 1,
            onclick: () => send(movedScene(available, s.scenes, row.id, 1)) }, icon("mdi:arrow-down")),
          h("button", { class: "switch pick", role: "switch", "aria-checked": String(row.on), "aria-label": row.label,
            disabled: !row.on && chosen.length >= MAX_SCENES,
            onclick: () => send(toggledScenes(available, s.scenes, row.id)) }, h("i")))));
    });
    if (s.scenes != null) {
      box.append(h("button", { class: "linkish scenes-all", onclick: () => send(null) }, this.t("scenes_all")));
    }
    return box;
  }

  // --- quick actions: `list` is "home" (the apartment's) or an area id ---

  _actionsGroup(list) {
    const home = list === "home";
    // Read at each event, not at render: a text field's change does not re-render (focus stays).
    const current = () => (home ? this._data.settings.home_actions : areaSettings(this._data.settings, list).actions) || [];
    const actions = current();
    const send = (next, options) => this._patch(actionsPatch(list, next), options);
    const change = (i, fields, options) => send(current().map((a, j) => (j === i ? { ...a, ...fields } : a)), options);
    const key = (what, i) => `${what}:${list}:${i}`;
    const box = h(home ? "section" : "div", { class: `actions${home ? " group" : ""}`, dataset: { list } },
      h(home ? "h2" : "h3", {}, this.t(home ? "home_actions" : "actions")),
      h("p", { class: "hint" }, this.t(home ? "home_actions_hint" : "room_actions_hint")));
    if (!actions.length) box.append(h("p", { class: "hint muted" }, this.t("no_actions")));
    // The store keeps the icon and the model carries it, but the firmware draws none yet.
    else box.append(h("p", { class: "hint icon-note" }, this.t("action_icon_note")));
    actions.forEach((action, i) => {
      const preview = icon(action.icon || DEFAULT_ICON);
      const label = (ev) => {
        const text = ev.target.value.trim() || this.name(action.entity_id);
        if (!ev.target.value.trim()) ev.target.value = text;
        change(i, { label: text }, { render: false });
      };
      const iconOf = (ev) => {
        const name = ev.target.value.trim() || null;
        preview.setAttribute("icon", name || DEFAULT_ICON);
        change(i, { icon: name }, { render: false });
      };
      const gone = this.missing(action.entity_id);
      box.append(h("div", { class: `action${gone ? " gone" : ""}`, dataset: { index: String(i), entity: action.entity_id } },
        preview,
        gone ? h("small", { class: "not-found" }, this.t("not_found", { name: action.entity_id })) : null,
        h("input", { class: "label", type: "text", value: action.label ?? "", maxlength: String(MAX_LABEL),
          "aria-label": this.t("action_label"), placeholder: this.t("action_label"), dataset: { focus: key("label", i) },
          onchange: label }),
        h("input", { class: "icon", type: "text", value: action.icon ?? "", "aria-label": this.t("action_icon"),
          placeholder: this.t("action_icon"), dataset: { focus: key("icon", i) }, onchange: iconOf }),
        h("span", { class: "confirm-row" },
          h("button", { class: "switch confirm", role: "switch", "aria-checked": String(!!action.confirm),
            "aria-label": this.t("action_confirm"), title: this.t("action_confirm"), dataset: { focus: key("confirm", i) },
            onclick: () => change(i, { confirm: !current()[i]?.confirm }) }, h("i")),
          this.t("action_confirm")),
        h("span", { class: "tools" },
          h("button", { class: "tool up", "aria-label": this.t("up"), title: this.t("up"), disabled: i === 0,
            onclick: () => send(moved(current(), i, -1)) }, icon("mdi:arrow-up")),
          h("button", { class: "tool down", "aria-label": this.t("down"), title: this.t("down"), disabled: i === actions.length - 1,
            onclick: () => send(moved(current(), i, 1)) }, icon("mdi:arrow-down")),
          h("button", { class: "tool remove", "aria-label": this.t("remove"), title: this.t("remove"),
            onclick: () => send(current().filter((_, j) => j !== i)) }, icon("mdi:close")))));
    });
    if (actions.length >= MAX_ACTIONS) {
      box.append(h("p", { class: "hint" }, this.t("actions_full", { max: MAX_ACTIONS })));
    } else {
      const options = (this._data.actions_available || []).map((id) => ({ id, label: this.name(id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
      box.append(h("div", { class: "row" },
        h("select", { class: "add", "aria-label": this.t("action_add"), dataset: { focus: `add:${list}` },
          onchange: (ev) => { if (ev.target.value) send([...current(), newAction(ev.target.value, this.name(ev.target.value).slice(0, MAX_LABEL))]); } },
        h("option", { value: "" }, this.t("action_add")),
        options.map((o) => h("option", { value: o.id }, o.label)))));
    }
    return box;
  }

  // --- radar ---

  _radar() {
    const radar = { enabled: false, entity_id: null, ...(this._data.settings.radar || {}) };
    const candidates = this._data.radar_candidates || [];
    const select = h("select", { class: "radar-entity", "aria-label": this.t("radar_entity"), dataset: { focus: "radar-entity" },
      onchange: (ev) => this._patch({ radar: { entity_id: ev.target.value || null } }) },
    h("option", { value: "" }, this.t("radar_none")),
    candidates.map((id) => h("option", { value: id }, this.name(id))),
    radar.entity_id && !candidates.includes(radar.entity_id)
      ? h("option", { value: radar.entity_id }, this.missing(radar.entity_id)
        ? this.t("not_found", { name: radar.entity_id }) : this.name(radar.entity_id)) : null);
    select.value = radar.entity_id || "";
    return h("section", { class: "group radar" },
      h("h2", {}, this.t("radar")),
      h("div", { class: "row" },
        h("span", { class: "label" }, this.t("radar_enabled"), h("small", {}, this.t("radar_hint"))),
        this._switch("enabled", !!radar.enabled, this.t("radar_enabled"), (on) => ({ radar: { enabled: on } }))),
      h("label", { class: "row" },
        h("span", { class: "label" }, this.t("radar_entity"),
          radar.enabled && !radar.entity_id ? h("small", {}, this.t("radar_needs_sensor")) : null,
          this.missing(radar.entity_id) ? h("small", { class: "not-found" }, this.t("radar_not_found")) : null), select));
  }

  // --- the number entities ---

  _device() {
    const ids = numberEntities(this._hass, this._entry);
    return h("section", { class: "group device" },
      h("h2", {}, this.t("device")),
      h("p", { class: "hint" }, this.t("device_hint")),
      NUMBER_KEYS.map((key) => h("button", { class: "row number", dataset: { key }, disabled: !ids[key],
        onclick: () => this._moreInfo(ids[key]) },
      h("span", { class: "label" }, this.t(`number_${key}`)),
      h("span", { class: "value" }, this._numberText(ids[key])))));
  }

  _numberText(id) {
    const state = id ? this._hass?.states?.[id] : null;
    if (!state) return this.t("number_missing");
    const unit = state.attributes?.unit_of_measurement;
    return unit ? `${state.state} ${unit}` : String(state.state);
  }

  _updateNumbers() {
    if (this._status !== "ready") return;
    const ids = numberEntities(this._hass, this._entry);
    for (const row of this.shadowRoot.querySelectorAll(".number")) {
      const value = row.querySelector(".value");
      if (value) value.textContent = this._numberText(ids[row.dataset.key]);
    }
  }

  _moreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }
}

if (!customElements.get("knob-settings-card")) customElements.define("knob-settings-card", KnobSettingsCard);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "knob-settings-card")) {
  window.customCards.push({ type: "knob-settings-card", name: "Knob settings",
    description: "The Domosenso knob's rooms, quick actions and radar link (administrators)." });
}
