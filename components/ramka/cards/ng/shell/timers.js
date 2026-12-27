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
.timer-dialog :disabled { opacity:.5; }
.timer-dialog[aria-busy=true] header b::after { content:" …"; color:var(--tungsten); }
.timer-dialog .dismiss { min-height:72px; background:var(--seg-selected-bg); color:var(--seg-selected-fg); font-weight:600; }
.timer-dialog section { margin-top:18px; overflow-wrap:anywhere; }
.timer-dialog strong { display:block; margin:12px 0; color:var(--tungsten); font-size:var(--t-clock); font-variant-numeric:tabular-nums; }
.timer-dialog .duration { display:flex; gap:10px; margin-top:8px; }
.timer-dialog .duration label { flex:1; min-width:0; font-size:var(--t-sub); }
.timer-dialog input { width:100%; min-height:52px; margin-top:5px; border:1px solid var(--muted); box-sizing:border-box;
  border-radius:var(--r-ctl); background:var(--chip); text-align:center; font:600 var(--t-title) var(--font); color:var(--text); }
.timer-dialog .hint { font-size:var(--t-sub); margin-top:8px; }
.timer-dialog .start, .timer-dialog .confirm { background:var(--seg-selected-bg); color:var(--seg-selected-fg); }
.timer-dialog .sound { margin-top:18px; font-size:var(--t-sub); }
.top:has(.timer-pill) h1 { flex-shrink:0; max-width:100%; }
@media (max-width: 870px) {
  .top:has(.timer-pill) { gap:6px; }
  .top:has(.timer-pill) .seg button { padding-inline:9px; }
  .top:has(.timer-pill) .timer-pill { padding-inline:10px; gap:4px; }
  .top:has(.timer-pill) .wx { display:none; }
  .top:has(.timer-pill) .right { gap:6px; }
  /* In portrait the routine count, timer and two switches can share one row. */
  .top:has(.timer-pill) .attn[data-routine] { min-width:44px; padding-inline:5px; gap:4px; }
  .top:has(.timer-pill):has([data-routine]) :is(h1, .time) { font-size:min(22px, var(--t-h1)); }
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

// Same limits as Frame. Never coerce malformed fields to a different duration.
const units = ["hours", "minutes", "seconds"];
function duration(section) {
  const parts = units.map(name => section.querySelector('[name="' + name + '"]').value);
  if (!parts.every(v => /^\d{0,2}$/.test(v))) return 0;
  const [h, m, s] = parts.map(Number);
  const total = h * 3600 + m * 60 + s;
  return m < 60 && s < 60 && total <= 86400 ? total : 0;
}

function revisionOf(core) {
  const attrs = core?.attributes;
  // HA's frontend and REST timestamps can have different precision.
  return JSON.stringify([core?.state, core?.context?.id, Date.parse(core?.last_updated),
    attrs?.finishes_at, attrs?.remaining, attrs?.duration]);
}

export function screenTimers(stage, onModal = () => {}) {
  let ctx, browser, key, alarm, open = false, html, lastSignal, lastAt = 0;
  let edit, pending, changed = false;
  const drafts = new Map();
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

  const text = (key, args) => esc(ctx.t(`ng.timer.${key}`, args));
  const core = entity => ctx.hass.states[entity];
  const current = choice => ctx && open && online() && choice.connection === ctx.hass.connection &&
    choice.user === ctx.hass.user?.id && timers().some(t => t.entity === choice.entity) &&
    revisionOf(core(choice.entity)) === choice.revision;
  function select(entity) {
    return { entity, revision:revisionOf(core(entity)), connection:ctx.hass.connection, user:ctx.hass.user?.id };
  }

  function picker(item) {
    const presets = QUICK.map(m => '<button data-min="' + m + '" aria-label="' +
      esc(ctx.t("ng.controls.timer_start", {label:item.label || item.entity, count:m})) + '"' +
      (online() ? '' : ' disabled') + '>' + esc(ctx.t("ng.controls.minutes",{count:m})) + '</button>').join("");
    const fields = units.map(name => '<label>' + text(name) + '<input name="' + name +
      '" type="text" inputmode="numeric" autocomplete="off" placeholder="00"' + (online() ? '' : ' disabled') + '></label>').join("");
    return '<div class="timer-buttons">' + presets + '</div><p>' + text("custom") + '</p>' +
      '<div class="duration">' + fields + '</div><div class="hint">' + text("range") + '</div>' +
      '<div class="timer-buttons">' + (edit ? action("keep", text("keep")) : "") +
      action("start", t("start"), true) + '</div>';
  }

  function panel(item, i) {
    const value = core(item.entity)?.state;
    const running = value === "paused" || value === "active";
    let controls = t("unavailable");
    if (edit?.duration) {
      controls = text("question") + '<div class="timer-buttons">' + action("keep", text("keep")) +
        action("confirm", text("confirm", {time:clock(edit.duration)})) + '</div>';
    } else if (value === "idle" || edit) {
      controls = picker(item);
    } else if (running) {
      const op = value === "paused" ? "resume" : "pause";
      controls = '<div class="timer-buttons">' + action(op, t(op), !online()) +
        action("replace", text("replace"), !online()) + action("cancel", t("cancel"), !online()) + '</div>';
    }
    return '<section data-index="' + i + '">' + label(item) +
      (value === "paused" ? ' · ' + t("paused") : '') +
      (running ? '<strong data-left></strong>' : '') + controls + '</section>';
  }

  function invalidate() {
    pending = edit = null;
    drafts.clear();
    changed = true;
  }

  async function checkedStart(choice) {
    pending = choice;
    draw();
    // Check the server as well as the live view. A second client can restart
    // the same helper before its state event has reached this screen.
    let fresh;
    try {
      if (current(choice)) fresh = await ctx.hass.callApi("GET", "states/" + choice.entity);
    } catch { /* a failed read must never authorise replacement */ }
    if (pending !== choice || !ctx) return;
    pending = null;
    if (current(choice) && revisionOf(fresh) === choice.revision) {
      open = false;
      start(choice.entity, choice.duration);
    } else invalidate();
    draw();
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
    if (!open) { pending = edit = null; drafts.clear(); changed = false; }
    if ((edit && !current(edit)) || (pending && !current(pending))) invalidate();
    for (const [entity, draft] of drafts) {
      if (!current(draft)) { drafts.delete(entity); html = null; }
    }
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
        // A phone keeps it beside the bell (shell/header.js .acts).
        const acts = top.querySelector(".acts");
        if (acts) acts.prepend(pill); else top.insertBefore(pill, top.querySelector(".wx, .time"));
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
      const selected = edit && items.findIndex(item => item.entity === edit.entity);
      const body = alarm ? '<section>' + label(alarm.item) + '<div class="timer-buttons">' +
        action("dismiss", t("dismiss")) + action("snooze", t("plus_minute"), !online() || ctx.state(alarm.item.entity).value !== "idle") + '</div></section>'
        : changed ? '<p role="status">' + text("changed") + '</p>'
        : edit ? panel(items[selected], selected)
        : items.map(panel).join("") + (sound ? action("sound", t(browser.enabled ? "sound_enabled" : "sound_enable"), !online()) : "");
      const content = '<header><b>' + title + '</b>' + (alarm ? "" : action("close",icon("x"))) + '</header>' +
        (online() ? "" : t("offline")) + body;
      // Bind clicks to the exact run that the person saw, even when a new alarm has the same label.
      const revision = JSON.stringify([content, !!pending, alarm?.fact.subjectId, alarm?.fact.runId, items.map(t=>[t.entity, !edit && revisionOf(core(t.entity))])]);
      if (html !== revision) {
        html = revision;
        const active = dialog.getRootNode().activeElement;
        const focused = active?.closest("section[data-index]")?.dataset.index;
        const cursor = focused && dialog.contains(active) && active.tagName === "INPUT"
          ? {entity:items[focused]?.entity, name:active.name, start:active.selectionStart, end:active.selectionEnd}
          : null;
        dialog.innerHTML = content;
        // Another helper may have changed mid-entry. Restore by helper, never by row.
        for (const section of dialog.querySelectorAll("section[data-index]")) {
          if (!section.querySelector(".duration")) continue;
          const entity = items[section.dataset.index].entity;
          const draft = drafts.get(entity);
          if (draft) {
            for (const input of section.querySelectorAll("input")) input.value = draft.fields[input.name];
            section.querySelector(".start").disabled = !online() || !duration(section);
          }
          if (draft && entity === cursor?.entity && !pending) {
            const input = section.querySelector('[name="' + cursor.name + '"]');
            input.focus({preventScroll:true});
            input.setSelectionRange(cursor.start, cursor.end);
          }
        }
        dialog.setAttribute("aria-busy", String(!!pending));
        if (pending) {
          for (const control of dialog.querySelectorAll("input, button:not(.keep):not(.close)")) {
            control.disabled = true;
          }
        }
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
  // Even before the first digit, focus belongs to this helper and HA session.
  // A disconnected or replaced draft must not receive the next keystroke.
  function rememberDraft(e) {
    if (e.target.tagName !== "INPUT") return;
    const section = e.target.closest("section");
    if (!section || pending || !online()) return;
    const entity = timers()[section.dataset.index].entity;
    const fields = Object.fromEntries([...section.querySelectorAll("input")].map(el => [el.name, el.value]));
    drafts.set(entity, {...select(entity), fields});
    section.querySelector(".start").disabled = !duration(section);
  }
  dialog.addEventListener("focusin", rememberDraft);
  dialog.addEventListener("input", rememberDraft);
  dialog.addEventListener("click", e => {
    e.stopPropagation();
    const button = e.target.closest("button");
    if (!button || button.disabled || !dialog.contains(button)) return;
    const op = button.dataset.do;
    if (alarm) {
      const {item,fact} = alarm;
      if (op !== "dismiss" && op !== "snooze") return;
      browser.dismiss(fact.subjectId, fact.runId, op !== "snooze" ? undefined : () => {
        if (ctx && online() && ctx.state(item.entity).value === "idle") start(item.entity, 60);
      });
      return;
    }
    if (pending && op !== "close" && op !== "keep") return;
    if (op === "sound") {
      if (browser.enabled) browser.disableSound(); else void browser.enableSound();
      return;
    }
    if (op === "close") open = false;
    else if (op === "keep") {
      drafts.delete(edit.entity);
      pending = edit = null;
    } else if (op === "confirm") {
      if (edit?.duration) void checkedStart(edit);
      return;
    } else if (online()) {
      const item = timers()[button.closest("section").dataset.index];
      if (!item) return;
      const state = core(item.entity)?.state;
      const running = state === "active" || state === "paused";
      if (op === "replace" && running) edit = select(item.entity);
      else if (op === "start" || button.dataset.min) {
        const minutes = Number(button.dataset.min);
        const time = op === "start" ? duration(button.closest("section")) : QUICK.includes(minutes) && minutes * 60;
        if (!time) return;
        if (edit && current(edit)) edit.duration = time;
        else if (!edit && state === "idle") {
          void checkedStart({...select(item.entity), duration:time});
          return;
        } else invalidate();
      } else if ((op === "pause" && state === "active") || (op === "resume" && state === "paused") ||
          (op === "cancel" && running)) {
        open = false;
        ctx.hass.callService("timer",op === "resume" ? "start" : op,{entity_id:item.entity});
      }
    }
    draw();
  });
  function start(entity_id, time) {
    const duration = [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
      .map(part => String(part).padStart(2,"0")).join(":");
    ctx.hass.callService("timer","start",{entity_id,duration});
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
