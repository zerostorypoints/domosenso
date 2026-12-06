// What this track is (SPEC-068): Media's format line under the album, in the media screen's words
// ("FLAC 24-bit · 2 117 kbps"), and the track sheet it opens (the sheet kind "track"): format, bit
// depth, bitrate, the dynamics now (the room's crest: peak minus level of the audio sensor, labelled as
// the room's) and the genre with its source when the home has one. Nothing is invented: a row whose
// sensor is missing or unknown is not shown.
//
//   formatOf(hass, listening) -> {codec, depth, kbps, crest, genre, genreSource}   ('' or null unknown)
//   formatLine(ctx, info) -> string ('' when nothing is known)
//   render(ctx, spec) / update(el, ctx)       spec = {kind: "track", prefix, title}

import { bitDepth, codecWord, isLossy, kbps } from "./media-screen/format.js";
import { CREST_MAX } from "./media-screen/dynamics.js";
import { mediaScreenOf } from "./listening.js";
import { el, number, setText } from "./page-kit.js";

const value = (hass, id) => {
  const s = id ? hass?.states?.[id]?.state : undefined;
  return s === undefined || ["unknown", "unavailable", ""].includes(String(s)) ? null : s;
};

export function formatOf(hass, listening = {}) {
  const codec = value(hass, listening.codec);
  const level = Number.parseFloat(value(hass, listening.level));
  const peak = Number.parseFloat(value(hass, listening.peak));
  const crest = Number.isFinite(level) && Number.isFinite(peak) ? Math.min(CREST_MAX, Math.max(0, peak - level)) : null;
  const genreId = listening.genre;
  return {
    codec: codecWord(codec), depth: isLossy(codec) ? null : bitDepth(codec), kbps: kbps(value(hass, listening.bitrate)),
    crest, genre: value(hass, genreId) ?? "", genreSource: hass?.states?.[genreId]?.attributes?.source ?? "",
  };
}

export function formatLine(ctx, info) {
  const codec = info.codec && info.depth ? ctx.t("card.pocket.track.codec_depth", { codec: info.codec, depth: info.depth }) : info.codec;
  return [codec, info.kbps, info.genre].filter(Boolean).join(" · ");
}

const STYLE = `
  .track { padding: 0 4px 12px; }
  .track h3 { margin: 4px 0 12px; font-size: 17px; font-weight: 600; }
  .track .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 52px;
                border-top: 1px solid var(--line); font-size: 15px; overflow-wrap: break-word; }
  .track .row[hidden] { display: none; }
  .track .row span:last-child { color: var(--mut); text-align: right; }
  .track .row small[hidden] { display: none; }
  .track .row small { display: block; font-size: 12.5px; color: var(--mut); }
  .track .say { color: var(--mut); font-size: 15px; margin: 20px 0; }
`;
const ROWS = ["format", "depth", "bitrate", "crest", "genre"];

export function render(ctx, spec) {
  const root = el("div", "track", `<style>${STYLE}</style><h3></h3>${ROWS.map((r) => `<div class="row ${r}"><span class="name"><span class="n"></span><small hidden></small></span><span class="v"></span></div>`).join("")}<p class="say"></p>`);
  root._track = { ctx, spec };
  update(root, ctx);
  return root;
}

export function update(root, ctx) {
  const parts = root._track;
  parts.ctx = ctx;
  const { t, hass } = ctx;
  setText(root.querySelector("h3"), t("card.pocket.track.title"));
  const screen = mediaScreenOf(hass);
  const info = formatOf(hass, screen?.listening);
  const shown = {
    format: info.codec,
    depth: info.depth ? t("card.pocket.track.bits", { value: info.depth }) : "",
    bitrate: info.kbps,
    crest: Number.isFinite(info.crest) ? t("card.pocket.sound.db", { value: number(ctx, info.crest, 0) }) : "",
    genre: info.genre,
  };
  for (const key of ROWS) {
    const row = root.querySelector(`.row.${key}`);
    row.hidden = !shown[key];
    setText(row.querySelector(".n"), t(`card.pocket.track.${key}`));
    const small = row.querySelector("small");
    small.hidden = !(key === "crest" || (key === "genre" && info.genreSource));
    if (!small.hidden) setText(small, key === "crest" ? t("card.pocket.track.crest_note") : t("card.pocket.track.per", { source: info.genreSource }));
    setText(row.querySelector(".v"), shown[key]);
  }
  const say = root.querySelector(".say");
  say.hidden = ROWS.some((key) => shown[key]);
  setText(say, t("card.pocket.track.none"));
}
