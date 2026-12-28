// Which machine of a room is shown how (SPEC-101): what is on, and in what state, on one screen, however many
// there are. The page (pages/appliances.js) and Ambient (pages/ambient-appliances.js) share it; it knows no kind.
//
//   layoutOf(machines, {far, most, fit}) -> {large, tiles, names, more}
//
// large: with its moving picture, at most three; tiles: a still picture and its state; names: at rest, by name; more:
// at rest and only counted. Each machine is in exactly one. Up to three machines all are large, in the inputs' order.
// far: Ambient. most: how many large ones the screen has room for. fit: how many names of a list
// stand beside the number, for a view with a line of a given length.

const LARGE = 3, SMALL_ROOM = 6;
// What a room is made for. Past it the machines at rest become a number.
const ROOM = 12;

const RANK = { error: 0, done: 1, paused: 1, running: 2, delayed: 3, playing: 3, cooling: 3, heating: 3, warming: 3, drying: 3, fan: 3, auto: 3, showing: 3 };
const REST = 4;
// A machine that is not heard of rests, unless its run is still open.
export const rank = (m) => (m.state === "offline" && m.since && !m.finished ? RANK.running : RANK[m.state] ?? REST);
export const isOn = (m) => rank(m) < REST;

export function layoutOf(machines, { far = false, most = LARGE, fit = null } = {}) {
  const none = { large: [], tiles: [], names: [], more: [] };
  if (machines.length <= LARGE) return { ...none, large: [...machines] };
  const all = [...machines].sort((a, b) => rank(a) - rank(b)), on = all.filter(isOn), rest = all.filter((m) => !isOn(m));
  const small = all.length <= SMALL_ROOM;
  if (on.length && on.length <= Math.min(most, LARGE)) {
    if (far) return { ...none, large: on, ...byName(rest, Math.max(1, ROOM - on.length), fit) };
    if (small) return { ...none, large: on, tiles: rest };
  }
  // Nothing is on: all are equal, as many as the room is made for.
  if (!on.length) return { ...none, tiles: all.slice(0, ROOM), ...byName(all.slice(ROOM), ROOM, fit) };
  if (small && !far) return { ...none, tiles: all };
  return { ...none, tiles: on, ...byName(rest, Math.max(1, ROOM - on.length), fit) };
}

// The number takes the place of a name, so it never stands for a single machine that had one.
function byName(rest, places, fit) {
  const n = Math.min(rest.length <= places ? rest.length : places - 1, Math.max(0, fit?.(rest) ?? Infinity));
  return { names: rest.slice(0, n), more: rest.slice(n) };
}

// How many columns give n tiles in a room of w by h the most of it; a tile is best a little wider than high,
// and a last row with holes costs room too.
// wide: no tile narrower than that, as long as there may be fewer columns.
export function columnsFor(n, w, h, wide = 0) {
  let best = 1, most = 0;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    if (c > 1 && w / c < wide) continue;
    const size = Math.min(w / c, h / rows * 1.25) * (1 - 2.2 * (rows * c - n) / (rows * c));
    if (size > most + .5) { most = size; best = c; }
  }
  return best;
}
