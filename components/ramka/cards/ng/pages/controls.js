// Controls shows the devices and actions enabled for this screen.
// The optional Plan is hosted by Home Assistant and handles its own gestures.
import { mountMachine, tilesOf, entitiesOf } from "./status.js";
import { registerPage } from "../shell/pages.js";
import { shownDevices } from "../widgets/base.js";
import { mountHosted } from "../shell/hosted.js";
import { fullScreen } from "../shell/zoom.js";

const CSS = `
.ctl { height: 100%; min-height: 0; }
.ctrl { display: grid; gap: var(--gap); height: 100%; min-height: 0; }
.ctrl > * { min-width: 0; min-height: 0; }
.ctrl .stack, .ctrl .rcol { display:flex; flex-direction:column; gap:var(--gap); overflow:auto; }
.ctrl .stack > [data-widget] { flex:1; min-height:284px; }
.ctrl [data-machine] { box-sizing:border-box; flex:1 0 108px; min-height:0; line-height:1.18; display:flex; flex-direction:column; justify-content:center; gap:4px;
  background:var(--card-bg); color:var(--text); font:inherit; text-align:left; padding:10px 16px; cursor:pointer;
  border:0; border-radius:var(--r-grid); box-shadow:var(--shadow-card); }
.ctrl [data-machine] span { display:flex; gap:8px; align-items:center; font-size:var(--t-body); }
.ctrl [data-machine] svg { width:20px; height:20px; color:var(--tungsten); }
.ctrl [data-machine] svg:last-child { margin-left:auto; color:var(--muted); }
.ctrl [data-machine] strong { font-size:var(--v-xs); font-weight:500; }
.ctrl [data-machine] small { font-size:var(--t-sub); color:var(--muted); }
.ctrl [data-machine] progress { width:100%; height:6px; accent-color:var(--tungsten); }
.ctrl [data-machine]:disabled { opacity:.6; cursor:default; }
.ctrl [data-widget=timers] { flex:none; min-height:52px; }
.ctrl > [data-area="player"] { grid-area: player; }
.ctrl > [data-area="lights"] { grid-area: lights; }
.ctrl > .rcol { grid-area: side; gap:10px; }
/* Chrome and the HA toolbar can leave just 442px for the Controls grid. */
@media (max-height: 660px) and (orientation: landscape) {
  .ctrl .stack, .ctrl .rcol { gap: 8px; }
  .ctrl .stack > [data-widget][compact] { min-height: 202px; }
  .ctrl [data-machine] { flex-basis: 98px; padding: 8px 14px; gap: 3px; line-height:1.15; }
  .ctrl [data-machine] progress { flex-shrink:0; }
}
.plan { position: relative; height: 100%; min-height: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); padding: 14px; overflow: hidden; display: flex; flex-direction: column; }
.plan > :not(.zm-open) { flex: 1; min-height: 0; }
.plan .hosted-empty { flex: none; margin: auto; font-size: var(--t-body); color: var(--muted); }
.ctrl[hidden], .plan[hidden] { display: none; }
`;

// The grid of the Switches view for the cards present: player 318 px, lights the rest, the side
// column 292 px (the rest when there are no lights). Portrait: player and side column on top, lights under.
export function switchesGrid(has, orient) {
  if (orient === "phone") return { columns: "", rows: "", areas: [] };      // one column (shell/phone.js)
  if (orient === "portrait") {
    const top = ["player", "side"].filter((a) => has.has(a));
    if (!has.has("lights")) return { columns: top.map(() => "minmax(0, 1fr)").join(" "), rows: "1fr", areas: [top.join(" ")] };
    if (!top.length) return { columns: "minmax(0, 1fr)", rows: "1fr", areas: ["lights"] };
    return { columns: top.map(() => "minmax(0, 1fr)").join(" "), rows: "auto minmax(0, 1fr)", areas: [top.join(" "), top.map(() => "lights").join(" ")] };
  }
  const cols = ["player", "lights", "side"].filter((a) => has.has(a));
  const width = { player: "318px", lights: "minmax(0, 1fr)", side: "292px" };
  const columns = cols.map((a, i) => (!has.has("lights") && i === cols.length - 1 ? "minmax(0, 1fr)" : width[a]));
  return { columns: columns.join(" "), rows: "minmax(0, 1fr)", areas: [cols.join(" ")] };
}


const hasPlan = (config) => !!config?.floorplan?.config?.type;

// What the Switches view shows now: the shown player, lights and covers, the actions and timers.
function present(ctx) {
  const c = ctx.config ?? {};
  const player = c.media?.player && shownDevices(ctx, [{ entity: c.media.player }]).length ? c.media.player : null;
  const lights = shownDevices(ctx, c.lights);
  const covers = shownDevices(ctx, c.covers);
  const machines = shownDevices(ctx, tilesOf(c).filter(t => t.kind === "printer" || t.kind === "dish"))
    .sort((a,b) => a.kind.localeCompare(b.kind));
  const actions = shownDevices(ctx, c.actions).filter(a => a.service);
  return { player, lights, covers, machines, actions, timers: shownDevices(ctx, c.timers) };
}

// The mounted page, for the page-level `step` the app calls on a swipe.
let LIVE = null;

export const CONTROLS = {
  available: (ctx) => Object.values(present(ctx)).some(items => items?.length),
  title: (ctx) => ctx.t("ng.rail.controls"),
  sentence: (ctx) => ctx.t("ng.controls.sentence"),
  switch: (ctx) => (hasPlan(ctx.config)
    ? [{ sub: "switches", label: ctx.t("ng.controls.switches") }, { sub: "plan", label: ctx.t("ng.controls.plan") }] : null),
  views: (ctx) => (hasPlan(ctx.config) ? 2 : 1),
  step(dir) { LIVE?.step(dir); },
  // How long the plan waits for floorplan-card's element before it says the card is not installed.
  planWaitMs: 3000,

  mount(host, ctx, { widget }) {
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = "ctl";
    const sw = document.createElement("div");
    sw.className = "ctrl";
    const plan = document.createElement("div");
    plan.className = "plan";
    plan.hidden = true;
    // The hosted plan pans and zooms with its own swipes; the header switch is the way back.
    plan.dataset.ownSwipe = "";
    root.append(sw, plan);
    host.append(style, root);

    let key = null, handles = [], machines = [], hosted = null, whole = null;

    function build() {
      const p = present(ctx);
      const k = JSON.stringify([p.player, p.lights.map((d) => d.entity), p.covers.map((d) => d.entity), p.machines.map(t => t.id), p.actions, p.timers]);
      if (k === key) { for (const m of machines) m.update(ctx); return; }
      key = k;
      for (const h of handles) h.destroy();
      for (const m of machines) m.destroy();
      machines = [];
      handles = [];
      sw.replaceChildren();
      const c = ctx.config ?? {};
      const card = (area, name, opts, parent = sw) => {
        const el = document.createElement("div");
        el.dataset.area = area;
        el.dataset.widget = name;
        parent.append(el);
        handles.push(widget(name, el, opts));
      };
      if (p.player || p.machines.length) {
        const col = document.createElement("div");
        col.className = "stack";
        col.dataset.area = "player";
        sw.append(col);
        machines = p.machines.map(tile => mountMachine(col, ctx, tile));
        if (p.player) card("player", "player", { ...c.media, compact: machines.length > 0 }, col);
      }
      if (p.lights.length) card("lights", "lights", { items: c.lights.map((d) => ({ ...d, kind: "light" })), all_off: c.lights_all_off ?? true });
      if (p.covers.length || p.actions.length || p.timers.length) {
        const col = document.createElement("div");
        col.className = "rcol";
        col.dataset.area = "side";
        sw.append(col);
        if (p.covers.length) card("covers", "covers", { covers: c.covers, wind: c.wind_sensor }, col);
        if (p.actions.length) card("actions", "actions", { actions: p.actions }, col);
        if (p.timers.length) card("timers", "timers", { timers: p.timers }, col);
      }
      layout();
    }

    function layout() {
      const has = new Set([...sw.children].map((e) => e.dataset.area));
      const g = switchesGrid(has, ctx.form === "phone" ? "phone" : ctx.size?.orientation ?? "landscape");
      sw.style.gridTemplateColumns = g.columns;
      sw.style.gridTemplateRows = g.rows;
      sw.style.gridTemplateAreas = g.areas.map((r) => `"${r}"`).join(" ");
    }

    function view() {
      const onPlan = hasPlan(ctx.config) && ctx.route?.sub === "plan";
      sw.hidden = onPlan;
      plan.hidden = !onPlan;
      if (onPlan && !hosted) {
        hosted = mountHosted(plan, ctx.config.floorplan.config.type, ctx.config.floorplan.config, ctx.hass, { empty: ctx.t("ng.controls.plan_missing"), wait: CONTROLS.planWaitMs });
      }
      if (onPlan && !whole) whole = fullScreen(plan, ctx, { title: ctx.t("ng.controls.plan"), own: true,
        mount: (el) => mountHosted(el, ctx.config.floorplan.config.type, ctx.config.floorplan.config, ctx.hass, { empty: ctx.t("ng.controls.plan_missing"), wait: CONTROLS.planWaitMs }) });
      hosted?.update(ctx.hass);
      whole?.update(ctx);
    }

    function update(c) {
      ctx = c;
      build();
      layout();
      view();
    }

    const live = {
      step(dir) {
        if (!hasPlan(ctx.config)) return;
        const onPlan = ctx.route?.sub === "plan";
        if (dir > 0 && !onPlan) ctx.go({ page: "controls", sub: "plan" });
        else if (dir < 0 && onPlan) ctx.go({ page: "controls", sub: "switches" });
      },
    };
    LIVE = live;
    build();
    view();

    return {
      update,
      destroy() {
        if (LIVE === live) LIVE = null;
        for (const m of machines) m.destroy();
        hosted?.destroy();
        whole?.destroy();
        hosted = whole = null;
        host.replaceChildren();
      },
      // On the plan the hosted card gets every hass directly, so the page lists no state ids for it
      // (listing them would re-render the header and rail on every state change).
      onHass(h) { hosted?.update(h); whole?.update({ ...ctx, hass: h }); },
      // The hidden helper rebuilds the view.
      get entities() { return [ctx.config?.helpers?.hidden, ...(machines.length ? entitiesOf(ctx) : [])].filter(Boolean); },
    };
  },
};

registerPage("controls", CONTROLS);
