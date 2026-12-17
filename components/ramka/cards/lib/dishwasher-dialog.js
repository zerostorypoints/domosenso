import { formatDate } from "./i18n.js";
import {
  dishwasherCalendar, dishwasherCycleAction, dishwasherDayFormatter, dishwasherMonthlyRace, dishwasherPeople, liveDishwasherMeasurements,
  dishwasherRunCosts, pendingDishwasherCycles, resolveDishwasherCycle, readDishwasherMeasurements,
} from "./dishwasher-data.js";

const PAGES = ["cycle", "history", "stats"];
const MEASUREMENTS = ["duration", "water", "energy", "phase"];
const CELEBRATION_MS = 1_400;
const CELEBRATION_COLORS = ["#f5b82e", "#ff6297", "#64d8f5", "#77de9d", "#c798ff"];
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
    .choices button { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
    .choices .count { font-weight: 500; font-size: 1.13em; }
    .duty-heading, .duty-result { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .duty-heading { justify-content: space-between; }
    .duty-result .count { font-size: 1.35em; font-weight: 600; }
    .duty-result .pending { color: var(--primary-color, #1769a4); }
    .quiet { justify-self: start; color: var(--secondary-text-color, #526074);
      background: transparent; border-color: transparent; min-height: 46px; font-size: 16px; }
    .join button { font-size: 18px; min-height: 50px; }
    .heart { display: inline-block; inline-size: .85em; margin-inline-start: .34em;
      text-align: center; }
    .heart::before { content: "♥"; }
    .muted { font-size: 15px; color: var(--secondary-text-color, #526074); }
    .notice { margin-block-start: 12px; }
    .brief { padding-block-start: 12px; border-top: 1px solid var(--divider-color, #ccc); }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 9px; }
    .metrics > div { border-radius: 10px; padding: 10px; background: var(--secondary-background-color, #eef2f7); }
    .metrics dd { font-weight: 700; }
    ul, ol { padding: 0; list-style: none; }
    .standings li { padding: 12px 0; border-top: 1px solid var(--divider-color, #ccc); }
    .history-layout { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, .8fr);
      align-items: start; gap: clamp(14px, 3vw, 30px); min-height: max(0px, calc(100dvh - 220px)); }
    .history-layout > div { min-width: 0; }
    .month-picker { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center;
      gap: 8px; text-align: center; }
    .history-month { margin-block-end: 10px; }
    .month-picker button { min-width: 48px; font-size: 26px; line-height: 1; }
    .month-picker h3::first-letter, .history-heading::first-letter { text-transform: uppercase; }
    .calendar { width: calc(100% + 8px); margin-inline: -4px; table-layout: fixed; border-spacing: 4px; }
    .calendar th { padding: 0 0 4px; text-transform: capitalize; }
    .calendar td { padding: 0; }
    .calendar-day { display: flex; align-items: flex-start; justify-content: space-between; gap: 2px;
      width: 100%; min-height: clamp(52px, 9.1vh, 69px); border: 1px solid var(--divider-color, #ccc); border-radius: 9px;
      padding: 5px; background: var(--secondary-background-color, #eef2f7); font-size: 14px; text-align: start; }
    .calendar-day[aria-current="date"] .day-number { font-weight: 800; text-decoration: underline; }
    .calendar-day.recorded, .history .assigned { background: var(--thanks-surface); }
    .calendar-day.pending, .history .pending { border-color: #bf8533; }
    .calendar-day[aria-pressed="true"] { box-shadow: inset 0 0 0 1px var(--primary-color, #1769a4); }
    .day-initials { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 3px; }
    .initial { padding: 1px 5px; border-radius: 6px; background: var(--secondary-background-color, #eef2f7);
      font-size: 13px; font-weight: 750; line-height: 1.4; text-align: center; }
    .day-initials .initial { min-inline-size: 23px; font-size: 15px; }
    .calendar-legend { margin-block-start: 6px; }
    .history-detail { display: grid; align-content: start; gap: 10px; }
    .history { display: grid; gap: 8px; }
    .history button { width: 100%; min-height: 58px; text-align: start; padding: 8px 12px; }
    .history .initial { flex: none; inline-size: 34px; block-size: 34px; display: grid; place-items: center; }
    .history .entry { flex: 1 1 110px; min-width: 0; overflow-wrap: anywhere; }
    .history .entry strong { font-size: clamp(17px, 2.4vw, 24px); }
    .history .entry .muted { display: block; margin-block-start: 2px; }
    .history .entry-action { margin-inline-start: auto; }
    .history .pending { background: color-mix(in srgb, #bf8533 12%, var(--card-background-color, #fff)); }
    dialog { --thanks-surface: color-mix(in srgb, #1d9c80 14%, var(--card-background-color, #fff)); }
    .cycle-status { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; }
    .cycle-status strong { font-size: 15px; }
    .unload-credit { --credit-accent: #1d9c80; align-items: flex-end; gap: 6px 16px; border-radius: 12px;
      padding: clamp(12px, 2vw, 19px); border-inline-start: 4px solid var(--credit-accent);
      background: var(--thanks-surface); }
    .unload-credit > div { min-width: 0; }
    .unload-label { font-weight: 600; }
    .unload-names { font-size: clamp(26px, 4vw, 42px); line-height: 1.15; overflow-wrap: anywhere; }
    .thanks { font-weight: 700; }
    .credit-aside { display: grid; gap: 2px; }
    .race { display: grid; gap: 13px; }
    .race .stats-month { min-inline-size: min(100%, 270px); }
    .race .score { font-variant-numeric: tabular-nums; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
      overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .podium { display: grid; grid-template-columns: 1fr 1.2fr 1fr; align-items: end;
      gap: clamp(5px, 1.2vw, 14px); }
    .place { min-width: 0; display: grid; gap: 6px; text-align: center; }
    .place[data-rank="1"] { grid-area: 1 / 2; --medal: #edb642; --height: clamp(58px, 12vw, 104px); }
    .place[data-rank="2"] { grid-area: 1 / 1; --medal: #a4c0dd; --height: clamp(43px, 9vw, 78px); }
    .place[data-rank="3"] { grid-area: 1 / 3; --medal: #d89d72; --height: clamp(33px, 6.5vw, 57px); }
    .place:not(.occupied) { opacity: .38; }
    .platform { display: grid; place-items: center; min-height: var(--height); border: 1px solid var(--medal);
      border-radius: 12px 12px 4px 4px; background: color-mix(in srgb, var(--medal) 20%, var(--card-background-color, #fff));
      font-weight: 800; font-size: clamp(17px, 3.1vw, 29px); }
    .podium-person { display: grid; gap: 2px; font-size: clamp(14px, 2vw, 19px); overflow-wrap: anywhere; }
    .podium-person .score { font-size: clamp(17px, 3vw, 26px); font-weight: 800; }
    .podium-person .muted { font-size: clamp(12px, 1.5vw, 15px); }
    .standings .position { display: inline-block; min-inline-size: 2.2ch; margin-inline-end: .45em; }
    .celebration { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
    .spark { position: absolute; left: var(--x); top: var(--y); width: var(--size); height: 7px;
      border-radius: 3px; background: var(--color); opacity: 0;
      animation: burst 1.05s var(--delay) cubic-bezier(.16, .66, .32, 1) both; }
    @keyframes burst {
      0% { opacity: 0; transform: scale(.2); }
      14% { opacity: 1; }
      64% { opacity: 1; }
      100% { opacity: 0; transform: translate(var(--dx), var(--dy)) rotate(var(--spin)) scale(.65); }
    }
    @media (prefers-reduced-motion: reduce) { .celebration { display: none; } }
    @media (max-width: 700px) {
      .history-layout { grid-template-columns: minmax(0, 1fr); min-height: 0; }
      .calendar-day { min-height: 39px; }
      button.calendar-day { min-height: 48px; }
    }
    @media (max-width: 520px) {
      .choices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .podium-person .muted span { display: block; }
      .calendar-day { flex-direction: column; align-items: flex-start; padding: 4px 2px; }
      .day-initials { gap: 1px; }
      .day-initials .initial { min-inline-size: 0; font-size: 12px; padding-inline: 3px; }
    }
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

export function openDishwasher({ getHass, config, lang, t, trigger, closeLabel = "close", rotationHold, initial, load, energy, onClose, panorama }) {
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
    timeZone: getHass().config?.time_zone,
  });
  const calendarDate = (key, options) => formatDate(lang ? { language: lang } : getHass(),
    new Date(`${key}T12:00:00Z`), { ...options, timeZone: "UTC" });
  let snapshot = initial;
  let page = "cycle";
  let selected = null;
  let choosing = false;
  let draft;
  let sending = false;
  let unreadable = false;
  let claimStarted = false;
  let pendingRefresh;
  let renderedClaimKey;
  let closed = false;
  let idle;
  let lastHold;
  let lastReading = 0;
  let readings = {};
  let firstScreen = true;
  let historyMonth;
  let historyDay;
  let statsMonth;
  let celebration;
  let celebrationTimeout;
  const view = panorama?.({ dialog, theme, config, label, element, button });

  const close = (restore = true) => {
    if (closed) return;
    closed = true;
    view?.dispose();
    clearTimeout(idle);
    clearTimeout(celebrationTimeout);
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
    if (closed) return;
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
    draft = null;
    announce();
    page = name;
    if (name === "cycle" && !selected && snapshot && !unreadable) return showFirst();
    if (name === "cycle" && selected) {
      const cycle = resolveDishwasherCycle(getHass(), config, snapshot.cycles, selected);
      show(cycle, Boolean(dishwasherCycleAction(getHass(), config, cycle)));
    } else render();
  }));
  get("h2").textContent = label("title");
  get("nav").setAttribute("aria-label", label("title"));
  get("nav").append(...tabs);
  get(".close").textContent = label(closeLabel);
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
    const sameCycle = cycle && matches(selected, cycle);
    if (!sameCycle) view?.reset();
    if (draft && (!sameCycle || selected.status !== cycle.status || selected.claimed_at !== cycle.claimed_at ||
        selected.unloaded_on !== cycle.unloaded_on || selected.claimers.join() !== cycle.claimers.join())) {
      draft = null;
      announce(label("changed"));
    }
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
      addCost(request, cycle);
    }).catch(() => {});
  }

  // The cost joins the energy reading once the price is read; it never blocks the dialog.
  function addCost(request, cycle) {
    const base = readings.energy;
    if (!base) return;
    dishwasherRunCosts(getHass(), energy, lang ? { language: lang } : getHass(),
      [{ reading: base, end: Date.parse(cycle.finished_timestamp) }]).then(([cost]) => {
      if (closed || request !== lastReading || !cost || readings.energy !== base) return;
      readings = { ...readings, energy: `${base} \u00b7 ${cost}` };
      updateMeasurements();
    }).catch(() => {});
  }

  function updateMeasurements() {
    const heading = main.querySelector("[data-cycle-heading]");
    if (heading && selected) heading.textContent = choosing || heading.hasAttribute("data-panorama") ? cycleHeading(selected) :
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

  function decoratePerson(node, id) {
    if (id !== config.highlight_person) return;
    const heart = element("span", null, "heart");
    heart.setAttribute("aria-hidden", "true");
    node.append(heart);
  }

  function personNames(node, ids) {
    ids.forEach((id, index) => {
      if (index) node.append(", ");
      const name = element("strong", nameOf(id));
      decoratePerson(name, id);
      node.append(name);
    });
  }

  function initialOf(id) {
    return Array.from(nameOf(id).trim())[0]?.toLocaleUpperCase(lang || getHass().language) ?? "–";
  }

  function personInitial(id) {
    const initial = element("span", initialOf(id), "initial");
    initial.setAttribute("aria-hidden", "true");
    return initial;
  }

  function matches(a, b) {
    return a && b && a.finished_timestamp === b.finished_timestamp &&
      (!a.cycle_id || a.cycle_id === b.cycle_id);
  }

  function available(action) {
    const state = getHass().states[config.claimable]?.state;
    return selected?.cycle_id && selected.cycle_actions?.includes(action) &&
      ["on", "off"].includes(state) && getHass().services?.dishwasher_duty?.[action];
  }

  function decision(action, key, person) {
    const target = selected;
    const control = button(label(key), () => changeCycle(target, action, person), "quiet");
    control.dataset.action = action;
    control.disabled = sending;
    return control;
  }

  function sharing(cycle) {
    const live = getHass().states[config.claimable];
    return cycle?.status === "unclaimed" && cycle.claimers?.length && live?.state === "on" &&
      live.attributes?.cycle_id === cycle.cycle_id && live.attributes?.claim_open_since === cycle.finished_timestamp &&
      available("cancel_claim");
  }

  function choicesFor(people, scores, joining = false) {
    const choices = element("div", null, joining ? "choices join" : "choices");
    choices.setAttribute("role", "group");
    choices.setAttribute("aria-labelledby", joining ? "join-title" : "dishwasher-claim-title");
    for (const person of people) {
      const choice = button(null, () => claim(person.id), "primary");
      const name = element("span", person.name, "person-name");
      decoratePerson(name, person.id);
      choice.append(name, element("span", String(scores.get(person.id)), "count"));
      choice.disabled = sending;
      choices.append(choice);
    }
    return choices;
  }

  // Selection stays in this dialog until one explicit confirmation. A legacy
  // Duty can still accept a single person, but never emulate a batch with taps.
  function editor(cycle, eligible, shared) {
    const batch = Boolean(available("set_unload"));
    if (draft && draft.batch !== batch) {
      draft = null;
      announce(label("changed"));
    }
    const saved = cycle.claimers ?? [];
    if (cycle.status === "empty" || (!batch && !choosing && !(shared && eligible.some(p => !saved.includes(p.id)))) ||
        saved.some(id => !eligible.some(person => person.id === id))) return null;
    const day = dishwasherDayFormatter(getHass().config?.time_zone);
    const today = day.format(new Date());
    const finish = day.format(new Date(cycle.finished_timestamp));
    const live = getHass().states[config.claimable];
    const current = live?.state === "on" && live.attributes?.claim_open_since === cycle.finished_timestamp;
    const original = cycle.unloaded_on ?? (cycle.claimed_at ? day.format(new Date(cycle.claimed_at)) : current ? today : finish);
    const persons = draft?.persons ?? saved;
    const when = draft?.when ?? original;
    const dirty = persons.length !== saved.length || persons.some(id => !saved.includes(id)) ||
      (persons.length > 0 && when !== original);
    function change(next, date, focus) {
      if (closed || sending || cycle !== selected || unreadable) return;
      announce();
      view.reset();
      draft = { persons: next, when: date, batch };
      render();
      main.querySelector(focus)?.focus({ preventScroll: true });
    }
    return {
      batch, persons, dirty, when, finish, today,
      pick(id, index) {
        const next = persons.includes(id) ? persons.filter(p => p !== id)
          : [...(batch ? persons : saved), id];
        change(next, when, ".board .person:nth-child(" + (index + 1) + ")");
      },
      date(value) { change(persons, value, "[data-unloaded-on]"); },
      cancel() { change(saved, original, ".board button"); draft = null; },
      clear() { change([], original, "[data-action=confirm-selection]"); },
      confirm() {
        if (!dirty || sending || closed || unreadable || cycle !== selected || !draft ||
            persons !== draft.persons || when !== draft.when ||
            batch !== Boolean(available("set_unload"))) return;
        if (batch) saveSelection(cycle, persons, when);
        else {
          const added = persons.find(id => !saved.includes(id));
          if (added) { draft = null; claim(added); }
        }
      },
    };
  }

  async function saveSelection(target, persons, when) {
    if (!available("set_unload")) return;
    const data = {
      config_entry_id: snapshot.entry.id, cycle_id: target.cycle_id, persons,
      expected_status: target.status, expected_claimers: target.claimers,
      expected_unloaded_on: target.unloaded_on ?? null,
    };
    if (persons.length) data.unloaded_on = when;
    sending = claimStarted = true;
    firstScreen = false;
    render();
    try {
      await getHass().callService("dishwasher_duty", "set_unload", data, undefined, false);
    } catch { /* A lost reply can follow a successful commit. Verify once. */ }
    draft = null;
    if (closed) return;
    const fresh = await readBack();
    if (closed || !fresh) return;
    const saved = fresh.cycles.find(row => matches(target, row));
    if (!saved || saved.status !== (persons.length ? "claimed" : "unclaimed") ||
        saved.claimers.length !== persons.length || !persons.every(id => saved.claimers.includes(id)) ||
        (persons.length && saved.unloaded_on !== when)) {
      claimFailed("change_error", fresh);
      return;
    }
    sending = false;
    pendingRefresh = undefined;
    snapshot = fresh;
    historyDay = persons.length ? when : dishwasherDayFormatter(getHass().config?.time_zone).format(new Date(saved.finished_timestamp));
    historyMonth = historyDay.slice(0, 7);
    view.reset();
    if (persons.length === 1 && !target.claimers.includes(persons[0]) && when.slice(0, 7) === dishwasherDayFormatter(getHass().config?.time_zone).format(new Date()).slice(0, 7)) view.confirm(persons[0]);
    show(saved, !persons.length);
    if (!persons.length) announce(label("undone"));
    tabs[0].focus();
  }

  function cycleView(panel, currentRace) {
    if (!selected) {
      const { older } = pendingDishwasherCycles(getHass(), config, snapshot.cycles);
      if (view && older.length) panel.append(element("p", label("history_only"), "muted"));
      else if (older.length) panel.append(element("h3", label("needs_history")), historyList(older));
      else panel.append(element("p", label(snapshot.cycles.length ? "changed" : "no_cycles")));
      return;
    }
    const eligible = dishwasherPeople(getHass(), snapshot.entry);
    const scores = new Map((currentRace ?? dishwasherMonthlyRace(eligible, snapshot.cycles, new Date(), getHass().config?.time_zone))
      .map(({ id, count }) => [id, count]));
    if (view && (choosing || selected.status === "empty" || selected.claimers?.length)) {
      const shared = sharing(selected);
      const edit = editor(selected, eligible, shared);
      view.render(panel, {
        cycle: selected, eligible, scores, choosing, sending, nameOf, decoratePerson,
        edit, canJoin: shared && Boolean(getHass().services?.dishwasher_duty?.claim),
        withdraw: shared && !edit?.batch ? id => decision("cancel_claim", "withdraw", id) : null,
        empty: choosing && !edit?.dirty && available("mark_empty") ? decision("mark_empty", "empty_cycle") : null,
        undo: selected.status === "empty" && available("undo_empty") ? decision("undo_empty", "undo_empty") : null,
        recorded: selected.claimed_at && date(selected.claimed_at),
      });
      return;
    }
    if (choosing) {
      const title = element("h3", label("who"));
      title.id = "dishwasher-claim-title";
      const row = element("div", null, "duty-heading");
      row.append(title, element("span", label("monthly"), "muted"));
      panel.append(row, eligible.length ? choicesFor(eligible, scores) : element("p", label("no_people"), "muted"));
      if (available("mark_empty")) panel.append(decision("mark_empty", "empty_cycle"));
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
    const summary = element("div", null, "row");
    const finish = element("div", null, "cycle-status");
    finish.append(element("strong", label("finished")), element("span", date(selected.finished_timestamp), "muted"));
    summary.append(heading, finish);
    panel.append(summary);
    const claimers = selected.claimers ?? [];
    if (selected.status === "empty") {
      panel.append(element("strong", label("empty_cycle")));
      if (available("undo_empty")) panel.append(decision("undo_empty", "undo_empty"));
    }
    if (claimers.length) {
      const credit = element("div", null, "row unload-credit");
      const people = element("div");
      const names = element("p", null, "unload-names");
      personNames(names, claimers);
      people.append(element("p", label("done_by"), "muted unload-label"), names);
      for (const id of claimers) {
        const result = element("div", null, "duty-result");
        if (claimers.length > 1) result.append(element("span", nameOf(id)));
        result.append(element("span", label("monthly"), "muted"),
          element("span", String(scores.get(id) ?? "—"), "count"));
        if (!selected.claimed_at) result.append(element("span", label("pending"), "pending"));
        if (sharing(selected)) result.append(decision("cancel_claim", "withdraw", id));
        people.append(result);
      }
      const aside = element("div", null, "credit-aside");
      aside.append(element("strong", label("thanks"), "thanks"));
      if (selected.claimed_at) aside.append(element("p", `${label("recorded")} · ${date(selected.claimed_at)}`, "muted"));
      credit.append(people, aside);
      panel.append(credit);
      const others = eligible.filter(({ id }) => !claimers.includes(id));
      if (sharing(selected) && others.length && getHass().services?.dishwasher_duty?.claim) {
        const title = element("h3", label("join"));
        title.id = "join-title";
        panel.append(title, choicesFor(others, scores, true));
      }
    }
    panel.append(element("dl", null, "metrics"));
    if (dishwasherCycleAction(getHass(), config, selected)) {
      panel.append(button(label("who"), () => { choosing = true; render(); }, "primary"));
    }
  }

  function historyList(cycles) {
    const list = element("ul", null, "history");
    for (const cycle of cycles) {
      const row = element("li");
      const claimers = cycle.claimers ?? [];
      const canClaim = Boolean(dishwasherCycleAction(getHass(), config, cycle));
      const action = button(null, () => { firstScreen = false; show(cycle, canClaim); }, "row");
      action.dataset.cycle = cycle.cycle_id;
      action.classList.toggle("assigned", Boolean(claimers.length));
      action.classList.toggle("pending", canClaim);
      const summary = element("span", null, "entry");
      if (claimers.length) personNames(summary, claimers);
      else summary.append(element("strong", label(cycle.status === "empty" ? "empty_cycle" : "unassigned")));
      if (cycle.claimed_at) {
        const day = cycle.unloaded_on ?? dishwasherDayFormatter(getHass().config?.time_zone).format(new Date(cycle.claimed_at));
        summary.append(element("span", label("unload_day") + " · " + calendarDate(day, {day:"numeric",month:"short"}), "muted"));
      }
      summary.append(element("span", label("wash_finished") + " · " + date(cycle.finished_timestamp), "muted"));
      if (claimers.length) action.append(personInitial(claimers[0]));
      action.append(summary, element("span", label(canClaim ? "assign" : "details"), "entry-action muted"));
      row.append(action);
      list.append(row);
    }
    return list;
  }

  function monthPicker(area, month, first, current, change) {
    const name = `${area}-month`;
    const picker = element("div", null, `month-picker ${name}`);
    const heading = element("h3", calendarDate(`${month}-01`, {month: "long", year: "numeric"}));
    heading.id = `dishwasher-${name}`;
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-labelledby", heading.id);
    const arrow = (direction, text, key, disabled) => {
      const control = button(text, () => {
        const [year, number] = month.split("-").map(Number);
        change(new Date(Date.UTC(year, number - 1 + direction, 1)).toISOString().slice(0, 7));
        render();
        const nextPicker = main.querySelector(`.${name}`);
        (nextPicker?.querySelector(`[data-month="${direction}"]:not(:disabled)`) ??
          nextPicker?.querySelector("button:not(:disabled)"))?.focus({preventScroll: true});
      });
      control.setAttribute("aria-label", label(key));
      control.dataset.month = direction;
      control.disabled = disabled;
      return control;
    };
    picker.append(arrow(-1, "‹", "previous_month", month <= first), heading,
      arrow(1, "›", "next_month", month >= current));
    return picker;
  }

  function historyView(panel) {
    if (!getHass().services?.dishwasher_duty?.claim_past_cycle) {
      panel.append(element("p", label("no_history_claim"), "muted"));
    }
    const timeZone = getHass().config?.time_zone;
    const today = dishwasherDayFormatter(timeZone).format(new Date());
    const currentMonth = today.slice(0, 7);
    historyMonth ??= currentMonth;
    const calendar = dishwasherCalendar(snapshot.cycles, historyMonth, timeZone);
    const active = calendar.days.find((day) => day.key === historyDay) ??
      calendar.days.findLast((day) => day.cycles.length) ??
      calendar.days.find((day) => day.key === today) ?? calendar.days[0];
    historyDay = active.key;

    const layout = element("div", null, "history-layout");
    const overview = element("div");
    const monthNav = monthPicker("history", historyMonth, calendar.firstMonth, currentMonth, (month) => {
      historyMonth = month;
      historyDay = null;
    });
    const table = element("table", null, "calendar");
    table.setAttribute("aria-labelledby", "dishwasher-history-month");
    const week = table.createTHead().insertRow();
    for (let index = 0; index < 7; index++) {
      const key = `2024-01-0${index + 1}`;
      const day = element("th", calendarDate(key, {weekday: "short"}), "muted");
      day.scope = "col";
      week.append(day);
    }
    const slots = [...Array(calendar.offset), ...calendar.days];
    const body = table.createTBody();
    for (let offset = 0; offset < slots.length; offset += 7) {
      const row = body.insertRow();
      for (let column = 0; column < 7; column++) {
        const cell = row.insertCell();
        const day = slots[offset + column];
        if (!day) continue;
        const tile = day.cycles.length ? button(null, () => {
          historyDay = day.key;
          render();
          main.querySelector(`[data-day="${day.key}"]`)?.focus({preventScroll: true});
        }, "calendar-day") : element("div", null, "calendar-day muted");
        const dateLabel = calendarDate(day.key, {weekday: "long", month: "long", day: "numeric"});
        if (day.cycles.length) {
          tile.dataset.day = day.key;
          tile.setAttribute("aria-pressed", String(day === active));
          tile.setAttribute("aria-label", day.leaders.length ?
            `${dateLabel} · ${label("day_leaders", { names: day.leaders.map(nameOf).join(", ") })}` : dateLabel);
        }
        if (day.key === today) tile.setAttribute("aria-current", "date");
        tile.classList.toggle("recorded", Boolean(day.leaders.length));
        tile.classList.toggle("pending", day.cycles.some((cycle) => dishwasherCycleAction(getHass(), config, cycle)));
        tile.append(element("span", day.day, "day-number"));
        if (day.leaders.length) {
          const initials = element("span", null, "day-initials");
          for (const id of day.leaders.slice(0, 2)) initials.append(personInitial(id));
          if (day.leaders.length > 2) initials.append(element("span", `+${day.leaders.length - 2}`, "initial"));
          tile.append(initials);
        }
        cell.append(tile);
      }
    }
    overview.append(monthNav, table);
    if (calendar.days.some((day) => day.leaders.length)) {
      overview.append(element("p", label("calendar_legend"), "muted calendar-legend"));
    }
    const details = element("div", null, "history-detail");
    const dayTitle = calendarDate(active.key, {weekday: "long", month: "long", day: "numeric"});
    if (active.cycles.some(({ claimers }) => claimers?.length)) {
      details.append(element("h3", label("thanks"), "thanks"), element("p", dayTitle, "muted history-heading"));
    } else {
      details.append(element("h3", dayTitle, "history-heading"));
    }
    details.append(active.cycles.length ? historyList(active.cycles) : element("p", label("no_day_cycles"), "muted"));
    const older = pendingDishwasherCycles(getHass(), config, snapshot.cycles).older
      .filter((cycle) => !active.cycles.includes(cycle));
    if (older.length) details.append(element("h3", label("awaiting_assignment")), historyList(older));
    layout.append(overview, details);
    panel.append(layout);
  }

  function statsView(panel, currentRace, now) {
    const eligible = dishwasherPeople(getHass(), snapshot.entry);
    const timeZone = getHass().config?.time_zone;
    const day = dishwasherDayFormatter(timeZone);
    const currentMonth = day.format(now).slice(0, 7);
    const firstMonth = snapshot.cycles.reduce((earliest, { claimed_at, unloaded_on }) => {
      const recorded = Date.parse(claimed_at);
      if (!Number.isFinite(recorded) || recorded > now) return earliest;
      const month = (unloaded_on ?? day.format(recorded)).slice(0, 7);
      return month < earliest ? month : earliest;
    }, currentMonth);
    statsMonth ??= currentMonth;
    const title = element("div", null, "row");
    title.append(element("h3", label(view && statsMonth === currentMonth ? "monthly_unloads" : "period")),
      monthPicker("stats", statsMonth, firstMonth, currentMonth, (month) => { statsMonth = month; }));
    const race = element("div", null, "race");
    race.append(title);
    panel.append(race);
    if (!eligible.length) {
      race.append(element("p", label("no_people"), "muted"));
      return;
    }
    const stats = currentRace && currentMonth === statsMonth ? currentRace :
      dishwasherMonthlyRace(eligible, snapshot.cycles, now, timeZone, statsMonth);
    const podium = element("ol", null, "podium");
    podium.setAttribute("aria-label", label("podium"));
    const standings = element("ul", null, "standings");
    const showPerson = (person, rank = null) => {
      const line = element("div", null, rank === null ? "podium-person" : "row");
      const name = element("strong", person.name);
      decoratePerson(name, person.id);
      if (rank !== null) {
        const position = element("span", rank ? `${rank}.` : "–", "position");
        if (!rank) position.setAttribute("aria-hidden", "true");
        name.prepend(position);
      }
      const score = element("strong", String(person.count), "score");
      score.setAttribute("aria-hidden", "true");
      line.append(name, score, element("span", label("score", {count: person.count}), "visually-hidden"));
      return line;
    };
    const lastRecorded = (last, day) => {
      const text = element("p", label("last_unload"), "muted");
      text.append(element("span", " · " + (day ? calendarDate(day, {day:"numeric",month:"short"}) : date(last))));
      return text;
    };
    if (view) {
      view.podium(race, stats, statsMonth === currentMonth, showPerson, lastRecorded);
      return;
    }
    if (stats[0].rank) {
      race.append(element("p", label("thanks_month"), "thanks"));
      for (const rank of [1, 2, 3]) {
        const place = element("li", null, "place");
        place.dataset.rank = rank;
        const leaders = stats.filter((person) => person.rank === rank);
        place.classList.toggle("occupied", Boolean(leaders.length));
        if (!leaders.length) place.setAttribute("aria-hidden", "true");
        else place.append(element("span", label("place", {rank}), "visually-hidden"));
        for (const leader of leaders) {
          const line = showPerson(leader);
          if (leader.last !== null) line.append(lastRecorded(leader.last, leader.lastDay));
          place.append(line);
        }
        const platform = element("span", rank, "platform");
        platform.setAttribute("aria-hidden", "true");
        place.append(platform);
        podium.append(place);
      }
      race.append(podium);
    } else {
      race.append(element("p", label("no_month_claims"), "muted"));
    }
    for (const person of stats.filter(({rank}) => rank === null || rank > 3)) {
      const row = element("li");
      row.append(showPerson(person, person.rank ?? 0));
      if (person.last !== null) row.append(lastRecorded(person.last, person.lastDay));
      standings.append(row);
    }
    if (standings.children.length) race.append(standings);
  }

  function celebrate() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    clearTimeout(celebrationTimeout);
    celebration?.remove();
    celebration = element("div", null, "celebration");
    celebration.setAttribute("aria-hidden", "true");
    for (const [burst, x] of ["25%", "75%"].entries()) {
      for (let index = 0; index < 16; index++) {
        const spark = element("i", null, "spark");
        const angle = index * Math.PI / 8;
        const radius = 125 + (index % 4) * 27;
        spark.style.setProperty("--x", x);
        spark.style.setProperty("--y", burst ? "45%" : "56%");
        spark.style.setProperty("--dx", `${Math.cos(angle) * radius}px`);
        spark.style.setProperty("--dy", `${Math.sin(angle) * radius + 45}px`);
        spark.style.setProperty("--spin", `${180 + index * 37}deg`);
        spark.style.setProperty("--delay", `${burst * 145 + (index % 3) * 21}ms`);
        spark.style.setProperty("--size", index % 2 ? "10px" : "7px");
        spark.style.setProperty("--color", CELEBRATION_COLORS[index % CELEBRATION_COLORS.length]);
        celebration.append(spark);
      }
    }
    dialog.append(celebration);
    celebrationTimeout = setTimeout(() => { celebration.remove(); celebration = null; }, CELEBRATION_MS);
  }

  function claimKey() {
    const hass = getHass();
    const open = hass.states[config.claimable];
    // Duty sensors can appear or disappear without a change to the gate or ledger.
    const roster = view ? JSON.stringify(dishwasherPeople(hass, snapshot?.entry)) : "";
    return [roster, hass.states[config.entity]?.state, open?.state, open?.attributes?.cycle_id, open?.attributes?.claim_open_since,
      open?.attributes?.current_claimers?.join(), Boolean(hass.services?.dishwasher_duty?.claim_past_cycle),
      Boolean(hass.services?.dishwasher_duty?.set_unload)].join("|");
  }

  function render() {
    view?.dispose();
    if (page !== "stats" || unreadable) view?.leavePodium();
    // A withdrawal can arrive while the history tab or the unclaimed fallback is visible.
    if (view && selected) view.reconcile(snapshot?.cycles.find(row => matches(selected, row)));
    renderedClaimKey = claimKey();
    tabs.forEach((tab, i) => {
      tab.disabled = sending || unreadable || !snapshot;
      tab.setAttribute("aria-pressed", String(PAGES[i] === page));
    });
    const panel = element("section", null, "panel");
    const now = new Date();
    let currentRace;
    if (view && snapshot && !unreadable) {
      const zone = getHass().config?.time_zone;
      currentRace = dishwasherMonthlyRace(dishwasherPeople(getHass(), snapshot.entry), snapshot.cycles, now, zone);
      view.observeRace(currentRace, dishwasherDayFormatter(zone).format(now).slice(0, 7));
    }
    if (unreadable) {
      const retry = button(label("refresh"), async () => {
        retry.disabled = true;
        try { update(await load(), true); } catch { retry.disabled = false; }
      });
      retry.dataset.action = "refresh";
      panel.append(element("p", label("load_error")), retry);
    } else if (!snapshot) panel.append(element("p", label("loading"), "muted"));
    else if (page === "history") historyView(panel);
    else if (page === "stats") statsView(panel, currentRace, now);
    else cycleView(panel, currentRace);
    main.replaceChildren(panel);
    updateMeasurements();
  }

  function showFirst() {
    const pending = pendingDishwasherCycles(getHass(), config, snapshot.cycles);
    const gate = getHass().states[config.claimable];
    if ((view || !pending.older.length) && gate?.state === "on" && gate.attributes?.current_claimers?.length) {
      const live = resolveDishwasherCycle(getHass(), config, snapshot.cycles,
        { finished_timestamp: gate.attributes.claim_open_since });
      return show(live?.cycle_id ? live : null, false);
    }
    if (pending.current) show(pending.current, true);
    else if (view) {
      // Backlog belongs to History. Never substitute an older run for the live one.
      const latest = snapshot.cycles[0];
      show(gate?.state === "on" || latest?.status === "unclaimed" ? null : latest, false);
    }
    else if (pending.older.length === 1) show(pending.older[0], true);
    else if (pending.older.length) show(null, false);
    else {
      const latest = snapshot.cycles[0];
      const ambiguous = latest && dishwasherCycleAction(getHass(), config, latest) === "claim";
      show(ambiguous ? null : latest, false);
    }
  }

  function unavailable() {
    if (closed || sending) return;
    draft = null;
    unreadable = true;
    render();
  }

  function update(fresh, repaint = false) {
    if (closed) return;
    if (sending) { pendingRefresh = fresh; return; }
    if (unreadable) {
      unreadable = false;
      repaint = true;
      announce();
    }
    const equivalent = snapshot?.cycles.length === fresh.cycles.length && fresh.cycles.every((cycle, i) => {
      const before = snapshot.cycles[i];
      return cycle.cycle_id === before.cycle_id && cycle.finished_timestamp === before.finished_timestamp &&
        cycle.cycle_actions?.join() === before.cycle_actions?.join() && cycle.unloaded_on === before.unloaded_on && cycle.status === before.status && cycle.claimed_at === before.claimed_at &&
        cycle.claimers?.join() === before.claimers?.join();
    });
    snapshot = fresh;
    if (!repaint && equivalent && renderedClaimKey === claimKey()) return;

    const focused = root.activeElement;
    const focusKey = (element) => {
      const data = element?.dataset;
      return data?.day ?? data?.month ?? data?.cycle;
    };
    if (page === "cycle" && !selected) showFirst();
    else if (page !== "cycle" || !selected) render();
    else {
      const cycle = resolveDishwasherCycle(getHass(), config, fresh.cycles, selected);
      show(cycle, (Boolean(view) || firstScreen || choosing) && Boolean(dishwasherCycleAction(getHass(), config, cycle)));
    }
    if (focused && !focused.isConnected) {
      const key = focusKey(focused);
      const replacement = key && [...main.querySelectorAll("button:not(:disabled)")]
        .find((button) => focusKey(button) === key);
      (replacement || tabs[PAGES.indexOf(page)])?.focus({preventScroll: true});
    }
  }

  function claimFailed(message, fresh) {
    sending = false;
    const refreshed = fresh ?? pendingRefresh ?? snapshot;
    pendingRefresh = undefined;
    update(refreshed, true);
    announce(label(message));
  }

  // A remote Duty entry refuses a claim without its cycle; a Duty version without the field refuses
  // one with it. The frontend's service list can lag the integration's (seen on a wall tablet), so
  // when it lacks the field, Home Assistant's own descriptions decide.
  async function askClaimTakesCycle() {
    try {
      const services = await getHass().callWS({ type: "get_services" });
      return Boolean(services?.dishwasher_duty?.claim?.fields?.cycle_id);
    } catch {
      return false;
    }
  }

  // A missing reply can mean the server committed the write. Only retry the read.
  async function readBack() {
    try {
      const fresh = await load();
      // A loader can return the previous cached object. A newer pushed snapshot wins
      // only in that case. A fresh read after the write supersedes all queued updates.
      if (fresh === snapshot && pendingRefresh?.entry.id === snapshot.entry.id) return pendingRefresh;
      if (fresh?.entry.id === snapshot.entry.id) return fresh;
    } catch { /* Wait for a new read, never replay the write. */ }
    if (!closed) {
      sending = false;
      pendingRefresh = undefined;
      unreadable = true;
      render();
      announce(label("change_error"));
    }
    return null;
  }

  async function changeCycle(target, action, person) {
    if (closed || sending || unreadable || target !== selected || !available(action)) return;
    if (action === "mark_empty" && !dishwasherCycleAction(getHass(), config, target)) return;
    if (action === "cancel_claim" && !sharing(target)) return;
    const entryId = snapshot.entry.id;
    const data = { config_entry_id: entryId, cycle_id: target.cycle_id };
    if (person) data.person = person;
    firstScreen = false;
    claimStarted = true;
    sending = true;
    announce();
    render();
    try {
      await getHass().callService("dishwasher_duty", action, data, undefined, false);
    } catch {
      // A lost reply can follow a committed write. Never resend it automatically.
    }
    if (closed) return;
    const fresh = await readBack();
    if (closed || !fresh) return;
    const saved = fresh.cycles.find((row) => matches(target, row));
    const confirmed = saved && (action === "cancel_claim" ? !saved.claimers.includes(person) :
      saved.status === (action === "mark_empty" ? "empty" : "unclaimed") && !saved.claimers.length);
    if (!confirmed) {
      claimFailed("change_error", fresh);
      return;
    }
    sending = false;
    pendingRefresh = undefined;
    snapshot = fresh;
    show(saved, Boolean(dishwasherCycleAction(getHass(), config, saved)));
    tabs[0].focus();
  }

  async function claim(person) {
    if (closed || sending || unreadable || !selected) return;
    firstScreen = false;
    const target = selected;
    const joining = sharing(target) && !target.claimers.includes(person);
    const action = joining ? "claim" : dishwasherCycleAction(getHass(), config, target);
    if (action === "claim" && !joining && !pendingDishwasherCycles(getHass(), config, snapshot.cycles).current) {
      announce(label("changed"));
      return;
    }
    if (!action) {
      announce(label("changed"));
      return;
    }
    claimStarted = true;
    sending = true;
    announce();
    render();
    const data = { person, config_entry_id: snapshot.entry.id };
    try {
      const listed = joining || action === "claim_past_cycle" || getHass().services?.dishwasher_duty?.claim?.fields?.cycle_id;
      const guarded = listed || await askClaimTakesCycle();
      if (closed) return;
      if (guarded) {
        let cycleId = target.cycle_id;
        if (!cycleId) {
          // The open-window entity can arrive before the matching timeline row.
          const fresh = await load();
          if (closed) return;
          const cycle = resolveDishwasherCycle(getHass(), config, fresh.cycles, target);
          if (!cycle?.cycle_id || dishwasherCycleAction(getHass(), config, cycle) !== action) {
            claimFailed("changed", fresh);
            return;
          }
          snapshot = fresh;
          cycleId = cycle.cycle_id;
          selected = cycle;
        }
        data.cycle_id = cycleId;
      }
    } catch {
      if (!closed) claimFailed("claim_error");
      return;
    }
    try {
      await getHass().callService("dishwasher_duty", action, data, undefined, false);
    } catch { /* Verify the selected cycle, even after a timeout. */ }
    if (closed) return;
    const fresh = await readBack();
    if (closed || !fresh) return;
    const saved = resolveDishwasherCycle(getHass(), config, fresh.cycles, selected);
    if (!saved?.claimers?.includes(person)) {
      claimFailed("claim_error", fresh);
      return;
    }
    sending = false;
    pendingRefresh = undefined;
    snapshot = fresh;
    view?.confirm(person);
    show(saved, false);
    tabs[0].focus();
    if (!view) celebrate();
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
    if (closed || claimStarted) return;
    update(fresh, true);
  }).catch(() => {
    if (closed || claimStarted) return;
    draft = null;
    unreadable = true;
    render();
  });
  return { close, update, unavailable };
}
