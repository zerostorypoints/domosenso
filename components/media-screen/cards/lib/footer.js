// The track footer (SPEC-092 §6): the playing track's title and artist, readable from the sofa, and a
// progress bar across the bottom of the music views, with the times at both ends. The position runs on
// from media_position_updated_at as Now playing's does. The parts are exported one by one, so a view
// can place them itself: the track line (title and artist), the progress bar, the time's format and the
// position now. Views whose picture runs along the track's time (Track landscape) show the line alone.

import { positionNow } from "./lyrics.js";

/** "2:31", "1:02:05": the time of a position in seconds. */
export function clockOf(s) {
  const t = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** The player's position now (s), run on from its update while playing, held at the duration; null
 * without a position. */
export function positionAt(player, now = Date.now()) {
  const a = player?.attributes ?? {};
  if (a.media_position === null || a.media_position === undefined) return null;
  const raw = positionNow(a, player.state, now);
  if (raw === null) return null;
  const dur = Number(a.media_duration);
  return Number.isFinite(dur) && dur > 0 ? Math.min(Math.max(0, raw), dur) : Math.max(0, raw);
}

/** What the footer shows for a player at wall time `now` (ms): {title, artist, elapsed, total, frac}.
 * Nothing playing (no player, or no title): all empty, the bar hidden. Without a duration only the
 * elapsed time and no bar (frac null). A position past the duration stops at its end. */
export function footerModel(player, now = Date.now()) {
  const a = player?.attributes ?? {};
  const on = player && (player.state === "playing" || player.state === "paused") && !!a.media_title;
  if (!on) return { title: "", artist: "", elapsed: "", total: "", frac: null };
  const dur = Number(a.media_duration), hasDur = Number.isFinite(dur) && dur > 0;
  const pos = positionAt(player, now);
  return {
    title: String(a.media_title ?? ""), artist: String(a.media_artist ?? ""),
    elapsed: pos === null ? "" : clockOf(pos), total: hasDur ? clockOf(dur) : "",
    frac: hasDur && pos !== null ? pos / dur : null,
  };
}

/** The track line: title in the primary ink, the artist beside it in the secondary, one line cut with
 * "…" (the CSS .tline). fillTrackLine writes a model into it. */
export function trackLine() {
  const el = document.createElement("div");
  el.className = "tline";
  el.innerHTML = `<span class="tt"></span><span class="ta"></span>`;
  return el;
}
export function fillTrackLine(el, m) {
  const tt = el.querySelector(".tt"), ta = el.querySelector(".ta");
  if (tt.textContent !== m.title) tt.textContent = m.title;
  if (ta.textContent !== m.artist) ta.textContent = m.artist;
}

/** The progress bar with the times at both ends (the CSS .tprog); fillProgress hides the bar without
 * a duration (its slot stays) and leaves the elapsed time alone. */
export function progressBar() {
  const el = document.createElement("div");
  el.className = "tprog nodur";
  el.innerHTML = `<div class="tbar"><b></b></div><div class="ttimes"><span class="t0"></span><span class="t1"></span></div>`;
  return el;
}
export function fillProgress(el, m) {
  const width = m.frac === null ? "0%" : `${(m.frac * 100).toFixed(2)}%`;
  const b = el.querySelector(".tbar b");
  if (b.style.width !== width) b.style.width = width;
  el.querySelector(".t0").textContent = m.elapsed;
  el.querySelector(".t1").textContent = m.total;
  el.classList.toggle("nodur", m.frac === null);
}
