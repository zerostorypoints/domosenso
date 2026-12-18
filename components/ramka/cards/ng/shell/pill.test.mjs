import { test } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { makeContext } from "../core/context.js";
import { attentionItems, pillAction, pillHtml, pillLabel, markCompact, PILL_CSS, PILL_MAX_CHARS } from "./pill.js";
import { HEADER_CSS } from "./header.js";
import { TOKENS } from "../design/tokens.js";

const item = (key, since, more = {}) => ({ key, icon: "mdi:alert", label_key: "ng.attention.wind", vars: {}, page: null, sheet: null, since, ...more });
const ctxOf = (items, attention = "sensor.r_attention") => makeContext({
  hass: { language: "en", states: { "sensor.r_attention": { state: String(items.length), attributes: { items } } } },
  config: { attention }, navigate() {}, openSheet() {}, size: { w: 1180, h: 820 } });

test("items come in the order they started; an item without a label is left out", () => {
  const items = [item("b", "2026-12-06T19:00:00Z"), item("a", "2026-12-06T18:00:00Z"), { key: "x" }];
  assert.deepEqual(attentionItems(ctxOf(items)).map((i) => i.key), ["a", "b"]);
});

test("no attention sensor or no items: no pill", () => {
  assert.deepEqual(attentionItems(ctxOf([], null)), []);
  assert.equal(pillHtml(ctxOf([]), []), "");
  assert.equal(pillAction([]), null);
});

test("one item leads to its page, else its sheet; more open the list", () => {
  assert.deepEqual(pillAction([item("a", null, { page: "air" })]), { page: "air" });
  assert.deepEqual(pillAction([item("a", null, { sheet: "warnings" })]), { sheet: "warnings" });
  assert.deepEqual(pillAction([item("a", null), item("b", null)]), { sheet: "attn" });
});

test("the label is escaped", () => {
  const ctx = ctxOf([]);
  const html = pillHtml(ctx, [{ ...item("a", null), label_key: "ng.attention.air", vars: { room: "<b>", value: 1 } }]);
  assert.match(html, /&lt;b&gt; CO₂ 1/);
});

test("the label: one item its own short label, more '{count} alerts'", () => {
  const ctx = ctxOf([]);
  assert.deepEqual(pillLabel(ctx, [item("a", null)]), { text: "Wind warning", count: 1, compact: false });
  assert.deepEqual(pillLabel(ctx, [item("a", null), item("b", null)]), { text: "2 alerts", count: 2, compact: false });
  const html = pillHtml(ctx, [item("a", null), item("b", null), item("c", null)]);
  assert.match(html, /<span class="lbl">3 alerts<\/span><span class="n">3<\/span>/);
  assert.doesNotMatch(html, /class="dot"/);
  assert.doesNotMatch(html, /data-compact/);
});

test("a label too long to fit whole: icon and count only, never cut mid-word", () => {
  const ctx = ctxOf([]);
  const long = { ...item("a", null), label_key: "ng.attention.contact", vars: { name: "The terrace door by the kitchen", minutes: 10 } };
  const l = pillLabel(ctx, [long]);
  assert.ok(l.text.length > PILL_MAX_CHARS);
  assert.equal(l.compact, true);
  assert.match(pillHtml(ctx, [long]), /data-compact/);
  const css = (sel) => PILL_CSS.match(new RegExp(`(^|\\})\\s*${sel.replace(/[.[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "m"))?.[2] ?? "";
  assert.match(css(".attn[data-compact] .lbl"), /display:\s*none/);
  assert.match(css(".attn[data-compact] .n"), /display:\s*inline/);
  assert.doesNotMatch(PILL_CSS, /ellipsis/);
});

test("markCompact: a label overflowing on screen turns the pill compact", () => {
  const host = document.createElement("div");
  host.innerHTML = pillHtml(ctxOf([]), [item("a", null)]);
  const lbl = host.querySelector(".lbl");
  Object.defineProperty(lbl, "clientWidth", { value: 80 });
  Object.defineProperty(lbl, "scrollWidth", { value: 80, configurable: true });
  markCompact(host);
  assert.ok(!host.querySelector(".attn").hasAttribute("data-compact"));
  Object.defineProperty(lbl, "scrollWidth", { value: 140 });
  markCompact(host);
  assert.ok(host.querySelector(".attn").hasAttribute("data-compact"));
});

test("markCompact: a page title cut short beside the pill turns the pill compact", () => {
  const host = document.createElement("div");
  host.innerHTML = `<h1>Sunday 6 December</h1>${pillHtml(ctxOf([]), [item("a", null)])}`;
  const h1 = host.querySelector("h1");
  Object.defineProperty(h1, "clientWidth", { value: 60 });
  Object.defineProperty(h1, "scrollWidth", { value: 300 });
  markCompact(host);
  assert.ok(host.querySelector(".attn").hasAttribute("data-compact"));
});

test("proportions: a filled coral pill, dark text; in Ambient its icon and count bold at the alert size, as tall as the clock's capitals", () => {
  const rule = (css, sel) => css.match(new RegExp(`(^|\\})\\s*${sel.replace(/[.[\]="]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "m"))?.[2] ?? "";
  const height = (r) => r.match(/(?:^|[;\s])height:\s*([^;]+);/)?.[1].trim();
  assert.equal(height(rule(HEADER_CSS, ".cbtn")), "var(--h-ctl)");
  assert.equal(height(rule(PILL_CSS, ".attn")), "var(--h-ctl)");
  assert.match(rule(PILL_CSS, ".attn"), /font-size:\s*var\(--t-body\)/);
  assert.match(rule(PILL_CSS, ".attn"), /background:\s*var\(--alert\)/);
  assert.match(rule(PILL_CSS, ".attn"), /color:\s*var\(--on-alert\)/);
  assert.match(rule(PILL_CSS, ".attn"), /font-weight:\s*600/);
  assert.match(rule(PILL_CSS, ".attn svg.i"), /width:\s*18px;\s*height:\s*18px/);
  // The label clips sideways only: its line is taller than the type, so a descender (the g of
  // "Living room") is never cut at the bottom (the browser scene header-hub-one).
  assert.match(rule(PILL_CSS, ".attn .lbl"), /line-height:\s*1\.25/);
  const amb = rule(PILL_CSS, '.stage[data-ui="ambient"] .attn');
  assert.equal(height(amb), "var(--h-amb-alert)");
  assert.match(amb, /font-size:\s*var\(--t-amb-alert\)/);
  assert.match(amb, /font-weight:\s*700/);
  assert.match(rule(PILL_CSS, '.stage[data-ui="ambient"] .attn svg.i'), /width:\s*1em;\s*height:\s*1em/);
  assert.equal(TOKENS.scale["--attn-bg"], undefined);
});

test("in Ambient the pill is its icon and the count, never the words; the Dashboard keeps the label", () => {
  const items = [item("a", null), item("b", null)];
  const amb = { ...ctxOf(items), ui: "ambient" };
  const html = pillHtml(amb, items);
  assert.match(html, /data-compact/);
  assert.match(html, /<span class="n">2<\/span>/);
  assert.match(html, /aria-label="2 alerts"/);
  assert.doesNotMatch(pillHtml({ ...ctxOf([item("a", null)]), ui: "dashboard" }, [item("a", null)]), /data-compact/);
  assert.doesNotMatch(PILL_CSS, /\.dot/);
});

test("one routine Hub condition opens actions, takes less space and never tones down a mixed alarm", () => {
  const leaf = {page:"plants", icon:"mdi:watering-can", label:"Fern", notice:{kind:"plants.dry", attention:"glance", severity:"info", hub:{attention:"glance"}}};
  assert.deepEqual(pillAction([leaf]), {sheet:"attn"});
  assert.match(pillHtml(ctxOf([]), [leaf]), /data-routine/);
  assert.match(pillHtml(ctxOf([]), [leaf]), /data-compact/);
  assert.doesNotMatch(pillHtml(ctxOf([]), [leaf, {notice:{attention:"alarm"}}]), /data-routine/);
});
