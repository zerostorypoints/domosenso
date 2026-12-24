// NG supplies only the presentation. The shared dialog owns all Duty reads,
// permissions and actions, including verification of a write after a timeout.
import { artwork, badge, accent, artBackground, scenes } from "../design/dishwasher-art.js";

import { podiumStyles } from "../design/dishwasher-podium.js";
import { monthlyPodium } from "./dishwasher-podium.js";

const css = `
  dialog { --primary-background-color:var(--bg); --primary-text-color:var(--text);
    --secondary-text-color:var(--muted); --card-background-color:var(--surface);
    --secondary-background-color:var(--chip); --divider-color:var(--line); --primary-color:var(--s1);
    padding:clamp(12px, 3vmin, 32px); font-family:inherit; font-variant-numeric:tabular-nums; }
  header, main, nav, .notice { max-width:1200px; margin-inline:auto; }
  header { justify-content:space-between; }
  h2 { order:-1; letter-spacing:-.04em; }
  nav { background:var(--seg-track); border-radius:32px; padding:4px; }
  nav button, .close, .replay { border:0; border-radius:30px; color:var(--muted); }
  nav button { background:transparent; }
  nav button[aria-pressed=true] { background:var(--surface); color:var(--text); }
  .panel.panorama { background:none; border:0; padding:0; gap:clamp(8px,1.7vh,20px); grid-template-columns:minmax(0,1fr); }
  .receipt, .actions, .legend { display:flex; align-items:center; flex-wrap:wrap; gap:8px; justify-content:space-between; }
  .receipt, .legend { color:var(--muted); font-size:clamp(.9rem,1.8vw,1.2rem); }
  .legend strong { color:var(--text); }
  .receipt strong { color:var(--text); }
  .reward { text-align:center; border-radius:24px; overflow:hidden; background:var(--surface); }
  .reward.illustrated { background:var(--art-bg); color:var(--on-photo); }
  .reward-title { font-size:clamp(1.45rem,4vw,3rem); letter-spacing:-.04em; line-height:1.15;
    padding:clamp(12px,2vh,24px) 12px 0; text-wrap:balance; overflow-wrap:anywhere; }
  .subtitle { font-size:clamp(.93rem,2vw,1.45rem); margin:5px 10px; }
  .reward canvas { mask-image:linear-gradient(transparent, black 12%); width:100%; height:clamp(112px,calc(37dvh - 90px),240px); display:block; }
  .reward:not(.illustrated) { padding-bottom:14px; }
  .board { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,max(21%,135px)),1fr)); gap:clamp(6px,1.6vw,18px); }
  .board .person { position:relative; min-width:0; overflow-wrap:anywhere; display:flex; gap:3px; padding:10px 5px;
    align-items:center; justify-content:center; flex-direction:column; background:var(--surface);
    border:2px solid transparent; border-radius:18px; font-weight:500; font-size:clamp(1rem,2.4vw,1.6rem); }
  .person svg { width:1.45em; height:1.45em; color:var(--accent); }
  .board .person.duty-result:not([aria-pressed=false]), .board .person[aria-pressed=true] { background:color-mix(in srgb,var(--accent) 10%,var(--surface)); border-color:var(--accent); }
  .board .duty-result:not([aria-pressed=false])::after, .board .person[aria-pressed=true]::after { content:"✓"; position:absolute; top:6px; right:10px; color:var(--accent); }
  .board .person .count { font-size:1.55em; font-weight:620; line-height:1.1; }
  .board .pending { font-size:.7em; color:color-mix(in srgb,var(--accent) 48%,var(--text)); }
  .actions .replay { color:var(--text); }
  .actions button { padding-inline:12px; }
  /* Give the measurements room without losing the selected cycle or tally. */
  .panorama:has(details[open]) canvas { height:clamp(72px,calc(100dvh - 620px),180px); }
  .panorama details[open] { flex:1 1 50%; min-width:0; }
  .panorama details[open] .metrics { margin-bottom:4px; }
  .unload-day, .selection { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .unload-day input { color:var(--text); background:var(--surface); border:1px solid var(--line); font:inherit;
    padding:6px 10px; border-radius:12px; min-height:34px; color-scheme:light dark; }
  .selection { justify-content:flex-end; margin-inline-start:auto; }
  .selection button { border-radius:16px; }
  .selection [data-action=confirm-selection] { color:var(--bg); background:var(--text); font-weight:600; padding-inline:24px; }
  .actions .quiet { color:var(--muted); }
  summary { cursor:pointer; padding:12px 0; color:var(--muted); }
  @media (max-width:560px) {
    .board { grid-template-columns:repeat(2,minmax(0,1fr)); }
    nav button, .close { font-size:.9rem; }
    .board .person { padding:6px; }
  }
  @media (min-width:720px) and (min-height:620px) {
    header { display:grid; grid-template-columns:1fr auto 1fr; gap:10px; }
    header nav { grid-row:1; grid-column:2; margin:0; }
    header nav button { padding-inline:clamp(12px,2vw,28px); }
    .close { grid-row:1; grid-column:3; justify-self:end; }
  }
`;

export function panorama({ dialog, theme, config, label, element, button }) {
  // The modal lives outside the app's shadow tree.
  for (const key of ["bg","surface","text","muted","line","s1","good","chip","seg-track","on-photo"]) {
    const token = theme.getPropertyValue("--" + key);
    if (token) dialog.style.setProperty("--" + key, token);
  }
  dialog.style.fontFamily = theme.fontFamily;
  dialog.style.setProperty("--art-bg", artBackground);
  dialog.append(element("style", css + podiumStyles));
  dialog.querySelector("header").append(dialog.querySelector("nav"));
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const race = monthlyPodium({ dialog, config, label, element, motion });
  let receipt, cleanup;
  function dispose() {
    cleanup?.();
    cleanup = null;
  }
  function illustrate(stage, actions, scene, reward) {
    const canvas = element("canvas");
    canvas.setAttribute("aria-hidden", "true");
    stage.classList.add("illustrated");
    stage.append(canvas);
    const paint = artwork(canvas, scene);
    let frame;
    const replay = button(label("replay"), () => {
      if (motion.matches || !receipt || !canvas.isConnected) return;
      receipt.start = performance.now();
      draw();
    }, "replay");
    if (reward) actions.append(replay);
    function draw() {
      window.cancelAnimationFrame(frame);
      replay.hidden = motion.matches;
      if (motion.matches && reward) receipt.start = null;
      const progress = reward && receipt.start != null ? Math.min(1, (performance.now() - receipt.start) / 3000) : 1;
      paint(progress);
      if (progress < 1) frame = window.requestAnimationFrame(draw);
    }
    const observer = new ResizeObserver(() => { if (canvas.isConnected) draw(); });
    observer.observe(canvas);
    motion.addEventListener("change", draw);
    draw();
    cleanup = () => {
      observer.disconnect();
      motion.removeEventListener("change", draw);
      window.cancelAnimationFrame(frame);
    };
  }

  function render(panel, { cycle, eligible, scores, choosing, sending, nameOf, decoratePerson,
    edit, canJoin, withdraw, empty, undo, recorded }) {
    const ids = cycle.claimers ?? [];
    const isEmpty = cycle.status === "empty";
    const id = receipt?.id;
    const reward = id && config.rewards?.[id];
    const personalScene = scenes.includes(reward?.scene) ? reward.scene : undefined;
    const message = personalScene && reward.message;
    const actions = element("div", null, "actions");
    const status = element("div", null, "receipt");
    const heading = element("span");
    heading.dataset.cycleHeading = "";
    heading.dataset.panorama = "";
    status.append(element("strong", label("wash_finished")), heading);
    if (edit?.batch) {
      const day = element("label", label("unload_day"), "unload-day");
      if (edit.finish < edit.today) {
        const input = element("input");
        input.type = "date";
        input.dataset.unloadedOn = "";
        input.min = edit.finish;
        input.max = edit.today;
        input.value = edit.when;
        input.disabled = sending;
        input.addEventListener("change", () => {
          if (input.value >= input.min && input.value <= input.max) edit.date(input.value);
          else input.value = edit.when;
        });
        day.append(input);
      } else day.append(element("strong", label("today")));
      status.append(day);
    }
    const stage = element("div", null, "reward");
    stage.setAttribute("role", "status");
    let title = label("who"), subtitle = label("clean");
    if (isEmpty) {
      title = label("empty_cycle");
      subtitle = label("unchanged");
    } else if (edit?.dirty) {
      title = edit.persons.length ? edit.persons.map(nameOf).join(" · ") : label("undo_question");
      subtitle = label("not_saved");
    } else if (id) {
      const personal = typeof message === "string" && message.trim();
      title = personal || label("thanks");
      subtitle = [!personal && nameOf(id), recorded ? label("plus_one") : label("pending"),
        label("monthly") + " · " + (scores.get(id) ?? "—")].filter(Boolean).join(" · ");
    } else if (ids.length) {
      title = label("done_by");
      subtitle = ids.map(nameOf).join(" · ");
    }
    stage.append(element("h3", title, "reward-title"), element("p", subtitle, "subtitle"));
    const legend = element("div", null, "legend");
    canJoin = canJoin && eligible.some(person => !ids.includes(person.id));
    const prompt = edit?.batch ? "choose_many" : choosing ? "choose" : canJoin ? "join" : ids.length > 1 ? "shared" : "done_by";
    if (!isEmpty) {
      const instruction = element("strong", label(prompt));
      instruction.id = "dishwasher-claim-title";
      legend.append(instruction);
    }
    legend.append(element("span", label("monthly_unloads")));
    const board = element("div", null, "board" + (edit ? " choices" : ""));
    if (edit) {
      board.setAttribute("role", "group");
      board.setAttribute("aria-labelledby", "dishwasher-claim-title");
    }
    const players = [...eligible];
    // Keep the recorded name visible even if the person has since left Duty.
    for (const person of ids) if (!scores.has(person)) players.push({ id: person, name: nameOf(person) });
    for (const [index, person] of players.entries()) {
      const credited = ids.includes(person.id);
      const actionable = edit && (edit.batch || (!credited && (choosing || canJoin)));
      const card = actionable ? button(null, () => edit.pick(person.id, index), credited ? "person duty-result" : "person") :
        element("div", null, credited ? "person duty-result" : "person");
      const count = String(scores.get(person.id) ?? "—");
      if (actionable) {
        card.disabled = sending;
        card.setAttribute("aria-pressed", String(edit.persons.includes(person.id)));
        card.setAttribute("aria-label", [person.name, label("monthly_unloads"), count].join(" · "));
      }
      const scene = config.rewards?.[person.id]?.scene;
      card.style.setProperty("--accent", accent(scene));
      const name = element("span", person.name, "person-name");
      decoratePerson(name, person.id);
      card.append(badge(scene), name, element("span", count, "count"));
      if (credited && !recorded) card.append(element("span", label("pending"), "pending"));
      board.append(card);
      if (credited && withdraw) {
        const cancel = withdraw(person.id);
        cancel.append(" · " + person.name);
        actions.append(cancel);
      }
    }
    if (!players.length) board.append(element("p", label("no_people"), "muted"));
    const details = element("details");
    details.append(element("summary", label("cycle_details")), element("dl", null, "metrics"));
    if (recorded) details.append(element("p", label("recorded") + " · " + recorded, "muted"));
    actions.prepend(details);
    if (empty || undo) actions.append(empty || undo);
    if (edit) {
      const row = element("div", null, "selection");
      function control(action, key, handler, quiet = false) {
        const b = button(label(key), handler, quiet ? "quiet" : "");
        b.dataset.action = action + "-selection";
        b.disabled = sending;
        row.append(b);
      }
      if (edit.dirty) {
        control("cancel", "cancel_selection", edit.cancel, true);
        control("confirm", edit.persons.length ? "confirm_selection" : "confirm_undo", edit.confirm);
      } else if (edit.batch && ids.length) {
        control("undo", "undo_selection", edit.clear, true);
      }
      if (row.childNodes.length) actions.append(row);
    }
    if (choosing || receipt) illustrate(stage, actions, choosing ? "plates" : personalScene, Boolean(receipt));
    panel.classList.add("panorama");
    panel.append(status, stage, legend, board, actions);
  }
  return { render, dispose, observeRace: race.observe, leavePodium: race.leave,
    podium(...args) { cleanup = race.render(...args); },
    reset() { receipt = null; },
    reconcile(cycle) { if (!cycle?.claimers?.includes(receipt?.id)) receipt = null; },
    confirm(id) { receipt = { id, start: performance.now() }; } };
}
