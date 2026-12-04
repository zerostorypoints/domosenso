import { formatDate } from "./i18n.js";
import {
  dishwasherCycleAction, dishwasherMonthlyRace, dishwasherPeople, liveDishwasherMeasurements,
  pendingDishwasherCycles, readDishwasherMeasurements,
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
    .choices button.featured { background: #922858; border-color: #d85c94; }
    .heart { display: inline-block; inline-size: .85em; margin-inline-start: .34em;
      color: color-mix(in srgb, #e43e87 74%, currentColor); text-align: center; }
    .heart::before { content: "♥"; }
    .featured .heart { color: #ffd4e6; }
    .muted { font-size: 15px; color: var(--secondary-text-color, #526074); }
    .notice { margin-block-start: 12px; }
    .brief { padding-block-start: 12px; border-top: 1px solid var(--divider-color, #ccc); }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 9px; }
    .metrics > div { border-radius: 10px; padding: 10px; background: var(--secondary-background-color, #eef2f7); }
    .metrics dd { font-weight: 700; }
    ul, ol { padding: 0; list-style: none; }
    .history li, .standings li { padding: 12px 0; border-top: 1px solid var(--divider-color, #ccc); }
    .history li:first-child { border-top: 0; }
    .history button { min-height: 52px; }
    .steps { display: flex; gap: 12px; }
    .steps li { border-inline-start: 3px solid var(--primary-color, #1769a4); padding-inline-start: 9px; }
    .steps li + li { margin-inline-start: 12px; }
    .race { display: grid; gap: 13px; }
    .race .month { text-transform: capitalize; }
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
    @media (max-width: 520px) {
      .choices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .podium-person .muted span { display: block; }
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
  let celebration;
  let celebrationTimeout;

  const close = (restore = true) => {
    if (closed) return;
    closed = true;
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

  function decoratePerson(node, id) {
    if (id !== config.highlight_person) return;
    const heart = element("span", null, "heart");
    heart.setAttribute("aria-hidden", "true");
    node.append(heart);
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
        choice.classList.toggle("featured", person.id === config.highlight_person);
        decoratePerson(choice, person.id);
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
    const claimers = selected.claimers ?? [];
    if (claimers.length) {
      const recorded = element("li");
      const name = element("strong", label("done_by", {name: claimers.map(nameOf).join(", ")}));
      if (claimers.includes(config.highlight_person)) decoratePerson(name, config.highlight_person);
      recorded.append(name);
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
    const eligible = dishwasherPeople(getHass(), snapshot.entry);
    const timeZone = getHass().config?.time_zone;
    const now = new Date();
    const month = formatDate(lang ? { language: lang } : getHass(), now, { month: "long", year: "numeric", timeZone });
    const title = element("div", null, "row");
    title.append(element("h3", label("period")), element("strong", month, "month"));
    const race = element("div", null, "race");
    race.append(title);
    panel.append(race);
    if (!eligible.length) {
      race.append(element("p", label("no_people"), "muted"));
      return;
    }
    const stats = dishwasherMonthlyRace(eligible, snapshot.cycles, now, timeZone);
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
      const score = element("strong", person.count, "score");
      score.setAttribute("aria-hidden", "true");
      line.append(name, score, element("span", label("score", {count: person.count}), "visually-hidden"));
      return line;
    };
    const lastRecorded = (last) => {
      const text = element("p", label("last_recorded"), "muted");
      text.append(element("span", ` · ${date(last)}`));
      return text;
    };
    if (stats[0].rank) {
      for (const rank of [1, 2, 3]) {
        const place = element("li", null, "place");
        place.dataset.rank = rank;
        const leaders = stats.filter((person) => person.rank === rank);
        place.classList.toggle("occupied", Boolean(leaders.length));
        if (!leaders.length) place.setAttribute("aria-hidden", "true");
        else place.append(element("span", label("place", {rank}), "visually-hidden"));
        for (const leader of leaders) {
          const line = showPerson(leader);
          if (leader.last !== null) line.append(lastRecorded(leader.last));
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
      if (person.last !== null) row.append(lastRecorded(person.last));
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
    celebrate();
    try {
      const fresh = await load();
      if (closed) return;
      snapshot = fresh;
      const saved = fresh.cycles.find((cycle) => cycle.finished_timestamp === target.finished_timestamp);
      if (page === "cycle" && selected?.finished_timestamp === target.finished_timestamp && saved?.claimers?.length) {
        selected = saved;
        render();
      } else if (page !== "cycle") {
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
