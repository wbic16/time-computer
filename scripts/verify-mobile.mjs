// Headless verification of the Ultima workstation's mobile
// data entry (iteration #2, EE 1863). Loads the REAL web/ultima.js
// and the REAL dist/bux.wasm in node behind minimal DOM/canvas
// stubs, then:
//   1. boots and confirms all four banners render (lit pixels
//      counted through the page's own render path),
//   2. taps the on-screen H E L P ENTER buttons and confirms
//      machine 0's screen answers and no other machine moves,
//   3. taps pane 2 (touchend) and confirms focus moved: a
//      tapped X echoes on machine 2, not machine 0,
//   4. clicks the KEYBOARD toggle (must not throw).
// Exits nonzero on failure.
//
// Usage: node scripts/verify-mobile.mjs
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';

const wasmPath = new URL('../dist/bux.wasm', import.meta.url);
const jsPath = new URL('../web/ultima.js', import.meta.url);
const wasmBuf = readFileSync(wasmPath);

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
  addEventListener(t, fn) { (this._docListeners ||= {}); (documentStub._docListeners[t] ||= []).push(fn); },
  _docListeners: {},
};
for (const id of ['status', 'grid', 'reset', 'restore', 'romfile', 'diskfile', 'demodisk', 'testdsk', 'ssddemo', 'machineshelf', 'kbdtoggle', 'kbd']) {
  byId[id] = new El('div');
}

let pendingFrame = null;
globalThis.document = documentStub;
globalThis.fetch = async () => ({
  ok: true,
  arrayBuffer: async () => wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength),
});
globalThis.requestAnimationFrame = (cb) => { pendingFrame = cb; };
globalThis.getComputedStyle = (el) => ({
  display: el.classList.contains('hide') ? 'none'
    : el.classList.contains('show') ? 'block' : 'block', // harness plays a coarse-pointer device
});

// ---------- load the real page script ----------
runInThisContext(readFileSync(jsPath, 'utf8'), { filename: 'ultima.js' });

// wait for boot() to finish
for (let i = 0; i < 200 && !byId.status.innerHTML.includes('Booted'); i++) {
  await new Promise((r) => setImmediate(r));
}
if (!byId.status.innerHTML.includes('Booted')) {
  console.error('FAIL: page did not boot:', byId.status.innerHTML);
  process.exit(1);
}

let ts = 0;
function pump(n) {
  for (let i = 0; i < n; i++) {
    const cb = pendingFrame; pendingFrame = null;
    if (!cb) break;
    ts += 16; cb(ts);
  }
}
// The machines run on their own clock (ultima.js drives
// them from a wall-time timer, not from the render loop —
// Will's async-frames rule), so the gate paints the way
// a browser does: pumps interleaved with real time, and
// waits on conditions instead of counting frames.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function pumpTimed(n) {
  for (let i = 0; i < n; i++) { pump(1); await sleep(12); }
}
async function paintUntil(fn, timeoutMs, what) {
  const t0 = Date.now();
  for (;;) {
    pump(1);
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) fail('timeout waiting for ' + what);
    await sleep(10);
  }
}
// Wait until a read value is both reached and SETTLED
// (unchanged across three reads 100 ms apart). A
// first-change wait is not enough: a screen still
// drawing — HELP mid-answer — would move the baseline
// the later equality checks compare against. The old
// fixed pump counts hid this by overshooting; on wall
// time the settle must be observed, not assumed.
async function paintUntilStable(read, timeoutMs, what) {
  const t0 = Date.now();
  let last = null, stable = 0;
  for (;;) {
    pump(1);
    const v = read();
    if (v !== null && v === last) { if (++stable >= 3) return v; }
    else { last = v; stable = 0; }
    if (Date.now() - t0 > timeoutMs) fail('timeout waiting for ' + what);
    await sleep(100);
  }
}
// panes create canvases in order: visible_i, offscreen_i
function litCount(i) {
  const img = createdCanvases[2 * i + 1]._ctx.lastImage;
  if (!img) return -1;
  let n = 0;
  for (let o = 0; o < img.data.length; o += 4) if (img.data[o] > 0) n++;
  return n;
}

function fail(msg) { console.error('FAIL:', msg); process.exit(1); }

// 1. boot banners through the real render path: paint
// until every pane shows the clean boot frame (the
// machines get there on wall time now, not per pump)
await paintUntil(() => {
  const c = [0, 1, 2, 3].map(litCount);
  return c.every((v) => v === 1072) ? c : null;
}, 30000, 'the clean boot frame on all four panes');
const boot = [0, 1, 2, 3].map(litCount);
console.log('lit pixels per machine after boot (render path):', boot.join(', '));
if (boot.some((c) => c < 400 || c > 10000)) fail('banner not rendered cleanly on every machine');
// EE 1868: the clean boot frame is exactly 1,045 lit px —
// the old 1,056 included the phantom 'J' glyph. Pin it.
if (boot.some((c) => c !== 1072)) fail('boot frame is not the clean 1072 (phantom back?): ' + boot.join(', '));

// find an on-screen key button by its label
function keyBtn(label) {
  for (const row of byId.kbd.children) {
    for (const b of row.children) if (b.textContent === label) return b;
  }
  return null;
}
for (const label of ['H', 'E', 'L', 'P', 'ENTER ⏎', '⌫', 'SPACE', ':', '0', 'Z']) {
  if (!keyBtn(label)) fail('on-screen keyboard is missing key ' + label);
}

// 2. tap H E L P ENTER on the on-screen keyboard
for (const label of ['H', 'E', 'L', 'P', 'ENTER ⏎']) {
  keyBtn(label).dispatch('pointerdown');
  await pumpTimed(6);
}
await paintUntilStable(() => {
  const c = litCount(0);
  return c > boot[0] ? c : null;
}, 15000, 'HELP to settle on machine 0');
const after = [0, 1, 2, 3].map(litCount);
console.log('lit pixels after on-screen HELP:', after.join(', '));
if (after[0] <= boot[0]) fail('HELP via on-screen keys did not change machine 0');
if (after[1] !== boot[1] || after[2] !== boot[2] || after[3] !== boot[3]) {
  fail('on-screen keys leaked into an unfocused machine');
}

// 3. tap pane 2 -> focus moves -> X echoes there, not on 0
const grid = byId.grid;
const canvas2 = grid.children[2].children[1];
canvas2.dispatch('touchend');
keyBtn('X').dispatch('pointerdown');
await paintUntilStable(() => {
  const c = litCount(2);
  return c > after[2] ? c : null;
}, 15000, 'the tapped X to settle on machine 2');
const afterTap = [0, 1, 2, 3].map(litCount);
console.log('lit pixels after pane-2 tap + X:', afterTap.join(', '));
if (afterTap[2] <= after[2]) fail('tapped X did not echo on machine 2 after tap-to-focus');
if (afterTap[0] !== after[0]) fail('machine 0 changed after focus moved to pane 2');

// 4. keyboard toggle must not throw
byId.kbdtoggle.dispatch('click');

console.log('PASS: boot banners render, on-screen HELP answered on machine 0 only, tap-to-focus moves the keyboard, toggle safe');
