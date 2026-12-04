import { formatDate } from "./i18n.js";
import {
  dishwasherCycleAction, dishwasherPeople, liveDishwasherMeasurements, pendingDishwasherCycles, readDishwasherMeasurements,
} from "./dishwasher-data.js";

const PAGES = ["cycle", "history", "stats"];
const MEASUREMENTS = ["duration", "water", "energy", "phase"];
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
const IDLE_MS = 45_000;
const HOLD_REFRESH_MS = 15_000;
let rotation = Promise.resolve();

const MARKUP = `
  <style>
    dialog { position: fixed; inset: 0; box-sizing: border-box; width: 100%; height: 100%; max-width: none;
      max-height: none; margin: 0; padding: clamp(14px, 3vw, 30px); border: 0;
      overscroll-behavior: contain; color: var(--primary-text-color, #182334);
      background: var(--primary-background-color, #eef2f7); font: 17px/1.4 system-ui, sans-serif; }
    dialog::backdrop { background: var(--primary-background-color, #151515); }
    * { box-sizing: border-box; }
    header, .row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
    header { justify-content: flex-start; margin-block-end: 14px; }
    h2, h3, p, dl, dd, ol, ul { margin: 0; }
    h2 { font-size: clamp(22px, 4vw, 36px); }
    h3 { font-size: clamp(19px, 3vw, 29px); }
    button { color: inherit; background: var(--card-background-color, #fff); font: inherit;
      padding: 10px 14px; min-height: 48px; border-radius: 12px; border: 1px solid var(--divider-color, #ccc);
      cursor: pointer; touch-action: manipulation; }
    button:focus-visible { outline: 3px solid var(--primary-color, #1769a4); outline-offset: 3px; }
    button.primary { background: #175395; color: #fff; border-color: transparent; }
    button:disabled { opacity: .55; cursor: default; }
    nav, .choices { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    nav { margin-block-end: 14px; }
    nav button { padding-inline: 4px; }
    nav button[aria-pressed="true"] { border-color: var(--primary-color, #1769a4); font-weight: 700; }
    .panel { display: grid; gap: 16px; background: var(--card-background-color, #fff);
      padding: clamp(14px, 3vw, 24px); border: 1px solid var(--divider-color, #ccc); border-radius: 18px; }
    .choices { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .choices button { min-height: 64px; font-size: clamp(17px, 2.5vw, 25px); font-weight: 700; overflow-wrap: anywhere; }
    .muted { font-size: 15px; color: var(--secondary-text-color, #526074); }
    .notice { margin-block-start: 12px; }
    .brief { padding-block-start: 12px; border-top: 1px solid var(--divider-color, #ccc); }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 9px; }
    .metrics > div { border-radius: 10px; padding: 10px; background: var(--secondary-background-color, #eef2f7); }
    .metrics dd { font-weight: 700; }
    ul, ol { padding: 0; list-style: none; }
    .history li, .stats li { padding: 12px 0; border-top: 1px solid var(--divider-color, #ccc); }
    .history li:first-child, .stats li:first-child { border-top: 0; }
    .history button { min-height: 52px; }
    .steps { display: flex; gap: 12px; }
    .steps li { border-inline-start: 3px solid var(--primary-color, #1769a4); padding-inline-start: 9px; }
    .steps li + li { margin-inline-start: 12px; }
    .bar { height: 9px; overflow: hidden; border-radius: 12px; margin-block-start: 7px;
      background: var(--secondary-background-color, #eef2f7); }
    .bar span { height: 100%; display: block; background: var(--primary-color, #1769a4); border-radius: inherit; }
    @media (max-width: 520px) { .choices { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  </style>
  <dialog aria-labelledby="dishwasher-title">
    <header><button class="close" type="button" autofocus></button><h2 id="dishwasher-title"></h2></header>
    <nav></nav><main></main><p class="notice" role="status" hidden></p>
  </dialog>`;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, click, className) {
  const node = element("button", text, className);
  node.type = "button";
  node.addEventListener("click", click);
  return node;
}

export function openDishwasher({ getHass, config, lang, t, trigger, rotationHold, initial, load, onClose }) {
  const host = document.createElement("div");
  for (const name of ["data-own-tap", "data-own-swipe", "data-ramka-dishwasher"]) host.setAttribute(name, "");
  const theme = getComputedStyle(trigger);
  for (const name of ["--primary-text-color", "--secondary-text-color", "--primary-color",
    "--primary-background-color", "--secondary-background-color", "--card-background-color", "--divider-color"]) {
    const value = theme.getPropertyValue(name);
    if (value) host.style.setProperty(name, value);
  }
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = MARKUP;
  const get = (selector) => root.querySelector(selector);
  const dialog = get("dialog");
  const main = get("main");
  const notice = get(".notice");
  const label = (key, vars) => t(lang ? { language: lang } : getHass(), `card.dishwasher.${key}`, vars);
  const nameOf = (id) => getHass().states[id]?.attributes?.friendly_name ?? id;
  const date = (value) => formatDate(lang ? { language: lang } : getHass(), new Date(value), {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    timeZone: getHass().locale?.time_zone === "server" ? getHass().config?.time_zone : undefined,
  });
  let snapshot = initial;
  let page = "cycle";
  let selected = null;
  let choosing = false;
  let sending = false;
  let closed = false;
  let idle;
  let lastHold;
  let lastReading = 0;
  let readings = {};
  let firstScreen = true;

  const close = (restore = true) => {
    if (closed) return;
    closed = true;
    clearTimeout(idle);
    if (lastHold && rotationHold?.timer) {
      rotation = rotation.then(() => getHass().callService("timer", "cancel", {entity_id: rotationHold.timer})).catch(() => {});
    }
    window.removeEventListener("location-changed", navigation);
    window.removeEventListener("popstate", navigation);
    if (dialog.open) dialog.close?.();
    host.remove();
    onClose();
    if (restore && trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  const navigation = () => close(false);
  const renew = () => {
    clearTimeout(idle);
    idle = setTimeout(close, IDLE_MS);
    if (!rotationHold?.start || Date.now() - (lastHold ?? 0) < HOLD_REFRESH_MS) return;
    lastHold = Date.now();
    rotation = rotation.then(() => {
      if (!closed) return getHass().callService("script", rotationHold.start.replace(/^script\./, ""));
    }).catch(() => {});
  };
  const announce = (text) => {
    notice.hidden = !text;
    notice.textContent = text || "";
  };
  const tabs = PAGES.map((name) => button(label(name), () => {
    if (sending) return;
    firstScreen = false;
    announce();
    page = name;
    if (name === "cycle") {
      const pending = pendingDishwasherCycles(getHass(), config, snapshot?.cycles ?? []);
      if (snapshot) show(pending.current ?? snapshot.cycles[0], Boolean(pending.current));
      else render();
    } else {
      selected = null;
      lastReading += 1;
      render();
    }
  }));
  get("h2").textContent = label("title");
  get("nav").setAttribute("aria-label", label("title"));
  get("nav").append(...tabs);
  get(".close").textContent = label("close");
  get(".close").addEventListener("click", () => close());
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  for (const event of ["pointerdown", "keydown", "click"]) dialog.addEventListener(event, renew);

  function valueLabel(key, value) {
    const state = getHass().states[config[key]];
    return state && getHass().formatEntityState && (key === "program" || key === "phase")
      ? getHass().formatEntityState({ ...state, state: value }) : value;
  }

  function cycleHeading(cycle) {
    return [readings.program && valueLabel("program", readings.program), date(cycle.finished_timestamp)]
      .filter(Boolean).join(" · ");
  }

  function show(cycle, choose) {
    const sameCycle = cycle && selected?.finished_timestamp === cycle.finished_timestamp;
    selected = cycle ?? null;
    choosing = choose && Boolean(selected);
    page = "cycle";
    if (sameCycle) { render(); return; }
    readings = selected ? liveDishwasherMeasurements(getHass(), config, selected) : {};
    const request = ++lastReading;
    render();
    if (!selected) return;
    readDishwasherMeasurements(getHass(), config, selected).then((values) => {
      if (closed || request !== lastReading) return;
      readings = { ...readings, ...values };
      updateMeasurements();
    }).catch(() => {});
  }

  function updateMeasurements() {
    const heading = main.querySelector("[data-cycle-heading]");
    if (heading && selected) heading.textContent = choosing ? cycleHeading(selected) :
      readings.program ? valueLabel("program", readings.program) : label("cycle");
    const compact = main.querySelector("[data-measure-summary]");
    if (compact) compact.textContent = MEASUREMENTS.slice(0, 3).map((key) => readings[key]).filter(Boolean).join(" · ");
    const metrics = main.querySelector(".metrics");
    if (!metrics) return;
    const fields = MEASUREMENTS.filter((key) => readings[key] && (key !== "phase" ||
      !["finished", "program_ended", label("finished")].includes(valueLabel(key, readings[key])))).map((key) => {
      const line = element("div");
      line.append(element("dt", label(key), "muted"), element("dd", valueLabel(key, readings[key])));
      return line;
    });
    metrics.replaceChildren(...fields);
    metrics.hidden = !fields.length;
  }

  function cycleView(panel) {
    if (!selected) {
      panel.append(element("p", label("no_cycles")));
      return;
    }
    if (choosing) {
      const title = element("h3", label("who"));
      title.id = "dishwasher-claim-title";
      const choices = element("div", null, "choices");
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-labelledby", title.id);
      const eligible = dishwasherPeople(getHass(), snapshot.entry);
      for (const person of eligible) {
        const choice = button(person.name, () => claim(person.id), "primary");
        choice.disabled = sending;
        choices.append(choice);
      }
      panel.append(title, eligible.length ? choices : element("p", label("no_people"), "muted"));
      const brief = element("div", null, "row brief");
      const heading = element("div");
      const titleLine = element("strong");
      titleLine.dataset.cycleHeading = "";
      const summary = element("p", null, "muted");
      summary.dataset.measureSummary = "";
      heading.append(titleLine, summary);
      brief.append(heading, button(label("details"), () => { firstScreen = false; choosing = false; render(); }));
      panel.append(brief);
      return;
    }
    const heading = element("h3");
    heading.dataset.cycleHeading = "";
    const steps = element("ol", null, "steps");
    const finish = element("li");
    finish.append(element("strong", label("finished")), element("p", date(selected.finished_timestamp), "muted"));
    steps.append(finish);
    const claimers = (selected.claimers ?? []).map(nameOf);
    if (claimers.length) {
      const recorded = element("li");
      recorded.append(element("strong", label("done_by", {name: claimers.join(", ")})));
      if (selected.claimed_at) recorded.append(element("p", `${label("recorded")} · ${date(selected.claimed_at)}`, "muted"));
      steps.append(recorded);
    }
    panel.append(heading, steps, element("dl", null, "metrics"));
    if (dishwasherCycleAction(getHass(), config, selected)) {
      panel.append(button(label("who"), () => { choosing = true; render(); }, "primary"));
    }
  }

  function historyView(panel) {
    const list = element("ul", null, "history");
    for (const cycle of snapshot.cycles) {
      const row = element("li", null, "row");
      const summary = element("div");
      const claimers = (cycle.claimers ?? []).map(nameOf);
      summary.append(element("strong", date(cycle.finished_timestamp)),
        element("p", claimers.join(", ") || label("unassigned"), "muted"));
      const canClaim = Boolean(dishwasherCycleAction(getHass(), config, cycle));
      row.append(summary, button(label(canClaim ? "assign" : "details"), () => show(cycle, canClaim), canClaim ? "primary" : ""));
      list.append(row);
    }
    if (!getHass().services?.dishwasher_duty?.claim_past_cycle) {
      panel.append(element("p", label("no_history_claim"), "muted"));
    }
    panel.append(list.children.length ? list : element("p", label("no_cycles")));
  }

  function statsView(panel) {
    panel.append(element("h3", label("period")));
    const eligible = dishwasherPeople(getHass(), snapshot.entry);
    const stats = eligible.map((person) => {
      const assigned = snapshot.cycles.filter((cycle) => cycle.claimers?.includes(person.id) && cycle.claimed_at);
      const times = assigned.map((cycle) => Date.parse(cycle.claimed_at)).filter(Number.isFinite);
      return { name: person.name, count: times.filter((at) => at >= Date.now() - THIRTY_DAYS).length,
        last: times.length ? Math.max(...times) : null };
    });
    const maximum = Math.max(1, ...stats.map(({count}) => count));
    const list = element("ul", null, "stats");
    for (const person of stats) {
      const row = element("li");
      const title = element("div", null, "row");
      title.append(element("strong", person.name), element("strong", person.count));
      row.append(title);
      if (person.last != null) row.append(element("p", `${label("last_recorded")} · ${date(person.last)}`, "muted"));
      const bar = element("div", null, "bar");
      bar.setAttribute("aria-hidden", "true");
      const fill = element("span");
      fill.style.width = `${person.count / maximum * 100}%`;
      bar.append(fill);
      row.append(bar);
      list.append(row);
    }
    panel.append(stats.length ? list : element("p", label("no_people")));
  }

  function render() {
    tabs.forEach((tab, i) => {
      tab.disabled = sending || !snapshot;
      tab.setAttribute("aria-pressed", String(PAGES[i] === page));
    });
    const panel = element("section", null, "panel");
    if (!snapshot) panel.append(element("p", label("loading"), "muted"));
    else if (page === "history") historyView(panel);
    else if (page === "stats") statsView(panel);
    else cycleView(panel);
    main.replaceChildren(panel);
    updateMeasurements();
  }

  function showFirst() {
    const pending = pendingDishwasherCycles(getHass(), config, snapshot.cycles);
    if (pending.current) show(pending.current, true);
    else if (pending.older.length === 1) show(pending.older[0], true);
    else if (pending.older.length > 1) { page = "history"; render(); }
    else show(snapshot.cycles[0], false);
  }

  async function claim(person) {
    if (sending || !selected) return;
    firstScreen = false;
    const target = selected;
    const action = dishwasherCycleAction(getHass(), config, target);
    if (!action) {
      announce(label("changed"));
      return;
    }
    sending = true;
    announce();
    render();
    const data = { person, config_entry_id: snapshot.entry.id };
    if (action === "claim_past_cycle") data.cycle_id = target.cycle_id;
    try {
      await getHass().callService("dishwasher_duty", action, data, undefined, false);
    } catch {
      if (!closed) {
        sending = false;
        render();
        announce(label("claim_error"));
      }
      return;
    }
    if (closed) return;
    sending = false;
    show({ ...target, claimers: [person] }, false);
    tabs[0].focus();
    try {
      const fresh = await load();
      if (closed) return;
      snapshot = fresh;
      const saved = fresh.cycles.find((cycle) => cycle.finished_timestamp === target.finished_timestamp);
      if (page === "cycle" && selected?.finished_timestamp === target.finished_timestamp && saved?.claimers?.length) {
        selected = saved;
        render();
      }
    } catch {
      // The write already succeeded. Retain its confirmation until the next read.
    }
  }

  window.addEventListener("location-changed", navigation);
  window.addEventListener("popstate", navigation);
  document.body.append(host);
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute("open", "");
  renew();
  if (initial) showFirst();
  else render();
  load().then((fresh) => {
    if (closed || !firstScreen) return;
    snapshot = fresh;
    showFirst();
  }).catch(() => {
    if (closed || snapshot) return;
    main.replaceChildren(element("p", label("load_error"), "panel"));
  });
  return { close };
}
