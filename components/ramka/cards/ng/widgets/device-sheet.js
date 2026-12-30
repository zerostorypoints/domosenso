// The window of a device (SPEC-105), the same from wherever it is opened: a head that says who it is and what it does, and a
// tab for each of its aspects (device-aspects.js). With one aspect there is no row of tabs, with none the head and a sentence.
//
// A machine's picture stands at the left over the whole height, beside every tab, as it moves on the page; on a phone above what is said.
// What it counts and measures is a row of numbers, each over its name.
//
// The window keeps one height: all tabs lie in one cell of a grid, the hidden ones too, so the highest gives it. It only
// grows, and a list that opens scrolls inside. It never passes the screen.
//
//   openDevice(ctx, {machine?: id, stat?, rate?, name?}, aspect?)
import { kindOf } from "./appliance-kinds.js";
import { registerSheet } from "../shell/sheets.js";
import { CHEVRON, esc } from "./base.js";
import { morph } from "./morph.js";
import { displayWord, lines, runs, shownNums } from "./appliance-data.js";
import { mountMachine } from "./appliance.js";
import { factsHtml, outline } from "./appliance-stage.js";
import { weightOf } from "./appliance-tile.js";
import { ownDayMoney } from "./cost.js";
import { isKnown } from "./room-power.js";
import { ASPECTS, deviceOf, historyPath } from "./device-aspects.js";

const TICK_MS = 15000;
const GONE = ["unavailable", "unknown"];

const CSS = `
.sheet[data-sheet^="appliance."] .card, .sheet[data-sheet^="meter."] .card { overflow: hidden; }
.sheet .card:focus { outline: none; }
.sheet .sh b { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
.sb { display: flex; flex-direction: column; margin-top: 4px; }
.dv { display: flex; flex-direction: column; min-height: 0; }
.dv > * { flex: none; }
.dv [hidden] { display: none; }
.dv-line { min-height: 1.4em; font-size: var(--t-lead); line-height: 1.4; color: var(--muted); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dv-line:empty { display: none; }
.dv-line b { font-weight: 500; color: var(--text); }
.dv-line[data-state="error"] b { color: var(--alert); }
.dv-facts { display: flex; flex-wrap: wrap; gap: 14px 30px; margin-top: 16px; font-variant-numeric: tabular-nums; }
.dv-facts b { display: block; font-size: var(--t-sheet); font-weight: 500; line-height: 1.15; letter-spacing: -.01em; white-space: nowrap; }
.dv-facts span span { display: block; margin-top: 2px; font-size: var(--t-body); line-height: 1.25; color: var(--muted); }
.sheet .card[data-pic] { --pic: 340px; position: relative; width: min(960px, calc(100% - 48px)); padding-left: calc(var(--pic) + 26px); }
.sheet .card[data-pic="slim"] { --pic: 230px; }
.dv-pic { position: absolute; left: 0; top: 0; bottom: 0; width: var(--pic); overflow: hidden; }
.dv-pic > span { position: absolute; }
.dv-pic[data-weight="work"] { background: radial-gradient(closest-side, color-mix(in srgb, var(--tungsten) 20%, transparent), transparent); }
.dv-pic[data-weight="rest"] > span { opacity: .75; }
.stage[data-form="phone"] .sheet .card[data-pic] { width: 100%; padding-left: calc(var(--pic) + 16px); }
.stage[data-form="phone"] .sheet .card[data-pic="above"] { padding-left: 16px; }
.card[data-pic="above"] .dv-pic { position: relative; width: auto; height: 190px; margin-bottom: 12px; }
.stage[data-form="phone"] .dv-facts { gap: 12px 22px; }
.dv-help { margin-top: 12px; font-size: var(--t-lead); line-height: 1.45; }
.dv-tabs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; margin-top: 16px; padding: 4px; border-radius: var(--r-ctl); background: var(--seg-track); }
.dv-tabs button { min-width: 0; min-height: var(--h-ctl); padding: 0 8px; border: 0; border-radius: calc(var(--r-ctl) - 3px); background: none; color: var(--muted); font: inherit; font-size: var(--t-ctl); overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.dv-tabs button[aria-selected="true"] { background: var(--seg-selected-bg); color: var(--seg-selected-fg); font-weight: 600; }
.dv .dv-panels { flex: 0 1 auto; min-height: 0; margin-top: 18px; overflow: hidden auto; scrollbar-width: none; }
/* A phone: the whole window scrolls, or only a strip of the panel is left beside its tabs. */
.stage[data-form="phone"] .sheet:is([data-sheet^="appliance."], [data-sheet^="meter."]) .card { overflow: hidden auto; }
.stage[data-form="phone"] :is(.sb, .dv) { flex: none; }
.stage[data-form="phone"] .dv .dv-panels { overflow: visible; }
.dv-grid { display: grid; grid-template-columns: minmax(0, 1fr); }
.dv-grid > div { grid-area: 1 / 1; min-width: 0; }
.dv-grid > [inert] { visibility: hidden; }
.dv-foot { display: flex; justify-content: flex-end; margin-top: 6px; }
.dv-foot button { display: flex; align-items: center; gap: 6px; min-height: var(--h-ctl); padding: 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: var(--t-body); cursor: pointer; }
.dv-foot svg { width: 16px; height: 16px; }
.dv :is(.dv-tabs, .dv-foot) button:focus-visible { outline: 2px solid var(--tungsten); outline-offset: 2px; }
`;

// A dialog has the keyboard to itself while it is open: Escape closes it, Tab stays in it. Returns what ends that.
export function keepKeyboard(card, root, label) {
  if (!card) return () => {};
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); card.querySelector(".x")?.click(); return; }
    if (e.key !== "Tab") return;
    const all = [...card.querySelectorAll("button, summary, a[href], input, select, textarea, [tabindex]")]
      .filter((b) => !b.disabled && !b.closest("[inert], [hidden], details:not([open]) > :not(summary)") && b.tabIndex >= 0), here = root.activeElement;
    const to = e.shiftKey ? (here === all[0] || here === card ? all.at(-1) : null) : here === all.at(-1) ? all[0] : null;
    if (to) { e.preventDefault(); to.focus(); }
  };
  card.tabIndex = -1;
  card.setAttribute("aria-label", label);
  card.addEventListener("keydown", onKey);
  card.focus({ preventScroll: true });
  return () => card.removeEventListener("keydown", onKey);
}

// What has the focus, also inside the cards of other components.
function focused(root) {
  let el = root.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el ?? null;
}

// What a device does, first the word that matters: "Rinsing · door closed". Its numbers stand under it.
function lineOf(ctx, d) {
  if (d.gone) return [ctx.t("ng.device.gone")];
  if (!d.machine) return [d.stat, d.rate].filter((id) => id && ctx.hass.states[id]).every((id) => GONE.includes(ctx.hass.states[id].state)) ? [ctx.t("ng.appliances.state.offline")] : [];
  const m = d.machine, s = lines(ctx, m, new Date(), { paid: false }), lost = m.contact === false && m.state !== "offline" ? s.small.at(-1) : "";
  if (m.climate) return [s.status];
  if (!runs(m)) return [s.status, m.door && m.state !== "offline" ? ctx.t(`ng.appliances.door.${m.door}`) : "", m.area_name].filter(Boolean);
  // While a time is counted `big` is that time; a phase without one stands there itself.
  const first = s.phase || (m.state === "running" && !m.ends && m.phase ? s.big : s.status);
  const counted = s.nums.some(([, v]) => v === s.big);
  return [...new Set([first, counted ? "" : s.big, lost, m.door && m.state !== "offline" ? ctx.t(`ng.appliances.door.${m.door}`) : ""])].filter(Boolean);
}

// Its numbers: what of its run or its air matters, then what it draws and has cost; what an hour costs is said where it is explained, among
// the energy. [{value, label}]
function numbersOf(ctx, d) {
  const m = d.machine;
  if (!m || d.gone || m.state === "offline") return [];
  const s = lines(ctx, m, new Date()), day = ownDayMoney(ctx, m);
  return [...shownNums(s.nums), ...(isKnown(s.power) ? [["power", s.power]] : []), ...(day ? [["day", day]] : [])]
    .map(([k, value]) => ({ value, label: ctx.t(`ng.appliances.fact.${k}`) }));
}

// False where there is no such device, for the caller to do what it did before.
export function openDevice(ctx, ref, aspect = null) {
  // A page may hold a context older than what Home Assistant says now.
  const now = { ...ctx, hass: ctx.latest?.() ?? ctx.hass }, first = deviceOf(now, ref);
  if (!first) return false;
  registerSheet(first.key, { title: () => first.name, mount: (host, c) => mount(host, c, ref, aspect, first) });
  ctx.openSheet(first.key);
  return true;
}

function mount(host, ctx, ref, wanted, first) {
  host.innerHTML = `<style>${CSS}</style><div class="dv"><div class="dv-line"></div><div class="dv-facts"></div><div class="dv-help"></div><div class="dv-tabs" role="tablist"></div><div class="dv-panels"><div class="dv-grid"></div></div>`
    + `<div class="dv-foot"><button type="button"><span></span>${CHEVRON}</button></div></div>`;
  const $ = (s) => host.querySelector(s), line = $(".dv-line"), tabs = $(".dv-tabs"), box = $(".dv-panels"), grid = $(".dv-grid"), foot = $(".dv-foot");
  const root = host.getRootNode(), card = host.closest(".card"), from = focused(root), parts = new Map();      // aspect id -> {aspect, el, handle}
  let device = deviceOf(ctx, ref) ?? first, shown = null, dead = false, seen = { width: 0, height: 0 };

  // The picture as on the page. It is not said again: the words beside it tell all of it.
  const pic = device.machine && card ? document.createElement("div") : null, frame = document.createElement("span"), MARGIN = .84;
  const live = () => ({ machine: device.machine, word: displayWord(ctx, device.machine), motion: ctx.settings?.appliances_motion ?? "full", size: "page", asleep: false });
  const above = () => card.closest(".stage")?.dataset.form === "phone" && ctx.size?.w < 561;
  let picture = null;
  if (pic) {
    pic.className = "dv-pic"; pic.append(frame); pic.setAttribute("aria-hidden", "true");
    if (above()) host.prepend(pic); else card.prepend(pic);
    picture = mountMachine(frame, live());
  }
  function drawPicture() {
    if (!pic) return;
    card.dataset.pic = above() ? "above" : ctx.size?.w < 1000 ? "slim" : "wide";
    pic.dataset.weight = weightOf(device.machine);
    picture.update(live());
    // What is seen of the frame (8 : 10) fills the place, by its width or its height.
    const [fw, fh] = outline(device.machine), w = Math.min(pic.clientWidth * MARGIN / fw, pic.clientHeight * MARGIN / fh * .8);
    Object.assign(frame.style, { width: `${w.toFixed(1)}px`, height: `${(w / .8).toFixed(1)}px`, left: `${((pic.clientWidth - w) / 2).toFixed(1)}px`, top: `${((pic.clientHeight - w / .8) / 2).toFixed(1)}px` });
  }

  function fit() {
    if (dead) return;
    drawPicture();
    const width = box.clientWidth, all = [...parts.values()].map((p) => p.handle);
    if (width !== seen.width) { seen = { width, height: 0 }; box.style.height = ""; }
    if (!all.some((h) => h.open)) seen.height = Math.max(seen.height, grid.offsetHeight, ...all.map((h) => h.floor ?? 0));
    box.style.height = seen.height ? `${seen.height}px` : "";
  }

  function show(id, focus = false) {
    if (shown !== id) parts.get(shown)?.handle.hide?.();
    shown = id;
    for (const [key, { el }] of parts) el.toggleAttribute("inert", key !== shown);
    box.scrollTop = 0;
    drawTabs();
    if (focus) tabs.querySelector(`[data-tab="${id}"]`)?.focus({ preventScroll: true });
  }
  function drawTabs() {
    tabs.hidden = parts.size < 2;
    morph(tabs, parts.size < 2 ? "" : [...parts.keys()].map((id) => `<button type="button" role="tab" id="dv-tab-${id}" data-tab="${id}" aria-controls="dv-${id}" aria-selected="${id === shown}" tabindex="${id === shown ? 0 : -1}">${esc(ctx.t(`ng.device.tab.${id}`))}</button>`).join(""));
    foot.hidden = !entities().length;
    foot.querySelector("span").textContent = ctx.t("ng.device.charts");
  }
  const entities = () => (shown && parts.has(shown) ? [...new Set(parts.get(shown).aspect.entities(ctx, device).filter((id) => ctx.hass.states[id]))] : []);

  function draw() {
    // A device that is taken out of the home while its window is open stays as it was, out of reach.
    const now = deviceOf(ctx, ref);
    device = now ?? { ...device, gone: true, machine: device.machine && { ...device.machine, state: "offline" } };
    const [first = "", ...rest] = lineOf(ctx, device), html = first && `<b>${esc(first)}</b>${rest.map((s) => ` · ${esc(s)}`).join("")}`;
    morph(line, html);
    line.dataset.state = device.machine?.state ?? "";
    const numbers = numbersOf(ctx, device), facts = $(".dv-facts");
    facts.hidden = !numbers.length;
    morph(facts, factsHtml(numbers));
    if (now) {
      const there = ASPECTS.filter((a) => a.there(ctx, device));
      for (const [id, p] of parts) if (!there.includes(p.aspect)) { p.handle.destroy(); p.el.remove(); parts.delete(id); }
      for (const aspect of there) {
        if (parts.has(aspect.id)) continue;
        const el = document.createElement("div");
        el.dataset.panel = aspect.id; el.id = `dv-${aspect.id}`;
        el.setAttribute("role", "tabpanel"); el.setAttribute("aria-labelledby", `dv-tab-${aspect.id}`);
        grid.append(el);
        parts.set(aspect.id, { aspect, el, handle: aspect.mount(el, ctx, () => device, { onOpen: fit }) });
      }
      const order = ASPECTS.map((a) => a.id), sorted = [...parts].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
      parts.clear();
      for (const [id, p] of sorted) parts.set(id, p);
    }
    for (const p of parts.values()) p.handle.update(ctx);
    const next = parts.has(wanted) ? wanted : parts.has(shown) ? shown : parts.keys().next().value ?? null;
    if (parts.has(wanted)) wanted = null;
    if (next !== shown) show(next); else { for (const [key, { el }] of parts) el.toggleAttribute("inert", key !== shown); drawTabs(); }
    const m = device.machine, help = $(".dv-help"), says = m && !device.gone && (m.state === "no_data" || (!parts.has("control") && runs(m) && ["off", "done", "error", "offline"].includes(m.state) && !(["off", "done"].includes(m.state) && kindOf(m).finished))) ? ctx.t(`ng.appliances.sheet.help.${m.state === "no_data" && m.readings.power ? "no_data_power" : m.state === "done" && kindOf(m).lift ? "done_print" : m.state}`) : "";
    help.hidden = !says; help.textContent = says;
    fit();
  }

  tabs.addEventListener("click", (e) => { const id = e.target.closest?.("[data-tab]")?.dataset.tab; if (id) { wanted = null; show(id); } });
  tabs.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], ids = [...parts.keys()];
    if (!step) return;
    e.preventDefault();
    wanted = null;
    show(ids[(ids.indexOf(shown) + step + ids.length) % ids.length], true);
  });
  foot.addEventListener("click", (e) => {
    if (!e.target.closest?.("button")) return;
    window.history.pushState(null, "", historyPath(entities()));
    window.dispatchEvent(new window.CustomEvent("location-changed", { detail: { replace: false } }));
  });
  grid.addEventListener("click", (e) => {
    const entityId = e.target.closest?.("[data-entity]")?.dataset.entity;
    if (entityId) host.dispatchEvent(new window.CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } }));
  });
  const release = keepKeyboard(card, root, device.name);
  // In the next frame: a size changed while sizes are being told is an error of the page in Chrome.
  const sizes = typeof ResizeObserver === "function" ? new ResizeObserver(() => requestAnimationFrame(fit)) : null;
  sizes?.observe(grid); sizes?.observe(box); if (pic) sizes?.observe(pic);
  draw();
  const stops = ASPECTS.map((a) => a.ready?.(() => { if (!dead) draw(); }));
  const timer = setInterval(draw, TICK_MS);
  return {
    update(c) { ctx = c; draw(); },
    destroy() {
      dead = true;
      clearInterval(timer);
      sizes?.disconnect();
      stops.forEach((stop) => stop?.());
      const id = device.machine?.id;
      for (const p of parts.values()) p.handle.destroy();
      picture?.destroy(); pic?.remove();
      release();
      // Back to the machine, wherever it stands by now, else to what opened the window.
      const own = id ? [...(root.querySelectorAll?.("[data-machine]") ?? [])].find((el) => el.dataset.machine === id) : null;
      const back = own ?? (from?.isConnected ? from : null);
      back?.focus?.({ preventScroll: true });
      host.replaceChildren();
    },
    get entities() { return [device.machine?.entity, device.stat, device.rate, device.voltage, device.current, ...device.others.map((o) => o.entity), ...[...parts.values()].flatMap((p) => p.handle.entities ?? [])].filter(Boolean); },
  };
}
