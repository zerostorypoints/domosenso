// The knob's per-room settings as the settings card edits them: the integration's store shape
// (domosenso_knob store.py) and the patches the card sends to `domosenso_knob/settings/update`.
// Plain ES module: no imports, no DOM.
//
//   {areas: {<area id>: {visible, position, views, media_player, scenes, actions, zones, on_scenes}},
//    home_actions: [{entity_id, label, icon, confirm}], radar: {enabled, entity_id}}
//
// A patch is deep-merged by the integration: objects merge, lists replace, null puts a field back to
// its default. `merge` here is the same rule, so the card shows a change before the answer comes.

export const VIEWS = ["media", "light", "climate"];
export const AREA_DEFAULTS = { visible: true, position: 0, views: VIEWS, media_player: null, scenes: null, actions: [],
  zones: [], on_scenes: {} };
// The firmware's limits (SPEC-059): quick actions per list, scenes per area, the Light app's
// targets (the room's light and its zones).
export const MAX_ACTIONS = 12;
export const MAX_SCENES = 24;
export const MAX_TARGETS = 6;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function merge(data, patch) {
  const out = structuredClone(data ?? {});
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (value === null) delete out[key];
    else if (isObject(value)) out[key] = merge(isObject(out[key]) ? out[key] : {}, value);
    else out[key] = structuredClone(value);
  }
  return out;
}

export function areaSettings(settings, id) {
  return { ...AREA_DEFAULTS, ...(settings?.areas?.[id] ?? {}) };
}

// The areas by their position, then in the integration's order: the model's sort (model.py
// knob_areas), so the card lists them as the knob shows them.
export function orderedAreas(areas, settings) {
  return areas.map((area, index) => ({ area, index, position: areaSettings(settings, area.id).position }))
    .sort((a, b) => a.position - b.position || a.index - b.index)
    .map((entry) => entry.area);
}

// `list` with the item at `from` moved by `delta` (-1 up, +1 down); the same list at an end.
export function moved(list, from, delta) {
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return list.slice();
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

// Moving one area renumbers them all, 0...n-1, so the stored positions are the shown order.
export function movePatch(areas, settings, id, delta) {
  const ids = orderedAreas(areas, settings).map((a) => a.id);
  const order = moved(ids, ids.indexOf(id), delta);
  return { areas: Object.fromEntries(order.map((areaId, position) => [areaId, { position }])) };
}

// The area's views with one switched, in the fixed order.
export function viewsWith(views, view, on) {
  const set = new Set(views);
  if (on) set.add(view); else set.delete(view);
  return VIEWS.filter((v) => set.has(v));
}

// The scene rows: the chosen ones in their order (a chosen scene that is gone stays, so it can be
// taken off), then the area's others in the default order. `null` is every scene, in that order,
// up to MAX_SCENES: the knob takes no more (the integration cuts the rest), so those show off.
export function sceneRows(available, chosen) {
  const label = new Map(available.map((s) => [s.id, s.label]));
  if (chosen == null) return available.map((s, i) => ({ id: s.id, label: s.label, on: i < MAX_SCENES, gone: false }));
  const rows = chosen.map((id) => ({ id, label: label.get(id) ?? id, on: true, gone: !label.has(id) }));
  for (const s of available) if (!chosen.includes(s.id)) rows.push({ id: s.id, label: s.label, on: false, gone: false });
  return rows;
}

// The explicit list a change makes of the area's scenes: from `null`, the first MAX_SCENES (what
// the knob shows), so unticking one of many never sends a list the integration would cut.
export function chosenScenes(available, chosen) {
  return chosen == null ? available.slice(0, MAX_SCENES).map((s) => s.id) : chosen.slice();
}

// The list with one scene switched; unticking the last one is `null` (all scenes, the default):
// an empty list would leave the knob's Lights tap with nothing.
export function toggledScenes(available, chosen, id) {
  const list = chosenScenes(available, chosen);
  const next = list.includes(id) ? list.filter((s) => s !== id) : [...list, id].slice(0, MAX_SCENES);
  return next.length ? next : null;
}

export function movedScene(available, chosen, id, delta) {
  const list = chosenScenes(available, chosen);
  return moved(list, list.indexOf(id), delta);
}

// A new quick action as the store keeps it: the label is the entity's name, no icon, no confirm.
export function newAction(entityId, label) {
  return { entity_id: entityId, label: label || entityId, icon: null, confirm: false };
}

// The patch that stores a list of actions: the apartment's (`home`) or an area's.
export function actionsPatch(list, actions) {
  return list === "home" ? { home_actions: actions } : { areas: { [list]: { actions } } };
}

// The Light app's zones: the lights it offers after the room's own light, in order. `zones` is a
// list, so a patch replaces it whole.
export function zonesPatch(areaId, zones) {
  return { areas: { [areaId]: { zones } } };
}

// The lights a zone can be added from: every light but the room's own and the zones already there.
export function zoneChoices(lights, roomLight, zones) {
  return (lights || []).filter((id) => id !== roomLight && !(zones || []).includes(id));
}

// The scene a tap "on" activates for one target; `null` (Default) removes that light's entry only:
// the integration merges `on_scenes` (store.py _MERGED_FIELDS), as `merge` above does.
export function onScenePatch(areaId, light, scene) {
  return { areas: { [areaId]: { on_scenes: { [light]: scene || null } } } };
}
