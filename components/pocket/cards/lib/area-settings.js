// One area's settings (SPEC-038 §3.9): the content of Settings → Areas → <area>
// (#/settings/areas/<area id>, pages/settings-page.js), a full page with its back to the list. The area
// page's settings button and an area "Main sensor not set" in the Inside / Outside sheet open it too.
//
// Built from the generic setting controls of Settings (DESIGN.md 10.1, 4.7): every setting is a row,
// its name on the left with where its value came from under it, its value on the right as a native
// drop-down (a choice among fixed options is always a drop-down in Settings); a long value wraps under
// the name rather than being cut.
//   - Type: Inside (every area's default) / Outside / Not assigned (hidden from Pocket's views);
//   - Include in checks: a switch, on for every area until the home switches it off; an area off is in
//     no pill, no "What was checked", no advice and not in the home's air (SPEC-038 §3.2). Its type
//     never decides this;
//   - Main sensors: one row per kind of lib/kinds.json, with None, the area's candidates, then
//     eligible devices or sensors from the rest of the home; under a device kind
//     whose chosen device lacks a reading HA does not classify (an air score or index, §3.4), one row
//     per such reading, of that device's unclassified measurement sensors.
// A change shows at once and is saved through ctx.home.set (lib/home-store.js, and for climate Home
// Assistant's area fields); a failure toasts (lib/report.js) and the next update shows what is
// stored. Only an administrator changes anything: for anyone else every drop-down is disabled and a
// line at the top says so.
//
//   renderAreaSettings(ctx, areaId) -> element      updateAreaSettings(el, ctx)

import { KINDS, unclassifiedOf, entityName } from "./kinds.js";
import { sourceKey } from "./home-model.js";
import { reportError } from "./report.js";
import { el, setText, setAttr } from "./page-kit.js";

const TYPES = ["inside", "outside", "none"];

const roomOf = (ctx, id) => ctx.home?.model?.rooms?.find((room) => room.id === id) ?? null;

function save(root, change) {
  const parts = root._aset;
  const run = parts.ctx.home?.set?.(parts.area, change);
  if (!run?.catch) return;
  run.catch(() => reportError(root, "card.pocket.areas.save_error")).finally(() => {
    if (root.isConnected) updateAreaSettings(root, parts.ctx);
  });
}

const UNAVAILABLE_PICK = "unavailable:";

function option(value, text, disabled = false) {
  if (Array.isArray(text)) {
    const group = el("optgroup");
    group.label = value;
    group.append(...text.map(([id, name]) => option(id, name)));
    return group;
  }
  const node = el("option");
  node.value = value;
  node.textContent = text;
  node.disabled = disabled;
  return node;
}

// A setting row (DESIGN.md 4.7). A short choice (a type, the theme, the language): the name and its
// source on the left, the drop-down on the right, one line. A choice of a device or a sensor
// (`stack`), whose names are long: the name, the chosen one under it, the source under that, the same
// three lines in every row, so nothing zig-zags or is cut.
export function pickRow(className = "", { stack = false } = {}) {
  const row = stack
    ? el("label", `row pick stack ${className}`.trim(), `<span class="name"></span><select></select><small></small>`)
    : el("label", `row pick ${className}`.trim(), `<span class="label"><span class="name"></span><small></small></span><select></select>`);
  return { row, name: row.querySelector(".name"), small: row.querySelector("small"), select: row.querySelector("select") };
}

// A sensor's name without its device's name in front (Home Assistant's own lists do the same):
// "Indoor air quality score" under the device "Air monitor", not "Air monitor Indoor air quality score".
function shortName(hass, id, deviceName) {
  const name = entityName(hass, id);
  return deviceName && name.startsWith(`${deviceName} `) ? name.slice(deviceName.length + 1) : name;
}

function fill(select, options, key, holder) {
  if (holder.key === key) return;
  holder.key = key;
  select.replaceChildren(...options.map(([value, text, disabled]) => option(value, text, disabled)));
}

export function renderAreaSettings(ctx, areaId) {
  const root = el("div", "area-settings");
  root.innerHTML = `<p class="hint admin" hidden></p>
    <div class="group type"></div>
    <div class="group kinds"><h3 class="gh"></h3></div>`;
  const parts = { ctx, area: areaId, kinds: [] };
  root._aset = parts;

  parts.type = pickRow("type-row");
  parts.checked = el("div", "row checked-row", `<span class="label"><span class="name"></span><small></small></span><button class="switch" type="button" role="switch"><i></i></button>`);
  root.querySelector(".type").append(parts.type.row, parts.checked);
  parts.checked.querySelector(".switch").addEventListener("click", () => {
    const room = roomOf(parts.ctx, parts.area);
    if (!room || parts.ctx.home?.admin !== true) return;
    parts.shownChecked = !(parts.shownChecked ?? room.checked !== false);
    updateAreaSettings(root, parts.ctx);
    save(root, { checked: parts.shownChecked });
  });
  parts.type.select.addEventListener("change", () => {
    const type = parts.type.select.value;
    if (roomOf(parts.ctx, parts.area)?.type === type) return;
    parts.shownType = type;
    save(root, { type });
  });

  for (const kind of KINDS) {
    const entry = { kind, main: pickRow("", { stack: true }), readings: [], readingsKey: null };
    entry.main.row.dataset.kind = kind.id;
    entry.main.select.addEventListener("change", () => {
      const main = roomOf(parts.ctx, parts.area)?.main?.[kind.id];
      const homeCandidates = parts.ctx.home?.model?.homeCandidates?.[kind.id];
      const choice = entry.main.select.value || null;
      const candidate = main?.candidates.find((c) => c.id === choice) ?? homeCandidates?.find((c) => c.id === choice);
      save(root, { kind: kind.id, choice, readings: choice ? { ...(candidate?.readings ?? {}) } : {} });
    });
    entry.host = el("div", "readings");
    root.querySelector(".kinds").append(entry.main.row, entry.host);
    parts.kinds.push(entry);
  }
  updateAreaSettings(root, ctx);
  return root;
}

export function updateAreaSettings(root, ctx) {
  const parts = root._aset;
  if (!parts) return;
  parts.ctx = ctx;
  const room = roomOf(ctx, parts.area);
  const admin = ctx.home?.admin === true;
  const hint = root.querySelector(".admin");
  hint.hidden = admin;
  setText(hint, ctx.t("card.pocket.areas.admin_only"));
  if (!room) return;

  setText(root.querySelector(".kinds .gh"), ctx.t("card.pocket.areas.main_sensors"));
  const type = parts.type;
  setText(type.name, ctx.t("card.pocket.areas.type"));
  fill(type.select, TYPES.map((t) => [t, ctx.t(`card.pocket.areas.types.${t}`)]), ctx.lang, type);
  // A picked type shows at once; the store's answer takes over when it arrives.
  if (parts.shownType !== undefined && room.type === parts.shownType) parts.shownType = undefined;
  const shown = (parts.shownType !== undefined ? parts.shownType : room.type) ?? "inside";
  if (type.select.value !== shown) type.select.value = shown;
  type.select.disabled = !admin;
  setText(type.small, room.typeSource ? ctx.t(sourceKey(room.typeSource)) : "");

  // A switched value shows at once; the store's answer takes over when it arrives.
  if (parts.shownChecked !== undefined && (room.checked !== false) === parts.shownChecked) parts.shownChecked = undefined;
  const checked = parts.shownChecked ?? room.checked !== false;
  const sw = parts.checked.querySelector(".switch");
  setText(parts.checked.querySelector(".name"), ctx.t("card.pocket.areas.checked"));
  setText(parts.checked.querySelector("small"), room.checkedSource === "default"
    ? ctx.t("card.pocket.areas.checked_hint") : ctx.t(sourceKey(room.checkedSource)));
  setAttr(sw, "aria-checked", String(checked));
  setAttr(sw, "aria-label", ctx.t("card.pocket.areas.checked"));
  sw.disabled = !admin;

  for (const entry of parts.kinds) drawKind(root, parts, entry, room, ctx, admin);
}

function drawKind(root, parts, entry, room, ctx, admin) {
  const { kind, main: row } = entry;
  const main = room.main?.[kind.id] ?? { candidates: [], readings: {} };
  const homeCandidates = ctx.home?.model?.homeCandidates?.[kind.id] ?? [];
  const localIds = new Set(main.candidates.map((c) => c.id));
  const otherCandidates = homeCandidates.filter((c) => !localIds.has(c.id));
  const choiceElsewhere = otherCandidates.some((c) => c.id === main.choice);
  // A moved automatic choice stays unavailable until the person explicitly selects it elsewhere.
  const movedAutoChoice = main.source === "auto" && main.missing && choiceElsewhere;
  setText(row.name, ctx.t(`card.pocket.areas.kind.${kind.id}`));
  const options = [["", ctx.t("card.pocket.areas.none")]];
  if (main.candidates.length) options.push([ctx.t("card.pocket.areas.this_area"), main.candidates.map((c) => [c.id, c.name])]);
  if (otherCandidates.length) options.push([ctx.t("card.pocket.areas.rest_of_home"), otherCandidates.map((c) => [c.id, c.name])]);
  // Keep showing explicit assignments outside the candidate list, including missing devices.
  if (main.choice && !localIds.has(main.choice) && !choiceElsewhere) {
    options.push([main.choice, main.missing ? `${main.name} · ${ctx.t("card.pocket.areas.missing")}` : main.name ?? main.choice]);
  }
  if (movedAutoChoice) options.push([UNAVAILABLE_PICK, `${main.name} · ${ctx.t("card.pocket.areas.missing")}`, true]);
  fill(row.select, options, JSON.stringify([ctx.lang, options]), row);
  const value = movedAutoChoice ? UNAVAILABLE_PICK : main.choice ?? "";
  if (row.select.value !== value) row.select.value = value;
  row.select.disabled = !admin;
  let src = movedAutoChoice ? "" : ctx.t(sourceKey(main.source));
  if (!main.choice && main.candidates.length > 1) src = ctx.t("card.pocket.areas.choose", { count: main.candidates.length });
  else if (!main.choice && !main.candidates.length) src = ctx.t("card.pocket.areas.no_candidates");
  setText(row.small, src);

  // Readings the chosen device has no device class for (§3.4): what the device lacks by class, not
  // what is still unpicked, so a picked reading keeps its row.
  const device = !movedAutoChoice && main.choice && !main.choice.startsWith("entity:") ? main.choice : null;
  const candidate = main.candidates.find((c) => c.id === device) ?? otherCandidates.find((c) => c.id === device);
  const byClass = candidate?.readings ?? {};
  const missing = kind.pick === "device" && device ? kind.readings.filter((r) => !byClass[r.id]) : [];
  const pickable = device ? unclassifiedOf(ctx.hass, device) : [];
  const shown = missing.length && pickable.length ? missing : [];
  const key = JSON.stringify([shown.map((r) => r.id), pickable]);
  if (key !== entry.readingsKey) {
    entry.readingsKey = key;
    entry.readings = shown.map((reading) => {
      const pick = pickRow("sub", { stack: true });
      pick.row.dataset.reading = reading.id;
      fill(pick.select, [["", ctx.t("card.pocket.areas.none")], ...pickable.map((id) => [id, shortName(ctx.hass, id, main.name)])], key, pick);
      pick.select.addEventListener("change", () => {
        const current = roomOf(parts.ctx, parts.area)?.main?.[kind.id];
        const readings = { ...(current?.readings ?? {}) };
        if (pick.select.value) readings[reading.id] = pick.select.value;
        else delete readings[reading.id];
        save(root, { kind: kind.id, choice: current?.choice ?? device, readings });
      });
      return { reading, ...pick };
    });
    entry.host.replaceChildren(...entry.readings.map((r) => r.row));
  }
  for (const pick of entry.readings) {
    setText(pick.name, ctx.t(`card.pocket.trend.reading.${pick.reading.id}`));
    setText(pick.small, ctx.t("card.pocket.areas.reading_of", { device: main.name ?? "" }));
    const v = main.readings?.[pick.reading.id] ?? "";
    if (pick.select.value !== v) pick.select.value = v;
    pick.select.disabled = !admin;
  }
}
