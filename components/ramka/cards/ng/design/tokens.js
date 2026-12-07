// Ramka NG design tokens: the only place a colour or a size is written. Values follow the
// design system's Colour and Type tables (v12-unified, v13-modes); a theme changes tokens only.
export const TOKENS = {
  night: {
    "--bg": "#18191C", "--card": "#232428", "--chip": "#303136", "--line": "rgba(255,255,255,.07)",
    "--text": "#F4F3EF", "--muted": "#9D9FA7", "--faint": "#6C6E76",
    "--tungsten": "#FFB25B", "--alert": "#FF6257", "--raised": "#F2C14E", "--good": "#6FCF97",
    "--s1": "#5b8def", "--s2": "#f5c542", "--s3": "#4fd1b5", "--out": "#8fd3ff",
    "--shadow-card": "0 10px 30px rgba(0,0,0,.22)", "--shadow-pop": "0 30px 80px rgba(0,0,0,.45)",
    "--shadow-ctl": "0 2px 8px rgba(0,0,0,.18)", "--current": "#303136", "--shadow-current": "none",
    "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(8,9,12,.5)",
  },
  day: {
    "--bg": "#E7E9EC", "--card": "#FFFFFF", "--chip": "#EEF0F3", "--line": "rgba(20,22,30,.08)",
    "--text": "#1A1B1F", "--muted": "#646872", "--faint": "#7A7D85",
    "--tungsten": "#B8650A", "--alert": "#D63B2F", "--raised": "#A87700", "--good": "#1E9E5A",
    "--s1": "#3b6fd6", "--s2": "#c99500", "--s3": "#1fa98c", "--out": "#4aa3e0",
    "--shadow-card": "0 1px 2px rgba(20,22,30,.06), 0 12px 28px rgba(20,22,30,.08)", "--shadow-pop": "0 30px 80px rgba(20,22,30,.25)",
    "--shadow-ctl": "0 2px 8px rgba(20,22,30,.12)", "--current": "#FFFFFF", "--shadow-current": "0 4px 14px rgba(20,22,30,.08)",
    "--on-photo": "#FFFFFF", "--scrim": "rgba(0,0,0,.55)", "--backdrop": "rgba(231,233,236,.55)",
  },
  scale: {
    "--v-hero": "96px", "--v-l": "64px", "--v-m": "48px", "--v-s": "32px", "--v-xs": "24px",
    "--t-h1": "30px", "--t-title": "18px", "--t-body": "16px", "--t-sub": "14px", "--t-cap": "13px",
    "--t-amb-title": "34px", "--t-amb-pill": "20px", "--t-amb-now": "22px",
    "--t-lead": "17px", "--t-ctl": "15px", "--t-rail": "11.5px", "--t-sheet": "24px",
    "--gap": "14px", "--r-card": "22px", "--r-ctl": "14px",
  },
};

const FONT_STACK = {
  geist: '"Geist", system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  own: 'var(--ramka-own-font, system-ui), system-ui, sans-serif',
};

const decls = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v};`).join(" ");

// Placement changes sizes, never places: the clock is 30 in the Dashboard, 64 in Ambient, 84 across the room.
export const clockSize = (ui, placement) => (ui === "ambient" ? (placement === "far" ? 84 : 64) : 30);

// The font setting picks the stack (geist, system, own); without one the Ramka's own Geist.
export function tokenCss(theme, ui, placement, font = "geist") {
  const colours = theme === "light" ? TOKENS.day : TOKENS.night;
  return `:host { ${decls(colours)} ${decls(TOKENS.scale)} --t-clock: ${clockSize(ui, placement)}px; --font: ${fontStack(font || "geist")}; }`;
}

// A constructable stylesheet where the environment has one; otherwise an object carrying the same text.
export function tokenSheet(theme, ui, placement, font) {
  const css = tokenCss(theme, ui, placement, font);
  if (typeof CSSStyleSheet === "function" && "replaceSync" in CSSStyleSheet.prototype) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      sheet.cssText = css;
      return sheet;
    } catch { /* fall through */ }
  }
  return { cssText: css, cssRules: [] };
}

export const fontStack = (font) => FONT_STACK[font] ?? FONT_STACK.system;

// The installed files carry a version query on their import URL; the font URL keeps it so a new
// version is never served from a stale cache.
export function fontFace(font, base) {
  if (font !== "geist") return "";
  const url = new URL("Geist-Variable.woff2", base).href + new URL(import.meta.url).search;
  return `@font-face { font-family: "Geist"; font-weight: 100 900; font-style: normal; font-display: swap; src: url("${url}") format("woff2"); }`;
}
