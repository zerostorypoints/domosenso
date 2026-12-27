// The design system's type and colour rules, read from a source's CSS, so that a new screen follows them
// from the start (docs/design/ramka-redesign/v12-unified/DESIGN-SYSTEM.md, Type and Colour). The tokens
// keep the sizes and the colours; these rules are about how they are used:
//   size    a text's size comes from a token (or is relative to one, in em)
//   weight  a value (--v-*) is light: its rule says font-weight 200 to 300
//   fill    a state colours the value or a thin mark, never the surface behind them
// Text inside a drawing (a selector with svg) is in the drawing's own units and is left out.
export function lookProblems(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  // A size kept in a property of the file's own counts as what it stands for.
  const own = Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;{}]+)/g)].map((m) => [m[1], m[2]]));
  for (const [, before, body] of css.matchAll(/([^{}\n;`]*)\{([^{}]*)\}/g)) {
    const selector = before.trim();
    if (!selector || /svg/.test(selector) || !/[\w-]+\s*:/.test(body)) continue;
    const of = (name) => body.match(new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+)`))?.[1].trim();
    const said = of("font-size"), size = said?.replace(/var\((--[\w-]+)\)/g, (all, name) => (/^--[tv]-/.test(name) ? all : own[name] ?? all)), weight = of("font-weight"), fill = of("background") ?? of("background-color");
    if (size && /\dpx/.test(size) && !/var\(--/.test(size)) out.push(`size ${selector}`);
    if (size && /var\(--v-/.test(size) && !/\bsmall$|\.u$/.test(selector) && !(Number(weight) <= 300)) out.push(`weight ${selector}`);
    // Sized by the screen instead of a token: from 4 % of its width or 5.5 % of its height on it is a value.
    const large = size && !/var\(--[tv]-/.test(size) && [...size.matchAll(/([\d.]+)cq(w|h)/g)].some(([, n, side]) => n >= (side === "w" ? 4 : 5.5));
    // A rule that only resizes (upright, narrow) keeps the weight its element has from another rule.
    const last = selector.match(/\.[\w-]+(?=[^\s.]*$)/)?.[0];
    const light = weight ? Number(weight) <= 300 : !!last && [...css.matchAll(/([^{}\n;`]*)\{([^{}]*)\}/g)].some(([, s, b]) => s.trim().endsWith(last) && Number(b.match(/font-weight:\s*(\d+)/)?.[1]) <= 300);
    if (large && !light) out.push(`weight ${selector}`);
    // The system's weights are whole hundreds (a light value may be tuned between 200 and 300); one between them is a look of its own.
    else if (Number(weight) > 300 && (weight % 100 || weight > 700)) out.push(`odd weight ${selector}`);
    if (fill && /color-mix\([^;]*--(alert|good|raised|tone)\b/.test(fill)) out.push(`fill ${selector}`);
  }
  return out;
}
