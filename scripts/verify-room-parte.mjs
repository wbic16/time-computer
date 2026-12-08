// Part E of the Room gate, as its own process (the
// Part D pattern: room.js in the MAIN context behind
// the stub DOM, for the same measured reason).
//
// Will's rule (2026-12-08): "make sure frames run
// async, do not bind simulated computer frame rates
// to the visualizer." For the ?local=1 LocalBox this
// gate proves the three consequences:
//
//   1. Sim-rate invariance — the local machine's
//      cycle advance over a fixed wall window agrees
//      whether the visualizer paints at full rate,
//      at a throttled rate, or NEVER.
//   2. No-drive — zero emulator steps originate from
//      the paint loop. Instrumented the Part D way:
//      the harness's WebAssembly.instantiate hands
//      the page a stand-in exports object whose
//      ultima_run_frame is a counting wrapper (the
//      real exports are read-only and defeat Proxy
//      substitution), and every call made while the
//      harness is inside a pumped paint is counted.
//      The LocalBox's own framesRun counter must
//      agree with the ABI counter exactly.
//   3. Latest-wins — with paints stalled mid-draw,
//      the producer finishes the launch door alone;
//      a single paint afterwards shows the newest
//      frame whole (phosphor > 4000), no catch-up
//      burst of stale frames.
//
// Usage: node scripts/verify-room-parte.mjs
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';

function fail(msg) { console.error('FAIL:', msg); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeoutMs, what) {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    if (Date.now() - t0 > timeoutMs) fail('timeout waiting for ' + what);
    await sleep(100);
  }
}

const roster = JSON.parse(readFileSync(new URL('../web/lab-roster.json', import.meta.url), 'utf8'));
const hosting = JSON.parse(readFileSync(new URL('../web/lab-hosting.json', import.meta.url), 'utf8'));
const booksData = JSON.parse(readFileSync(new URL('../web/books.json', import.meta.url), 'utf8'));
const unlocksData = JSON.parse(readFileSync(new URL('../web/unlocks.json', import.meta.url), 'utf8'));
const roomSrc = readFileSync(new URL('../web/room.js', import.meta.url), 'utf8');
const wasmDist = readFileSync(new URL('../dist/bux.wasm', import.meta.url));
const diskDist = readFileSync(new URL('../dist/launch-disk.img', import.meta.url));

// ---------- stub DOM (the harness pattern) ----------
class ClassList {
  constructor() { this._s = new Set(); }
  toggle(c, force) { if (force === undefined) force = !this._s.has(c); if (force) this._s.add(c); else this._s.delete(c); return force; }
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
  }
  set className(v) { this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList._s].join(' '); }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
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
for (const id of ['stage', 'status', 'prompt', 'stationlist']) byId[id] = new El('div');
const documentStub = {
  getElementById(id) { return byId[id] || null; },
  createElement(tag) { return tag === 'canvas' ? new CanvasEl() : new El(tag); },
  addEventListener(t, fn) { (documentStub._docListeners ||= {}); (documentStub._docListeners[t] ||= []).push(fn); },
  _docListeners: {},
};

// ---------- the instrumented world ----------
let painting = false;       // true only inside a pumped rAF callback
let stepCalls = 0;          // every ultima_run_frame through the ABI
let stepCallsFromPaint = 0; // ...that originated inside a paint
const realInstantiate = WebAssembly.instantiate.bind(WebAssembly);
globalThis.WebAssembly = {
  // The exports object itself defeats wrapping: its
  // properties are read-only and non-configurable, so
  // a Proxy get trap may not substitute values. The
  // harness instead hands the page a plain object
  // carrying the real export values, with the step
  // function replaced by the counting wrapper — the
  // page only ever reads properties off it.
  instantiate: async (...args) => {
    const r = await realInstantiate(...args);
    if (r && r.instance) {
      const real = r.instance.exports;
      const fake = {};
      for (const k of Object.keys(real)) fake[k] = real[k];
      const orig = real.ultima_run_frame;
      fake.ultima_run_frame = (...a) => {
        stepCalls++;
        if (painting) stepCallsFromPaint++;
        return orig(...a);
      };
      return { module: r.module, instance: { exports: fake } };
    }
    return r;
  },
};

let pendingFrame = null;
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
globalThis.document = documentStub;
globalThis.location = {
  origin: 'http://100.88.154.1:8934', protocol: 'http:',
  host: '100.88.154.1:8934', hostname: '100.88.154.1',
  pathname: '/room.html', search: '?local=1',
  href: 'http://100.88.154.1:8934/room.html?local=1',
};
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.WebSocket = class {
  constructor(url) { this.url = String(url); this.readyState = 1; }
  send() {}
  close() { this.readyState = 3; }
};
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('lab-roster.json')) return { ok: true, json: async () => roster };
  if (u.includes('lab-hosting.json')) return { ok: true, json: async () => hosting };
  if (u.includes('books.json')) return { ok: true, json: async () => booksData };
  if (u.includes('unlocks.json')) return { ok: true, json: async () => unlocksData };
  if (u.endsWith('bux.wasm')) return { ok: true, arrayBuffer: async () => ab(wasmDist) };
  if (u.endsWith('launch-disk.img')) return { ok: true, arrayBuffer: async () => ab(diskDist) };
  throw new Error('dark in the gate: ' + u);
};
globalThis.requestAnimationFrame = (cb) => { pendingFrame = cb; };

runInThisContext(roomSrc, { filename: 'room.js' });
await waitFor(() => globalThis.__room, 10000, 'local room boot');
const room = globalThis.__room;
if (!room.transport.localMode) fail('Part E: ?local=1 room does not report local mode');
const E0 = room.stations[0];
if (E0.node !== 'aletheia-core' || E0.variant !== 'upgraded') {
  fail('Part E: station 0 is ' + E0.node + '/' + E0.variant + ', want aletheia-core/upgraded');
}
const litOf = (arr) => { let n = 0; for (const b of arr) if (b > 0) n++; return n; };
function pump(n) {
  for (let i = 0; i < n; i++) {
    const cb = pendingFrame; pendingFrame = null;
    if (!cb) break;
    painting = true;
    try { cb(); } finally { painting = false; }
  }
}
const keyEv = (type, ev) => { for (const fn of documentStub._docListeners[type] || []) fn(ev); };
const tapKey = (ev) => { keyEv('keydown', ev); keyEv('keyup', ev); };
function aimPlug(field) {
  const b = room.interactables.find((x) => x.station === 0 && x.field === field);
  if (!b) fail('Part E: station 0 has no ' + field + ' plug');
  const px = (b.x0 + b.x1) / 2, pz = (b.z0 + b.z1) / 2;
  if (field === 'video_cable') {
    room.cam.x = px - 1.5; room.cam.z = pz; room.cam.yaw = Math.PI / 2;
  } else {
    room.cam.x = px; room.cam.z = pz - 1.5; room.cam.yaw = 0;
  }
}

// bind: stand at station 0's desk; the LocalBox
// attaches on wall time — pumps only hurry the wait
room.cam.x = E0.cx; room.cam.z = E0.cz - 1.7; room.cam.yaw = 0;
await waitFor(() => {
  pump(1);
  return (E0.transport === 'local' && E0.local && E0.local.ready) ? true : null;
}, 15000, 'station 0 local bind + WASM ready');
console.log('local bind: station 0 bound; the driver, not the paint loop, will run it');

// the physical chain, through the crosshair + E path
for (const f of ['power_cable', 'video_cable', 'box_switch', 'monitor_switch']) {
  aimPlug(f);
  tapKey({ code: 'KeyE', key: 'e' });
}
if (!E0.state.powered || !E0.state.screen_lit) {
  fail('Part E: chain complete but local box not powered/lit: ' + JSON.stringify(E0.state.physical));
}

// ---------------------------------------------------------------------------
// 3 first (it needs the draw in flight): latest-wins.
// Catch the door mid-draw, then stall the sampler:
// zero paints while the producer finishes alone.
await waitFor(() => {
  const fb = E0.fb[0];
  if (!fb) return null;
  const n = litOf(fb);
  return (n >= 3000 && n < 4367) ? n : null;
}, 20000, 'the door late in its draw');
const stallCycles0 = E0.state.cycles[0];
const stallSteps0 = stepCalls;
await sleep(1800); // NO pumps: the sampler is stalled
const stallCycles = E0.state.cycles[0] - stallCycles0;
if (!(stallCycles >= 1200000)) {
  fail(`Part E latest-wins: cycles advanced only ${stallCycles} during a 1.8 s paint stall (the sim must not wait for paints)`);
}
if (!(stepCalls > stallSteps0)) fail('Part E: the ABI step counter did not move during the stall');
// still no pumps: the producer finishes the door alone
await waitFor(() => (litOf(E0.fb[0]) === 4367 ? true : null), 6000, 'the door completing with zero paints');
console.log(`latest-wins, producer side: door completed with zero paints; cycles +${stallCycles} across the 1.8 s stall`);
// one paint now: it must show the NEWEST frame whole —
// the completed door — not a stale mid-draw frame and
// not the first of a catch-up burst.
pump(1);
const phosLit = litOf(E0.phos);
if (!(phosLit > 4000)) {
  fail(`Part E latest-wins: a single paint after the stall shows ${phosLit} phosphor lit, want > 4000 (the newest frame, whole)`);
}
console.log(`latest-wins, sampler side: one paint after the stall shows the completed door (phosphor ${phosLit})`);

// ---------------------------------------------------------------------------
// 1: sim-rate invariance under three paint regimes.
const WINDOW_MS = 3000;
const NOMINAL = 3000000; // 3 s at the S1982's rated 1 MHz
async function windowCycles(kind) {
  await sleep(30); // let a fresh state publish land
  const c0 = E0.state.cycles[0];
  const t0 = Date.now();
  if (kind === 'never') {
    await sleep(WINDOW_MS);
  } else if (kind === 'throttled') {
    while (Date.now() - t0 < WINDOW_MS) { pump(1); await sleep(450); }
  } else {
    while (Date.now() - t0 < WINDOW_MS) { pump(1); await sleep(2); }
  }
  await sleep(30);
  return E0.state.cycles[0] - c0;
}
const dFull = await windowCycles('full');
const dThrottled = await windowCycles('throttled');
const stepsBeforeNever = stepCalls;
const dNever = await windowCycles('never');
const stepsInNever = stepCalls - stepsBeforeNever;
console.log(`invariance: cycles over ${WINDOW_MS} ms wall — full paint ${dFull}, throttled paint ${dThrottled}, never paint ${dNever} (nominal ${NOMINAL})`);
for (const [name, d] of [['full', dFull], ['throttled', dThrottled], ['never', dNever]]) {
  if (d < NOMINAL * 0.8 || d > NOMINAL * 1.2) {
    fail(`Part E invariance: ${name}-paint window advanced ${d}, outside ±20% of nominal ${NOMINAL}`);
  }
}
const dMin = Math.min(dFull, dThrottled, dNever);
const dMax = Math.max(dFull, dThrottled, dNever);
if (dMax / dMin > 1.25) {
  fail(`Part E invariance: paint regimes disagree — max/min ratio ${(dMax / dMin).toFixed(3)} > 1.25`);
}
if (!(stepsInNever > 0)) fail('Part E: no emulator steps ran during the never-paint window');
console.log(`invariance holds: max/min ratio ${(dMax / dMin).toFixed(3)}; ${stepsInNever} driver steps ran with zero paints`);

// ---------------------------------------------------------------------------
// 2: no-drive, by the counters. Every step the ABI
// saw must be the LocalBox driver's, and none of
// them may have originated inside a paint.
if (stepCallsFromPaint !== 0) {
  fail(`Part E no-drive: ${stepCallsFromPaint} ultima_run_frame calls originated inside the paint loop`);
}
if (!E0.local || E0.local.framesRun !== stepCalls) {
  fail(`Part E no-drive: LocalBox framesRun (${E0.local && E0.local.framesRun}) != ABI step count (${stepCalls}) — a step path other than the driver exists`);
}
console.log(`no-drive: ${stepCalls} emulator steps, all from the driver (framesRun agrees), 0 from the paint loop`);
process.exit(0);
