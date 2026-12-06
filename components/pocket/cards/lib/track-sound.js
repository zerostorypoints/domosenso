// Media's Sound view, the stream (SPEC-068 amendment, 2026-12-06): what the media screen's Sound view
// shows, in four equal tiles: the format (codec and bit depth, else lossless or lossy), the bitrate now,
// the dynamics now (the room's crest: the audio sensor's peak minus its level, eased as the screen does,
// lib/media-screen/dynamics.js, on a bar from squeezed to open) and the room level now. A tile whose
// sensor is missing or unknown shows a dash; the album's DR is not shown: Home Assistant has no source
// for it (SPEC-067 research), and the crest is not comparable to DR.
//
//   renderTrackSound(ctx) -> {el, update(ctx, listening)}   (listening: sensor.<prefix>_listening's attributes)
//   hasTrackSound(hass, listening) -> boolean                 something to show

import { CREST_MAX, Crest } from "./media-screen/dynamics.js";
import { bitDepth, codecWord, isLossy, kbps } from "./media-screen/format.js";
import { el, number, setAttr, setText } from "./page-kit.js";

const value = (hass, id) => {
  const s = id ? hass?.states?.[id]?.state : undefined;
  return s === undefined || ["unknown", "unavailable", ""].includes(String(s)) ? null : s;
};

export const hasTrackSound = (hass, listening = {}) =>
  ["codec", "bitrate", "peak", "room_level"].some((key) => listening[key] && hass?.states?.[listening[key]]);

export const STYLE = `
  .media .stream[hidden] { display: none; }
  .media .stream { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--square-min, 140px), 100%), 1fr));
                   grid-auto-rows: 1fr; gap: 8px; margin-top: 12px; }
  .media .stream > div { box-sizing: border-box; width: 100%; min-height: 92px; padding: 12px; border-radius: 16px;
                         background: var(--card); border: 1px solid var(--line); display: flex; flex-direction: column;
                         justify-content: space-between; gap: 6px; overflow-wrap: break-word; }
  .media .stream b { font-size: 24px; font-weight: 650; font-variant-numeric: tabular-nums; }
  .media .stream b small { font-size: 13px; font-weight: 500; color: var(--mut); margin-left: 3px; }
  .media .stream span { font-size: 12.5px; color: var(--mut); }
  .media .stream .gauge { position: relative; height: 6px; border-radius: 3px; background: var(--chip); }
  .media .stream .gauge i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; background: var(--acc); }
  .media .stream .ends { display: flex; justify-content: space-between; font-size: 11px; color: var(--mut); }
`;

const TILES = ["format", "bitrate", "crest", "level"];

export function renderTrackSound(ctx) {
  const root = el("div", "stream", TILES.map((k) => `<div class="${k}"><span class="k"></span><b></b>${k === "crest"
    ? '<span class="gauge"><i></i></span><span class="ends"><span></span><span></span></span>' : '<span class="sub"></span>'}</div>`).join(""));
  const parts = { ctx, crest: new Crest() };
  const $ = (s) => root.querySelector(s);

  const update = (next, listening) => {
    parts.ctx = next;
    const { t, hass } = next;
    root.hidden = !listening || !hasTrackSound(hass, listening);
    if (root.hidden) return;
    const dash = t("card.pocket.format.none");
    const codec = value(hass, listening.codec);
    const bits = bitDepth(codec);
    setText($(".format .k"), t("card.pocket.track.format"));
    setText($(".format b"), codecWord(codec) || dash);
    setText($(".format .sub"), bits ? t("card.pocket.track.bits", { value: bits })
      : codec ? t(isLossy(codec) ? "card.pocket.track.lossy" : "card.pocket.track.lossless") : "");
    setText($(".bitrate .k"), t("card.pocket.track.bitrate_now"));
    const rate = kbps(value(hass, listening.bitrate));
    setText($(".bitrate b"), rate || dash);
    setText($(".bitrate .sub"), "");
    // Both readings or none: a missing one must not count as 0 dB (that reads as a squeezed track).
    const lv = Number.parseFloat(value(hass, listening.level));
    const pk = Number.parseFloat(value(hass, listening.peak));
    const crest = Number.isFinite(lv) && Number.isFinite(pk) ? parts.crest.feed(lv, pk, Date.now()) : null;
    setText($(".crest .k"), t("card.pocket.track.crest_now"));
    setText($(".crest b"), Number.isFinite(crest) ? t("card.pocket.sound.db", { value: number(next, crest, 0) }) : dash);
    $(".crest .gauge i").style.width = `${Number.isFinite(crest) ? ((100 * crest) / CREST_MAX).toFixed(1) : 0}%`;
    setText($(".crest .ends span:first-child"), t("card.pocket.track.squeezed"));
    setText($(".crest .ends span:last-child"), t("card.pocket.track.open_sound"));
    setAttr($(".crest .gauge"), "aria-hidden", "true");
    const level = Number.parseFloat(value(hass, listening.room_level));
    setText($(".level .k"), t("card.pocket.track.level_now"));
    setText($(".level b"), Number.isFinite(level) ? t("card.pocket.sound.db", { value: number(next, level, 0) }) : dash);
    setText($(".level .sub"), "");
  };
  update(ctx, null);
  return { el: root, update, parts };
}
