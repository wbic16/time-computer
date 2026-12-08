// Part D of the Room gate, as its own process:
// the ?local=1 spike (Room v5), measured the way
// the exploration measured (LOCAL-WASM-EXPLORATION.md
// §3) — room.js in the MAIN context behind the stub
// DOM. A vm sandbox taxes the caster's global-heavy
// loops ~30x (measured: ~190-270 ms/frame sandboxed
// vs ~6 ms here), which would gate the harness, not
// the page; in a browser the page IS the main
// context. verify-room.mjs spawns this file and
// fails if it fails.
//
// With ?local=1 stubbed into the page load, the
// attended station must bind to a LocalBox on the
// shipping dist/bux.wasm; the physical chain is
// driven through the Room's own crosshair + E path;
// the launch door must match the server path's
// signature (exactly 4,367 lit in the framebuffer,
// > 4,000 through the phosphor render path); video
// pull runs blind; power yank freezes and re-power
// resumes; the station row carries the "· local
// guest" badge; a pumped local frame stays under
// the exploration's 12 ms ceiling; and the
// one-writer rule is proven by instrumentation:
// zero POSTs, zero WS sends, zero storage writes.
//
// Usage: node scripts/verify-room-partd.mjs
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
    await sleep(250);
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

// ---------- instrumented world ----------
const fetches = [];
const wsSends = [];
const storageWrites = [];
const storage = {
  getItem: () => null,
  setItem: (k) => { storageWrites.push(k); },
  removeItem: () => {},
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
globalThis.localStorage = storage;
globalThis.sessionStorage = storage;
globalThis.WebSocket = class {
  constructor(url) { this.url = String(url); this.readyState = 1; }
  send(d) { wsSends.push({ url: this.url, data: String(d) }); }
  close() { this.readyState = 3; }
};
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  fetches.push({ method: (opts && opts.method) || 'GET', url: u });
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
if (!room.transport.localMode) fail('Part D: ?local=1 room does not report local mode');
const D0 = room.stations[0];
if (D0.node !== 'aletheia-core' || D0.variant !== 'upgraded') {
  fail('Part D: station 0 is ' + D0.node + '/' + D0.variant + ', want aletheia-core/upgraded');
}
const litOf = (arr) => { let n = 0; for (const b of arr) if (b > 0) n++; return n; };
function pump(n) {
  for (let i = 0; i < n; i++) {
    const cb = pendingFrame; pendingFrame = null;
    if (!cb) break;
    cb();
  }
}
// Pumps interleaved with real time, the way a browser
// actually delivers rAF — separate tasks, timers in
// between. The LocalBox runs on a wall-clock timer
// driver (Will's async-frames rule, 2026-12-08), so
// its cycle movement is only observable across
// event-loop turns; a tight synchronous pump loop
// would measure the harness, not the box.
async function pumpWait(n) {
  for (let i = 0; i < n; i++) { pump(1); await sleep(5); }
}
const keyEv = (type, ev) => { for (const fn of documentStub._docListeners[type] || []) fn(ev); };
const tapKey = (ev) => { keyEv('keydown', ev); keyEv('keyup', ev); };
function aimPlug(field) {
  const b = room.interactables.find((x) => x.station === 0 && x.field === field);
  if (!b) fail('Part D: station 0 has no ' + field + ' plug');
  const px = (b.x0 + b.x1) / 2, pz = (b.z0 + b.z1) / 2;
  if (field === 'video_cable') {
    // the video plug sits on top of the box, directly
    // behind the box switch from the front — the
    // y-blind center ray would name the switch first.
    // Aim from the west, where the ray meets it alone.
    room.cam.x = px - 1.5; room.cam.z = pz; room.cam.yaw = Math.PI / 2;
  } else {
    room.cam.x = px; room.cam.z = pz - 1.5; room.cam.yaw = 0;
  }
}
async function pumpUntil(fn, maxFrames, what) {
  for (let i = 0; i < maxFrames; i += 10) {
    pump(10);
    const v = fn();
    if (v) return v;
    await sleep(5);
  }
  fail('Part D: timeout waiting for ' + what);
}

// walk to station 0's desk: the attended station binds
room.cam.x = D0.cx; room.cam.z = D0.cz - 1.7; room.cam.yaw = 0;
await pumpUntil(() => (D0.transport === 'local' && D0.local && D0.local.ready ? true : null),
  300, 'station 0 local bind + WASM ready');
if (!D0.state || D0.state.sq !== 'local') {
  fail('Part D: bound station state does not carry the local tell: ' + JSON.stringify(D0.state));
}
if (D0.state.powered || D0.state.screen_lit) fail('Part D: local box must start unpowered');
console.log('local bind: station 0 (aletheia-core) bound to a LocalBox on dist/bux.wasm; state carries sq=local, stream_records=0');

// the badge, in the station list
pump(40); // refreshList ticks every 32 frames
const rowText = (row) => row.children.map((c) => c._text || '').join(' ');
if (!rowText(byId.stationlist.children[0]).includes('local guest')) {
  fail('Part D: station 0 row carries no local-guest badge: ' + rowText(byId.stationlist.children[0]));
}
const st1 = room.stations[1];
if (st1.transport === 'local' || st1.state) fail('Part D: station 1 must stay node-bound and dark');
console.log('badge: station 0 lists the local-guest badge; station 1 stays node-bound and dark');

// the physical chain, through the crosshair + E path
for (const f of ['power_cable', 'video_cable', 'box_switch', 'monitor_switch']) {
  aimPlug(f);
  tapKey({ code: 'KeyE', key: 'e' });
}
if (!D0.state.powered || !D0.state.screen_lit) {
  fail('Part D: chain complete but local box not powered/lit: ' + JSON.stringify(D0.state.physical));
}
console.log('local chain: power + video + box switch + monitor switch -> powered, screen lit');

// the launch door, on the local box: the server
// path's exact signature
const doorLit = await pumpUntil(() => {
  const fb = D0.fb[0];
  if (!fb) return null;
  const n = litOf(fb);
  return n >= 4367 ? n : null;
}, 1200, 'local launch door fully drawn');
if (doorLit !== 4367) fail('Part D: local door lit ' + doorLit + ', want exactly 4367 (the server path signature)');
const phosLit = litOf(D0.phos);
if (!(phosLit > 4000)) fail('Part D: door through the render path (phosphor) lit ' + phosLit + ', want > 4000');
console.log('local door: framebuffer lit exactly 4367; the phosphor render path holds ' + phosLit);

// frame budget with the local box running: render +
// run_frame, on the harness's own machine (the
// exploration's §3 ceiling)
let frameMs = 0;
const FRAME_SAMPLES = 60;
for (let i = 0; i < FRAME_SAMPLES; i++) {
  const t0 = performance.now();
  pump(1);
  frameMs += performance.now() - t0;
}
frameMs /= FRAME_SAMPLES;
if (!(frameMs < 12)) fail(`Part D: local attended frame ${frameMs.toFixed(2)} ms >= 12 ms ceiling`);
console.log(`local frame: ${frameMs.toFixed(2)} ms average over ${FRAME_SAMPLES} pumped frames (ceiling 12 ms)`);

// video pull: screen dark, cycles advance, fb stays drawn
aimPlug('video_cable');
tapKey({ code: 'KeyE', key: 'e' });
if (D0.state.screen_lit) fail('Part D: video pulled but local screen still lit');
const vc1 = D0.state.cycles[0];
await pumpWait(30);
const vc2 = D0.state.cycles[0];
if (!(vc2 > vc1)) fail(`Part D: video pulled, local cycles did not advance (${vc1} -> ${vc2})`);
if (litOf(D0.fb[0]) !== 4367) fail('Part D: video pulled, local framebuffer should stay drawn');
console.log(`local video pull: screen dark, cycles advancing (${vc1} -> ${vc2}), framebuffer still drawn (4367)`);
aimPlug('video_cable');
tapKey({ code: 'KeyE', key: 'e' });
if (!D0.state.screen_lit) fail('Part D: video replugged but local screen not lit again');

// power yank: cycles freeze, RAM (and the door) held
aimPlug('power_cable');
tapKey({ code: 'KeyE', key: 'e' });
if (D0.state.powered) fail('Part D: power yanked but local box still powered');
const yc1 = D0.state.cycles[0];
await pumpWait(30);
if (D0.state.cycles[0] !== yc1) fail(`Part D: power yanked, local cycles moved (${yc1} -> ${D0.state.cycles[0]})`);
if (litOf(D0.fb[0]) !== 4367) fail('Part D: power yanked, local RAM should hold the drawn door');
console.log('local power yank: cycles frozen at ' + yc1 + ', the drawn door held in the tab');
// re-power resumes the same box — no cold boot
aimPlug('power_cable');
tapKey({ code: 'KeyE', key: 'e' });
await pumpWait(20);
if (!(D0.state.cycles[0] > yc1)) fail('Part D: re-powered local box did not resume');
console.log('local re-power: the same box resumes, cycles advancing past ' + yc1);

// a key through the room's own key path stays local too
room.cam.x = D0.cx; room.cam.z = D0.cz - 1.7; room.cam.yaw = 0;
tapKey({ code: 'KeyH', key: 'h' });

// the one-writer rule, proven by instrumentation:
// nothing in this entire run was written anywhere —
// no POST to any box, no WS send, no storage write.
const posts = fetches.filter((f) => f.method !== 'GET');
if (posts.length) fail('Part D: outbound POSTs attempted: ' + JSON.stringify(posts.slice(0, 3)));
if (wsSends.length) fail('Part D: WS sends attempted: ' + JSON.stringify(wsSends.slice(0, 3)));
if (storageWrites.length) {
  fail('Part D: storage writes attempted (machine state must stay ephemeral): ' + storageWrites.join(','));
}
console.log('one-writer rule: zero POSTs, zero WS sends, zero storage writes across the whole local run');
process.exit(0);
