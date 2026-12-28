// Draws html into an element by patching what changed instead of replacing it: the nodes that stay
// keep their identity, so a tap that lands while a light fades or a position ticks still reaches the
// button it began on (a replaced button swallows the click). Children are matched by position and
// tag, which is enough for the controls' markup, whose lists change in content more than in shape.
export function morph(parent, html) {
  const t = document.createElement("template");
  t.innerHTML = html;
  syncChildren(parent, t.content);
}

// The same for one element that is there already, from its whole markup.
export function morphElement(el, html) {
  const t = document.createElement("template");
  t.innerHTML = html;
  const next = t.content.firstElementChild ?? t.content.children[0];
  if (next.localName !== el.localName) { el.replaceWith(next); return; }
  syncAttrs(el, next);
  syncChildren(el, next);
}

function syncChildren(from, to) {
  const want = [...to.childNodes];
  want.forEach((b, i) => {
    const a = from.childNodes[i];
    if (!a) from.append(b);
    else if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) from.replaceChild(b, a);
    else if (a.nodeType === 1) { syncAttrs(a, b); syncChildren(a, b); }
    else if (a.data !== b.data) a.data = b.data;
  });
  while (from.childNodes.length > want.length) from.lastChild.remove();
}

function syncAttrs(a, b) {
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
}
