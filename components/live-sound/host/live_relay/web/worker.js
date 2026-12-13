// Owns the WebSocket so painting on the main thread never delays receipt (SPEC-084 §5). Started
// from a Blob of this file's text, so it imports nothing. Types 1 and 4: at most one post per
// (board, type) per page tick. A tick arms every (board, type); the first frame of an armed one is
// posted at once (no wait for the next display frame), a later one is held, newest wins, and the
// next tick flushes what is held. Types 2 and 3 are posted at once (the page groups type 2 by grid
// step; every type-3 event matters).
// Messages in: {url} | {tick} | {close}. Out: {open: bool} | {msg: ArrayBuffer, at: epoch ms}.

let ws = null;
let closed = false;
let delay = 500;
let timer = null;
let url = "";
const slots = new Map(); // held: key -> {msg, at}
let armed = false;       // a tick has come since start or close
const sent = new Set();  // keys posted since the last tick

const epochNow = () => performance.timeOrigin + performance.now();

function retry() {
  if (closed) return;
  clearTimeout(timer);
  timer = setTimeout(connect, delay);
  delay = Math.min(delay * 2, 8000);
}

function connect() {
  if (closed) return;
  try {
    ws = new WebSocket(url);
  } catch {
    ws = null; // a bad URL or a blocked origin throws at once: try again later
    retry();
    return;
  }
  ws.binaryType = "arraybuffer";
  ws.onopen = () => { delay = 500; postMessage({ open: true }); };
  ws.onmessage = (e) => {
    if (!(e.data instanceof ArrayBuffer) || e.data.byteLength < 38) return;
    const u = new Uint8Array(e.data);
    const type = u[22];
    const at = epochNow();
    if (type === 2 || type === 3) postMessage({ msg: e.data, at }, [e.data]);
    else {
      const key = `${Array.from(u.subarray(12, 18)).join(".")}|${type}`;
      if (armed && !sent.has(key)) {
        sent.add(key);
        postMessage({ msg: e.data, at }, [e.data]);
      } else slots.set(key, { msg: e.data, at });
    }
  };
  ws.onclose = () => {
    ws = null;
    postMessage({ open: false });
    retry();
  };
  ws.onerror = () => { try { ws.close(); } catch { /* already closing */ } };
}

onmessage = (e) => {
  const d = e.data;
  if (d.url) { url = d.url; closed = false; delay = 500; clearTimeout(timer); connect(); }
  else if (d.tick) {
    armed = true;
    sent.clear();
    const out = [...slots];
    slots.clear();
    for (const [key, o] of out) { sent.add(key); postMessage(o, [o.msg]); }
  } else if (d.close) {
    closed = true;
    clearTimeout(timer);
    if (ws) ws.close();
    slots.clear();
    armed = false;
    sent.clear();
  }
};
