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
  for (const [, before, body] of css.matchAll(/([^{}\n;`]*)\{([^{}]*)\}/g)) {
    const selector = before.trim();
    if (!selector || /svg/.test(selector) || !/[\w-]+\s*:/.test(body)) continue;
    const of = (name) => body.match(new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+)`))?.[1].trim();
    const size = of("font-size"), weight = of("font-weight"), fill = of("background") ?? of("background-color");
    if (size && /\dpx/.test(size) && !/var\(--/.test(size)) out.push(`size ${selector}`);
    if (size && /var\(--v-/.test(size) && !/\bsmall$|\.u$/.test(selector) && !(Number(weight) <= 300)) out.push(`weight ${selector}`);
    if (fill && /color-mix\([^;]*--(alert|good|raised|tone)\b/.test(fill)) out.push(`fill ${selector}`);
  }
  return out;
}
