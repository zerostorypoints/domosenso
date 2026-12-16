// One controller per mounted screen. HA helpers drive controls, only a reconciled
// SPEC-031 run can raise an alarm. The Android host keeps sound and offline receipts.
import { TimerBrowser, remainingAt } from "../../timer-browser.js";
import { esc, shownDevices } from "../widgets/base.js";
import { QUICK, seconds, clock } from "../widgets/timers-card.js";
import { icon } from "./icons.js";

export const TIMER_CSS = `
.timer-pill { display:flex; align-items:center; gap:8px; border:0; min-height:48px; padding:0 15px; border-radius:32px;
  background:var(--chip); color:var(--tungsten); font:600 var(--t-title) var(--font); font-variant-numeric:tabular-nums; cursor:pointer; white-space:nowrap; }
.timer-pill svg.i { width:22px; height:22px; }
.stage[data-ui=ambient] .timer-pill { font-size:var(--t-amb-now); }
.timer-dialog { width:min(460px,94%); max-height:90%; background:var(--surface); color:var(--text); font:var(--t-body) var(--font);
  padding:24px; border:0; border-radius:var(--r-card); box-shadow:var(--shadow-pop); cursor:default; }
.timer-dialog::backdrop { background:var(--backdrop); backdrop-filter:blur(8px); }
.timer-dialog header, .timer-buttons { display:flex; align-items:center; gap:10px; }
.timer-dialog header { justify-content:space-between; font-size:var(--t-sheet); }
.timer-dialog button { border:0; border-radius:var(--r-ctl); min-height:52px; padding:10px 16px; background:var(--chip);
  color:var(--text); font:inherit; cursor:pointer; }
.timer-dialog .timer-buttons { margin-top:14px; flex-wrap:wrap; }
.timer-buttons button { flex:auto; }
.timer-dialog button:disabled { opacity:.5; }
.timer-dialog .dismiss { min-height:72px; background:var(--seg-selected-bg); color:var(--seg-selected-fg); font-weight:600; }
.timer-dialog section { margin-top:18px; overflow-wrap:anywhere; }
.timer-dialog strong { display:block; margin:12px 0; color:var(--tungsten); font-size:var(--t-clock); font-variant-numeric:tabular-nums; }
.timer-dialog .sound { margin-top:18px; font-size:var(--t-sub); }
.top:has(.timer-pill) h1 { flex-shrink:0; max-width:100%; }
@media (max-width: 870px) {
  .top:has(.timer-pill) { gap:6px; }
  .top:has(.timer-pill) .seg button { padding-inline:9px; }
  .top:has(.timer-pill) .timer-pill { padding-inline:10px; gap:4px; }
  .top:has(.timer-pill) .wx { display:none; }
  .top:has(.timer-pill) .right { gap:6px; }
}
`;

export function frameAvailable() { return window.__domosensoFrameShell?.version === 1; }
export function signal(action, shown = []) {
  if (frameAvailable()) window.dispatchEvent(new window.CustomEvent("domosenso-frame-ng", { detail: { version: 1, action, shown } }));
}

function remaining(ctx, item, sample) {
  const { value, attrs } = ctx.state(item.entity);
  if (sample?.state === value) {
    const left = remainingAt(sample, performance.now());
    if (left !== null) return left;
  }
  const end = Date.parse(attrs.finishes_at);
  return value === "active" && Number.isFinite(end) ? Math.ceil((end - Date.now()) / 1000) : seconds(attrs.remaining);
}

export function screenTimers(stage, onModal = () => {}) {
  let ctx, browser, key, alarm, open = false, html, lastSignal, lastAt = 0;
  const dialog = document.createElement("dialog");
  dialog.className = "timer-dialog";
  stage.append(dialog);
  const tick = setInterval(draw, 1000);
  const timers = () => shownDevices(ctx, ctx.config.timers);
  const t = (name) => esc(ctx.t(`card.timers.${name}`));
  const label = item => esc(item.label || item.entity);
  const action = (id, name, disabled = false) => '<button data-do="' + id + '" class="' + id + '"' +
    (disabled ? ' disabled' : '') + '>' + name + '</button>';
  const online = () => ctx.hass.connection?.connected !== false && (!browser || browser.online);

  function panel(item, i) {
    const {value} = ctx.state(item.entity);
    let buttons = t("unavailable");
    if (value === "idle") {
      buttons = QUICK.map(m => '<button data-min="' + m + '" aria-label="' +
        esc(ctx.t("ng.controls.timer_start", {label:item.label || item.entity, count:m})) + '"' +
        (online() ? '' : ' disabled') + '>' + esc(ctx.t("ng.controls.minutes",{count:m})) + '</button>').join("");
    } else if (value === "paused" || value === "active") {
      const op = value === "paused" ? "resume" : "pause";
      buttons = action(op, t(op), !online()) + action("cancel", t("cancel"), !online());
    }
    return '<section data-index="' + i + '">' + label(item) +
      (value === "paused" ? ' · ' + t("paused") : '') +
      (["active","paused"].includes(value) ? '<strong data-left></strong>' : '') +
      '<div class="timer-buttons">' + buttons + '</div></section>';
  }

  function draw() {
    if (!ctx) return;
    const items = timers(), running = [], shown = [];
    let next = null;
    for (const item of items) {
      const sample = browser?.samples.get(item.entity), fact = sample?.timer;
      const state = ctx.state(item.entity).value;
      const active = state === "active" || state === "paused";
      if (active) running.push({ item, state, left:remaining(ctx, item, sample) });
      if (state === "idle" && fact && browser.ringing(fact) && !next) next = { item, fact };
      if (fact?.runId && ((active && state === fact.state) || next?.fact === fact)) {
        shown.push({subjectId:fact.subjectId, runId:fact.runId, state:active ? state : "alarm"});
      }
    }
    alarm = next;
    if (alarm) open = false;
    const top = stage.querySelector(".top .right");
    let pill = top?.querySelector("[data-timer-pill]");
    const display = row => row.left === null ? t("unavailable") : clock(row.left);
    if (top && running.length && !alarm && !open && !browser.nativeBadge()) {
      running.sort((a,b) => Number(a.state === "paused") - Number(b.state === "paused") ||
        (a.left ?? Infinity) - (b.left ?? Infinity));
      if (!pill) {
        pill = document.createElement("button");
        pill.className = "timer-pill";
        pill.dataset.timerPill = "";
        pill.onclick = e => { e.stopPropagation(); show(); };
        top.insertBefore(pill, top.querySelector(".wx, .time"));
      }
      const first = running[0];
      const content = icon("timer") + (first.state === "paused" ? "Ⅱ " : "") + display(first) +
        (running.length > 1 ? " +" + (running.length - 1) : "");
      if (pill.dataset.value !== content) { pill.innerHTML = content; pill.dataset.value = content; }
      pill.setAttribute("aria-label", ctx.t("card.timers.open_controls", {name:first.item.label, time:pill.textContent}));
    } else pill?.remove();

    if (alarm || open) {
      const sound = !browser.managed && [...browser.samples.values()].some(s=>s.timer.alarmDeviceId === null);
      const title = alarm ? t("times_up") : esc(ctx.t("ng.controls.timers"));
      const body = alarm ? '<section>' + label(alarm.item) + '<div class="timer-buttons">' +
        action("dismiss", t("dismiss")) + action("snooze", t("plus_minute"), !online() || ctx.state(alarm.item.entity).value !== "idle") + '</div></section>'
        : items.map(panel).join("") + (sound ? action("sound", t(browser.enabled ? "sound_enabled" : "sound_enable"), !online()) : "");
      const content = '<header><b>' + title + '</b>' + (alarm ? "" : action("close",icon("x"))) + '</header>' +
        (online() ? "" : t("offline")) + body;
      // Bind clicks to the exact run that the person saw, even when a new alarm has the same label.
      const revision = JSON.stringify([content, alarm?.fact.subjectId, alarm?.fact.runId, items.map(t=>t.entity)]);
      if (html !== revision) {
        html = revision;
        dialog.innerHTML = content;
        dialog.setAttribute("aria-label", title);
        dialog.querySelector(".close")?.setAttribute("aria-label",ctx.t("ng.shell.close"));
        dialog.setAttribute("role",alarm ? "alertdialog" : "dialog");
        if (!dialog.open) dialog.showModal();
        dialog.querySelector(".dismiss")?.focus();
      }
      for (const el of dialog.querySelectorAll("[data-left]")) {
        const row = running.find(r=>r.item === items[el.parentElement.dataset.index]);
        if (row) el.textContent = display(row);
      }
    } else if (dialog.open) {
      dialog.close();
      dialog.replaceChildren();
      html = null;
    }

    onModal(!!dialog.open);
    // A document without a reachable Settings page must not take away the escape button.
    const ready = ctx.frame && online() && document.visibilityState !== "hidden" && top;
    const fingerprint = ready ? JSON.stringify(shown) : "";
    if (fingerprint !== lastSignal || (ready && performance.now() - lastAt >= 2800)) {
      if (ready || lastSignal) signal(ready ? "ready" : "release", shown);
      lastSignal = fingerprint;
      lastAt = performance.now();
    }
  }

  function show() { open = true; draw(); }
  dialog.addEventListener("cancel", e => { e.preventDefault(); if (!alarm) { open = false; draw(); } });
  dialog.addEventListener("click", e => {
    e.stopPropagation();
    const button = e.target.closest("button");
    if (!button || button.disabled || !dialog.contains(button)) return;
    const op = button.dataset.do;
    if (alarm) {
      const {item,fact} = alarm;
      if (op !== "dismiss" && op !== "snooze") return;
      browser.dismiss(fact.subjectId, fact.runId, op !== "snooze" ? undefined : () => {
        if (ctx && online() && ctx.state(item.entity).value === "idle") start(item.entity, 1);
      });
      return;
    }
    if (op === "sound") {
      if (browser.enabled) browser.disableSound(); else void browser.enableSound();
      return;
    }
    open = false;
    if (op !== "close" && online()) {
      const item = timers()[button.closest("section").dataset.index];
      const state = ctx.state(item.entity).value;
      if (state === "idle" && QUICK.includes(Number(button.dataset.min))) start(item.entity, Number(button.dataset.min));
      if ((op === "pause" && state === "active") || (op === "resume" && state === "paused") ||
          (op === "cancel" && ["paused","active"].includes(state))) {
        ctx.hass.callService("timer",op === "resume" ? "start" : op,{entity_id:item.entity});
      }
    }
    draw();
  });
  function start(entity_id, minutes) {
    ctx.hass.callService("timer","start",{entity_id,duration:"00:" + String(minutes).padStart(2,"0") + ":00"});
  }
  const visibility = () => draw();
  document.addEventListener("visibilitychange", visibility);
  return {
    show,
    update(c) {
      ctx = c;
      const entities = [...new Set(timers().map(t=>t.entity))].filter(e=>/^timer\.[a-z0-9_]+$/.test(e));
      const revision = JSON.stringify(entities);
      if (revision !== key) {
        key = revision;
        browser?.disconnect();
        browser = null;
        open = false;
        if (entities.length) {
          browser = new TimerBrowser({onChange:draw, acknowledgeInBrowser:true});
          browser.configure(entities.slice(0,16));
          browser.connect();
        }
      }
      if (browser && browser.hass !== ctx.hass) browser.updateHass(ctx.hass);
      else draw();
    },
    destroy() {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", visibility);
      ctx = null;
      browser?.disconnect();
      dialog.remove();
      onModal(false);
      if (lastSignal) signal("release");
    },
  };
}
