import { test, mock } from "node:test";
import assert from "node:assert/strict";
import "../../testing/dom-env.mjs";
import { createToasts } from "./toasts.js";

test("a toast with ms hides itself", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const el = document.createElement("div");
    const toasts = createToasts(el);
    toasts.show({ key: "t", text: "4:12", sub: "Kitchen", ms: 5000 });
    assert.equal(el.children.length, 1);
    mock.timers.tick(5000);
    assert.equal(el.children.length, 0);
  } finally { mock.timers.reset(); }
});

test("toasts stack by key", () => {
  const el = document.createElement("div");
  const toasts = createToasts(el);
  toasts.show({ key: "a", text: "A" });
  toasts.show({ key: "b", text: "B" });
  assert.deepEqual([...el.children].map((t) => t.dataset.key), ["a", "b"]);
  toasts.clear();
  assert.equal(el.children.length, 0);
});
