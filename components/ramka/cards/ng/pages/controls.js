// Controls (`controls`, v13 #p-controls): what this screen may switch, in two views.
//
// Switches: the music panel, the lights with "All lights off", and a column of blinds and awnings,
// actions and timers; only the devices the screen shows (the `hidden` helper lists those left out),
// each card absent when it has nothing. Plan: the floorplan component's card (the config's
// `floorplan.config`, its Climate and Plants layers), hosted as Home Assistant creates it; without
// the card installed, a line says so. Opening Controls, or changing the view, calls no service; a tap
// on one control calls one.
//
// The page is available only while at least one of the config's `devices` (lights, covers, the
// player) is not hidden; otherwise it is absent from the rail and the Controls entry. A swipe left or
// right in the Dashboard steps between Switches and Plan (when there is a plan).
import { registerPage } from "../shell/pages.js";
import { shownDevices } from "../widgets/base.js";
import { mountHosted } from "../shell/hosted.js";

const CSS = `
.ctl { height: 100%; min-height: 0; }
.ctrl { display: grid; gap: var(--gap); height: 100%; min-height: 0; }
.ctrl > *, .rcol > * { min-width: 0; min-height: 0; }
.ctrl > [data-area="player"] { grid-area: player; }
.ctrl > [data-area="lights"] { grid-area: lights; }
.ctrl > .rcol { grid-area: side; display: flex; flex-direction: column; gap: var(--gap); }
.plan { height: 100%; min-height: 0; border-radius: var(--r-grid); background: var(--card-bg); box-shadow: var(--shadow-card); padding: 14px; overflow: hidden; display: flex; flex-direction: column; }
.plan > * { flex: 1; min-height: 0; }
.plan .hosted-empty { flex: none; margin: auto; font-size: var(--t-body); color: var(--muted); }
.ctrl[hidden], .plan[hidden] { display: none; }
`;

// The grid of the Switches view for the cards present: player 318 px, lights the rest, the side
// column 292 px (the rest when there are no lights). Portrait: player and side column on top, lights under.
export function switchesGrid(has, orient) {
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

const devicesOf = (config) => (config?.devices ?? []).filter((d) => d?.entity);
const hasPlan = (config) => !!config?.floorplan?.config?.type;

// What the Switches view shows now: the shown player, lights and covers, the actions and timers.
function present(ctx) {
  const c = ctx.config ?? {};
  const player = c.media?.player && shownDevices(ctx, [{ entity: c.media.player }]).length ? c.media.player : null;
  const lights = shownDevices(ctx, c.lights);
  const covers = shownDevices(ctx, c.covers);
  return { player, lights, covers, actions: c.actions ?? [], timers: c.timers ?? [] };
}

// The mounted page, for the page-level `step` the app calls on a swipe.
let LIVE = null;

export const CONTROLS = {
  available: (ctx) => shownDevices(ctx, devicesOf(ctx.config)).length > 0,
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

    let key = null, handles = [], hosted = null;

    function build() {
      const p = present(ctx);
      const k = JSON.stringify([p.player, p.lights.map((d) => d.entity), p.covers.map((d) => d.entity)]);
      if (k === key) return;
      key = k;
      for (const h of handles) h.destroy();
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
      if (p.player) {
        const m = c.media;
        card("player", "player", { player: m.player, label: m.label, service_sensor: m.service_sensor, no_skip: m.no_skip, calendar: !!c.calendar?.entities?.length });
      }
      if (p.lights.length) card("lights", "lights", { items: c.lights.map((d) => ({ ...d, kind: "light" })), all_off: c.lights_all_off ?? true });
      if (p.covers.length || p.actions.length || p.timers.length) {
        const col = document.createElement("div");
        col.className = "rcol";
        col.dataset.area = "side";
        sw.append(col);
        if (p.covers.length) card("covers", "covers", { covers: c.covers }, col);
        if (p.actions.length) card("actions", "actions", { actions: p.actions }, col);
        if (p.timers.length) card("timers", "timers", { timers: p.timers }, col);
      }
      layout();
    }

    function layout() {
      const has = new Set([...sw.children].map((e) => e.dataset.area));
      const g = switchesGrid(has, ctx.size?.orientation ?? "landscape");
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
      hosted?.update(ctx.hass);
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
        hosted?.destroy();
        hosted = null;
        host.replaceChildren();
      },
      // On the plan the hosted card gets every hass directly, so the page lists no state ids for it
      // (listing them would re-render the header and rail on every state change).
      onHass(h) { hosted?.update(h); },
      // The hidden helper rebuilds the view.
      get entities() { return [ctx.config?.helpers?.hidden].filter(Boolean); },
    };
  },
};

registerPage("controls", CONTROLS);
