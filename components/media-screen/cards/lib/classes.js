// Screen classes (SPEC-065, the descriptor of SPEC-063): what a layout needs to know about a screen.
// Text sizes follow the viewing angle: the reference is the tested 12.3" bar at 3 m, where the title
// is 136 px, the artist 100 px and the quiet line 60 px (judged from the sofa, 2026-12-05). Another
// class scales them by (its far distance / 3 m) x (the reference pixel pitch / its pixel pitch), as
// SPEC-063's type scale does; what then does not fit the height is dropped or moved.
// The table mirrors components/media-screen/classes/*.yaml (a test keeps them equal).

export const CLASSES = {
  'bar-1920x720': { size: [1920, 720], diagonal_in: 12.3, viewing_distance_m: [2, 3] },
  'bar-1920x480': { size: [1920, 480], diagonal_in: 8.8, viewing_distance_m: [3, 4] },
};

export const DEFAULT_CLASS = 'bar-1920x720';
const REF = { title: 136, artist: 100, quiet: 60 };

/** Pixel pitch in mm. */
export function pitch(cls) {
  const [w, h] = cls.size;
  return (cls.diagonal_in * 25.4) / Math.hypot(w, h);
}

/** The geometry a layout draws with, for a class id (an unknown id gives the reference class). */
export function geometry(id) {
  const ref = CLASSES[DEFAULT_CLASS];
  const cls = CLASSES[id] || ref;
  const [w, h] = cls.size;
  const factor = (cls.viewing_distance_m[1] / ref.viewing_distance_m[1]) * (pitch(ref) / pitch(cls));
  const title = Math.round(REF.title * factor), artist = Math.round(REF.artist * factor), quiet = Math.round(REF.quiet * factor);
  const padTop = Math.round(84 * h / 720), padBottom = Math.round(70 * h / 720), gap = Math.round(20 * factor);
  const room = h - padTop - padBottom;
  const stacked = title * 1.02 + gap + artist * 1.05;
  const artistBesideTitle = stacked > room;
  const showQuiet = !artistBesideTitle && stacked + 30 * factor + quiet <= room;
  return {
    // The cover's square is the screen's height; the picture keeps a margin from the screen's edges
    // (24 px at 720, judged on the real screen 2026-12-05) so the background shows around it.
    width: w, height: h, cover: h, inset: Math.round(24 * h / 720), fieldWidth: w - h, factor,
    title, artist, quiet, gap,
    side: Math.round(96 * w / 1920), padTop, padBottom,
    showQuiet, artistBesideTitle,
  };
}
