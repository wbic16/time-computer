// Headless verification of the Bux Computers front door.
// Loads the REAL web/front.js, the REAL dist/bux.wasm and
// the REAL dist/launch-disk.img in node behind minimal
// DOM/canvas stubs, then:
//   1. boots and confirms the launch disk's door text
//      renders through the page's own render path
//      (lit-pixel count through the phosphor renderer),
//   2. confirms the door canvas carries a click path in,
//   3. presses ENTER and confirms the page navigates
//      to lab.html.
// Exits nonzero on failure.
//
// Usage: node scripts/verify-door.mjs
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';

const wasmBuf = readFileSync(new URL('../dist/bux.wasm', import.meta.url));
const diskBuf = readFileSync(new URL('../dist/launch-disk.img', import.meta.url));
const jsSrc = readFileSync(new URL('../web/front.js', import.meta.url), 'utf8');

// ---------- minimal DOM ----------
class ClassList {
  constructor() { this._s = new Set(); }
  toggle(c, force) {
    if (force === undefined) force = !this._s.has(c);
    if (force) this._s.add(c); else this._s.delete(c);
    return force;
  }
  add(c) { this._s.add(c); }
  remove(c) { this._s.delete(c); }
  contains(c) { return this._s.has(c); }
}
class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.listeners = {};
    this.classList = new ClassList();
    this.dataset = {};
    this.style = {};
    this.innerHTML = '';
    this._text = '';
    this.value = '';
  }
  set className(v) { this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList._s].join(' '); }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  dispatch(t, ev = {}) {
    if (!ev.preventDefault) ev.preventDefault = () => {};
    for (const fn of this.listeners[t] || []) fn(ev);
  }
}
class CanvasEl extends El {
  constructor() {
    super('canvas');
    this.width = 0; this.height = 0;
    const self = this;
    this._ctx = {
      imageSmoothingEnabled: true,
      lastImage: null,
      createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData(img) { this.lastImage = img; },
      drawImage() {},
    };
    this.getContext = () => self._ctx;
  }
}
const byId = {};
const createdCanvases = [];
const documentStub = {
  getElementById(id) { return byId[id] || null; },
  createElement(tag) {
    if (tag === 'canvas') { const c = new CanvasEl(); createdCanvases.push(c); return c; }
    return new El(tag);
  },
  addEventListener(t, fn) { (documentStub._docListeners ||= {}); (documentStub._docListeners[t] ||= []).push(fn); },
  _docListeners: {},
  fullscreenElement: null,
};
for (const id of ['stage', 'status', 'enterlink']) byId[id] = new El('div');

let pendingFrame = null;
globalThis.document = documentStub;
globalThis.location = { href: '' };
globalThis.fetch = async (url) => {
  const buf = String(url).endsWith('.img') ? diskBuf : wasmBuf;
  return {
    ok: true,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
};
globalThis.requestAnimationFrame = (cb) => { pendingFrame = cb; };

// ---------- load the real page script ----------
runInThisContext(jsSrc, { filename: 'front.js' });

function fail(msg) { console.error('FAIL:', msg); process.exit(1); }

for (let i = 0; i < 200 && !byId.status.innerHTML.includes('ENTER'); i++) {
  await new Promise((r) => setImmediate(r));
}
if (!byId.status.innerHTML.includes('ENTER')) {
  fail('door did not boot: ' + byId.status.innerHTML);
}

let ts = 0;
function pump(n) {
  for (let i = 0; i < n; i++) {
    const cb = pendingFrame; pendingFrame = null;
    if (!cb) break;
    ts += 16; cb(ts);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. the door text renders through the page's own path.
// The launch program takes ~4M cycles (~240 frames) to
// draw all sixteen lines. The machine runs on its own
// clock (front.js drives it from a wall-time timer, not
// from this loop — Will's async-frames rule), so the
// gate paints the way a browser does: rAF pumps
// interleaved with real time, until the door is drawn.
// The exact framebuffer count is 4,367 lit pixels (the
// native gate); the phosphor render keeps every lit
// pixel > 0.
let lit = 0;
for (let i = 0; i < 900; i++) {
  pump(1);
  const imgNow = createdCanvases[1] && createdCanvases[1]._ctx.lastImage;
  if (imgNow) {
    lit = 0;
    for (let o = 0; o < imgNow.data.length; o += 4) if (imgNow.data[o] > 0) lit++;
    if (lit >= 4000) break;
  }
  await sleep(10);
}
const img = createdCanvases[1] && createdCanvases[1]._ctx.lastImage;
if (!img) fail('door canvas never rendered');
console.log('lit pixels through the door render path:', lit);
if (lit < 4000) fail('door text not fully drawn: ' + lit);

// 2. the monitor carries a click path in.
const doorCanvas = createdCanvases[0];
if (!doorCanvas || !(doorCanvas.listeners.click || []).length) {
  fail('door canvas has no click listener');
}

// 3. ENTER walks through the door.
for (const fn of documentStub._docListeners.keydown || []) fn({ key: 'Enter' });
if (globalThis.location.href !== 'lab.html') {
  fail('ENTER did not navigate to lab.html (href=' + globalThis.location.href + ')');
}

console.log('PASS: the launch disk draws the door through the real render path, and ENTER enters the lab');
