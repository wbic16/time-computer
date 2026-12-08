// Headless verification of the Ultima spatial lab.
// Part A gates the bux box server contract against a
// real scratch SQ: physical chain -> launch disk draws
// the door (lit > 4000), video pull (screen dark,
// cycles advance), power yank (cycles stop), state
// phext received the stream, restart restores from it.
// Part B gates the Room page contract: the real
// room.js, behind stub DOM/fetch, builds 25 stations
// from the real roster + hosting tables and renders
// frames without a single reachable box.
// Part B2 gates Room v2 (Will's played findings,
// 2026-12-07): exactly five light fixtures per
// station, every plug inside a fixture's light
// radius, the all-machines-off frame clearing a
// brightness floor v1 could not, and the desk lamp
// toggling through the crosshair + E path.
// Part B3 gates Room v3 (Will's rulings, 2026-12-07):
// the library in prominent view (every books.json
// entry placed as a spine; the case is hit from the
// spawn view), Grady's library wing (closed to a
// guest, open to grady), and the 1978 calculator
// (2 + 3 Enter reads 5, C clears to 0).
// Part D gates the Room v5 SPIKE (Will's ask,
// 2026-12-07, per LOCAL-WASM-EXPLORATION.md §5;
// Part C was taken by v4, so the spike's gate lands
// as Part D): with ?local=1, the attended station
// binds to a LocalBox on the shipping WASM — the
// physical chain driven through the Room's own
// crosshair + E path draws the launch door at the
// server path's exact signature (4,367 lit), video
// pull runs blind, power yank freezes, the station
// row carries the "· local guest" badge, a pumped
// local frame stays under the 12 ms ceiling from
// the exploration's §3 budget, and the one-writer
// rule is proven by instrumentation: zero POSTs,
// zero WS sends, zero storage writes in the run.
// Part E gates the async-frames rule (Will's ruling,
// 2026-12-08: "make sure frames run async, do not
// bind simulated computer frame rates to the
// visualizer"): the ?local=1 LocalBox advances on a
// wall-clock timer driver, never from the paint
// loop. It runs as a main-context child process
// (scripts/verify-room-parte.mjs, the Part D
// pattern) and proves sim-rate invariance across
// full / throttled / never painting, zero
// paint-originated emulator steps by ABI counter,
// and latest-wins frame delivery across a stalled
// sampler.
// Part C gates Room v4 (Will's ruling, 2026-12-07:
// reverse proxies + phext.tech SSO): direct mode
// keeps the tailnet addresses; a room served from
// the public origin addresses the boxes at
// /box/<node>/ (http + wss), and a stubbed 401
// produces exactly one bounce to the house-pattern
// login URL (/api/auth/login?return=<the room>),
// with no second bounce for a returned visitor the
// gate still refuses.
// Exits nonzero on failure.
//
// Usage: node scripts/verify-room.mjs
// Env: BUX_DIR (default /home/wbic16/bux-fix-main)
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInThisContext, createContext, runInContext } from 'node:vm';

const BUX = process.env.BUX_DIR || '/home/wbic16/bux-fix-main';
const SQ = process.env.SQ_BIN || '/home/wbic16/.cargo/bin/sq';
const BOX_PORT = 19871;
const SQ_PORT = 18997;
const BASE = `http://127.0.0.1:${BOX_PORT}`;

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

async function api(path, body) {
  const r = await fetch(BASE + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
  return r;
}
const getState = async () => (await api('/api/state')).json();
const setPhys = async (field, value) => (await api('/api/physical', { field, value })).json();
async function litCount(idx) {
  const txt = await (await api('/api/fb64/' + idx)).text();
  const buf = Buffer.from(txt, 'base64');
  let n = 0;
  for (const b of buf) if (b > 0) n++;
  return n;
}

// ===========================================================================
// Part A — the box server contract

const scratch = mkdtempSync(join(tmpdir(), 'room-gate-'));
writeFileSync(join(scratch, 'ultima-gate.phext'), '');
const procs = [];
function start(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  procs.push(p);
  return p;
}
function cleanup() { for (const p of procs) { try { p.kill('SIGKILL'); } catch (e) {} } }
process.on('exit', cleanup);

start(SQ, ['share', 'ultima-gate.phext'], { cwd: scratch });
await sleep(1500);
start(SQ, ['host', String(SQ_PORT)], { cwd: scratch });
await waitFor(async () => {
  const r = await fetch(`http://127.0.0.1:${SQ_PORT}/api/v2/select?c=1.1.1/1.1.1/1.1.1&p=ultima-gate`);
  return r.ok;
}, 15000, 'scratch SQ');

function startBox() {
  return start(join(BUX, 'boxdist/boxserver-quad'), [
    '--for', 'gate', '--host', 'aletheia-core',
    '--port', String(BOX_PORT), '--dir', scratch,
    '--sq', `http://127.0.0.1:${SQ_PORT}`,
    '--disk', join(BUX, 'assets/launch-disk.img'),
    '--rate', '8', '--variant', 'quad-gate',
  ], { cwd: scratch });
}
let box = startBox();
await waitFor(async () => (await fetch(BASE + '/api/state')).ok, 15000, 'box server');

let st = await getState();
if (st.machines !== 4) fail('quad box should run 4 machines, got ' + st.machines);
if (st.powered || st.screen_lit) fail('box must start unpowered');
if (st.cycles.some((c) => c !== 0)) fail('cycles must start at 0: ' + st.cycles);
console.log('box up: 4 machines, unpowered, cycles 0');

await setPhys('power_cable', true);
await setPhys('video_cable', true);
await setPhys('box_switch', true);
st = await setPhys('monitor_switch', true);
if (!st.powered || !st.screen_lit) fail('chain complete but not powered/lit: ' + JSON.stringify(st.physical));

const lit = await waitFor(async () => {
  const n = await litCount(0);
  return n > 4000 ? n : null;
}, 90000, 'launch door lit > 4000');
console.log('launch disk drew the door through the box server: lit =', lit);

// video pull: screen dark, machine runs blind
st = await setPhys('video_cable', false);
if (st.screen_lit) fail('video pulled but screen still lit');
const c1 = (await getState()).cycles[0];
await sleep(500);
const c2 = (await getState()).cycles[0];
if (!(c2 > c1)) fail(`video pulled: cycles did not advance (${c1} -> ${c2})`);
const blindLit = await litCount(0);
if (blindLit < 4000) fail('video pulled: framebuffer should stay drawn (machine runs blind), lit = ' + blindLit);
console.log(`video pull: screen dark, cycles advancing (${c1} -> ${c2}), framebuffer still drawn (${blindLit})`);

await setPhys('video_cable', true);
// power yank: cycles stop dead
st = await setPhys('power_cable', false);
const y1 = (await getState()).cycles[0];
await sleep(500);
const y2 = (await getState()).cycles[0];
if (y1 !== y2) fail(`power yanked: cycles moved (${y1} -> ${y2})`);
console.log('power yank: cycles frozen at', y1);

// the phext received the stream
await sleep(1200); // let the stream loop flush the power-off snapshots
const sel = await (await fetch(`http://127.0.0.1:${SQ_PORT}/api/v2/select?c=1.1.1/1.1.1/1.1.1&p=ultima-gate`)).text();
if (!sel.includes('S 0 ') && !sel.includes('D 0 ')) fail('state phext holds no stream records for machine 0');
st = await getState();
if (!(st.stream_records > 0)) fail('server reports no stream records');
console.log('state phext holds the stream:', st.stream_records, 'records via server, scroll bytes', sel.length);

// restart: restore from the phext
box.kill('SIGKILL');
await sleep(600);
box = startBox();
await waitFor(async () => (await fetch(BASE + '/api/state')).ok, 15000, 'box restart');
st = await getState();
if (!st.restored) fail('restarted box did not restore from the phext');
if (!(st.cycles[0] >= y1 * 0.9)) fail(`restored cycles ${st.cycles[0]} < yanked cycles ${y1} (restore lost state)`);
console.log('restart restored from the phext: cycles[0] =', st.cycles[0], '(yanked at', y1 + ')');
box.kill('SIGKILL');

// ===========================================================================
// Part B — the Room page contract

const roster = JSON.parse(readFileSync(new URL('../web/lab-roster.json', import.meta.url), 'utf8'));
const hosting = JSON.parse(readFileSync(new URL('../web/lab-hosting.json', import.meta.url), 'utf8'));
const booksData = JSON.parse(readFileSync(new URL('../web/books.json', import.meta.url), 'utf8'));
const unlocksData = JSON.parse(readFileSync(new URL('../web/unlocks.json', import.meta.url), 'utf8'));
if (roster.stations.length !== 25) fail('roster must carry 25 stations, got ' + roster.stations.length);
if (hosting.stations.length !== 25) fail('hosting must carry 25 stations, got ' + hosting.stations.length);
const roomSrc = readFileSync(new URL('../web/room.js', import.meta.url), 'utf8');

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
const createdCanvases = [];
const documentStub = {
  getElementById(id) { return byId[id] || null; },
  createElement(tag) {
    if (tag === 'canvas') { const c = new CanvasEl(); createdCanvases.push(c); return c; }
    return new El(tag);
  },
  addEventListener(t, fn) { (documentStub._docListeners[t] ||= []).push(fn); },
  _docListeners: {},
};
for (const id of ['stage', 'status', 'prompt', 'stationlist']) byId[id] = new El('div');

let pendingFrame = null;
globalThis.document = documentStub;
globalThis.WebSocket = class { constructor() { this.readyState = 3; } send() {} close() {} };
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('lab-roster.json')) return { ok: true, json: async () => roster };
  if (u.includes('lab-hosting.json')) return { ok: true, json: async () => hosting };
  if (u.includes('books.json')) return { ok: true, json: async () => booksData };
  if (u.includes('unlocks.json')) return { ok: true, json: async () => unlocksData };
  throw new Error('unreachable in the gate');
};
globalThis.requestAnimationFrame = (cb) => { pendingFrame = cb; };

runInThisContext(roomSrc, { filename: 'room.js' });
await waitFor(() => globalThis.__room, 10000, 'room boot');
const room = globalThis.__room;
if (room.stations.length !== 25) fail('room built ' + room.stations.length + ' stations, want 25');
if (byId.stationlist.children.length !== 25) fail('station list shows ' + byId.stationlist.children.length + ' rows, want 25');
const names = room.stations.map((s) => s.node);
if (!names.includes('aletheia-core') || !names.includes('yeet-max')) fail('roster names missing: ' + names.join(','));
const yeet = room.stations.find((s) => s.node === 'yeet-max');
if (yeet.hostedBy !== 'aletheia-core') fail('offline yeet-max should be hub-hosted in the table, got ' + yeet.hostedBy);

// pump frames: the raycaster runs with every box dark
let ts = 0;
for (let i = 0; i < 40; i++) {
  const cb = pendingFrame; pendingFrame = null;
  if (!cb) break;
  ts += 16;
  cb(ts);
  await new Promise((r) => setImmediate(r));
}
const view = createdCanvases[0];
if (!view || !view._ctx.lastImage) fail('room never rendered a frame');
console.log('room contract: 25 stations built, list rendered, raycaster frames clean with all boxes dark');

// ===========================================================================
// Part B2 — Room v2: five lights per station, a room you can
// work in with every machine off.
// v1 all-off means, measured through this same harness:
// spawn view 10.15, at a desk 4.00. The v2 floors below are
// set at roughly twice v1; the tuned build measures ~24.4
// and ~12.0.

const FLOOR_SPAWN = 20, FLOOR_DESK = 10;
function frameMean() {
  const img = view._ctx.lastImage;
  let s = 0;
  for (let o = 0; o < img.data.length; o += 4) s += (img.data[o] + img.data[o + 1] + img.data[o + 2]) / 3;
  return s / (img.data.length / 4);
}
function pump(n) {
  for (let i = 0; i < n; i++) {
    const cb = pendingFrame; pendingFrame = null;
    if (!cb) break;
    ts += 16; cb(ts);
  }
}

// fixture census: exactly five lights per station
if (!Array.isArray(room.fixtures)) fail('room exposes no fixtures list');
if (room.fixtures.length !== 125) fail('fixtures: got ' + room.fixtures.length + ', want 125 (5 per station x 25)');
const KINDS = ['ceiling', 'lamp', 'led', 'phosphor', 'sconce'];
for (let i = 0; i < 25; i++) {
  const kinds = room.fixtures.filter((f) => f.station === i).map((f) => f.kind).sort();
  if (JSON.stringify(kinds) !== JSON.stringify([...KINDS].sort())) {
    fail('station ' + i + ' fixture kinds: ' + kinds.join(','));
  }
}
console.log('fixtures: exactly 5 per station x 25 (ceiling, desk lamp, phosphor, power LED, under-shelf strip)');

// every plug inside some fixture's light radius of its own
// station, and lit there in the baked grid
const SERVER_FIELDS = ['power_cable', 'video_cable', 'box_switch', 'monitor_switch'];
let plugsChecked = 0;
for (const b of room.interactables) {
  if (!SERVER_FIELDS.includes(b.field)) continue;
  plugsChecked++;
  const px = (b.x0 + b.x1) / 2, pz = (b.z0 + b.z1) / 2;
  const inRadius = room.fixtures.some((f) => f.station === b.station &&
    Math.hypot(px - f.x, pz - f.z) < f.radius);
  if (!inRadius) fail('plug ' + b.field + ' at station ' + b.station + ' is outside every fixture radius');
  const L = room.lightAt(px, pz);
  if (L[0] + L[1] + L[2] <= 0.05) fail('plug ' + b.field + ' at station ' + b.station + ' sits in baked darkness: ' + L.join(','));
}
if (plugsChecked !== 100) fail('expected 100 server plugs, checked ' + plugsChecked);
console.log('plugs: all 100 inside a fixture radius of their station and lit in the baked grid');

// brightness with every machine off, lamps on
const meanSpawn = frameMean();
if (!(meanSpawn >= FLOOR_SPAWN)) fail(`all-off spawn-view mean ${meanSpawn.toFixed(2)} < floor ${FLOOR_SPAWN} (v1: 10.15)`);
const st13 = room.stations[12];
room.cam.x = st13.cx; room.cam.z = st13.cz - 1.7; room.cam.yaw = 0;
pump(10);
const meanDesk = frameMean();
if (!(meanDesk >= FLOOR_DESK)) fail(`all-off at-desk mean ${meanDesk.toFixed(2)} < floor ${FLOOR_DESK} (v1: 4.00)`);
console.log(`brightness, all machines off: spawn view ${meanSpawn.toFixed(2)} (v1 10.15, floor ${FLOOR_SPAWN}), at desk ${meanDesk.toFixed(2)} (v1 4.00, floor ${FLOOR_DESK})`);

// the lamps carry real weight in the light model
for (const s of room.stations) s.lamp = false;
pump(5);
const meanNoLamps = frameMean();
for (const s of room.stations) s.lamp = true;
pump(5);
if (!(meanNoLamps < meanDesk - 1)) fail(`lamps-off mean ${meanNoLamps.toFixed(2)} not meaningfully below lamps-on ${meanDesk.toFixed(2)}`);
console.log(`lamps carry weight: at-desk mean with all lamps off ${meanNoLamps.toFixed(2)} vs on ${meanDesk.toFixed(2)}`);

// the desk lamp toggles through the same interactable path
// as the plugs: crosshair + E
const st0 = room.stations[0];
const lampBox = room.interactables.find((b) => b.station === 0 && b.field === 'lamp');
if (!lampBox) fail('station 0 has no lamp interactable');
room.cam.x = (lampBox.x0 + lampBox.x1) / 2;
room.cam.z = (lampBox.z0 + lampBox.z1) / 2 - 1.5;
room.cam.yaw = 0;
const keyE = (type) => {
  for (const fn of documentStub._docListeners[type] || []) fn({ code: 'KeyE', key: 'e' });
};
if (st0.lamp !== true) fail('desk lamps must default ON');
keyE('keydown'); keyE('keyup');
if (st0.lamp !== false) fail('E at the lamp head did not turn station 0 lamp off');
pump(5);
keyE('keydown'); keyE('keyup');
if (st0.lamp !== true) fail('E at the lamp head did not turn station 0 lamp back on');
pump(5);
console.log('desk lamp: toggles off and on through the crosshair + E interactable path');

// ===========================================================================
// Part B3 — Room v3: the library in prominent view,
// Grady's wing, the 1978 calculator.

// --- the library census: every books.json entry is
// placed as a spine in the built scene
if (!room.library || !Array.isArray(room.library.books)) fail('room exposes no library census');
if (room.library.books.length !== booksData.books.length) {
  fail(`library census: ${room.library.books.length} entries in scene, ${booksData.books.length} in books.json`);
}
const placedKeys = new Set(room.boxes.filter((b) => b.lib !== undefined && b.lib !== null).map((b) => b.lib));
if (placedKeys.size !== booksData.books.length) {
  fail(`library spines placed: ${placedKeys.size}, want ${booksData.books.length}`);
}
for (const e of booksData.books) {
  const hit = room.library.books.find((p) => p.author === e.author && p.title === e.title);
  if (!hit) fail('library entry missing from scene: ' + e.author + ' — ' + e.title);
}
for (const name of ['Knuth', 'Kurzweil', 'Asimov']) {
  if (!booksData.books.some((e) => e.author.includes(name))) fail('books.json carries no ' + name);
}
console.log(`library: all ${booksData.books.length} books.json entries placed as spines (Knuth, Kurzweil, Asimov, the 19-book reading list)`);

// --- prominence, mechanically, two ways.
// (a) In the room's true geometry: an eye-level fan
// from the spawn camera (the flat caster is y-blind —
// a named v1 limit — so this cast carries the eye's
// height and a pitch fan, against the same boxes).
// The library fills the north wall over the desks;
// a solid share of the fan must strike it.
// (b) In the renderer's own terms: from the center
// aisle, the room's own castRay strikes the library.
function cast3D(ox, oy, oz, dx, dy, dz) {
  let best = null;
  for (const b of room.boxes) {
    let tmin = 0, tmax = 60;
    for (const [o, d, lo, hi] of [[ox, dx, b.x0, b.x1], [oy, dy, b.y0, b.y1], [oz, dz, b.z0, b.z1]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { tmin = -1; break; } }
      else {
        let t1 = (lo - o) / d, t2 = (hi - o) / d;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { tmin = -1; break; }
      }
    }
    if (tmin >= 0 && (!best || tmin < best.t)) best = { t: tmin, box: b };
  }
  return best;
}
const isLib = (b) => b && (b.lib !== undefined && b.lib !== null || b.type === 'bookcase' || b.type === 'board');
let libHits = 0, rayCount = 0;
for (let a = -0.5; a <= 0.5; a += 0.01) {
  for (const pitch of [0, 0.015, 0.03, 0.045, 0.06]) {
    rayCount++;
    const cp = Math.cos(pitch);
    const h = cast3D(0, 1.6, -3.2, Math.sin(a) * cp, Math.sin(pitch), Math.cos(a) * cp);
    if (h && isLib(h.box)) libHits++;
  }
}
if (libHits < rayCount * 0.10) {
  fail(`prominence (eye-level fan from spawn): only ${libHits}/${rayCount} rays strike the library`);
}
console.log(`prominence: ${libHits}/${rayCount} eye-level spawn-view rays strike the library on the north wall`);
room.cam.x = 1.8; room.cam.z = 10.0; room.cam.yaw = 0;
const aisleHit = room.castRay(0, 1, 60);
if (!aisleHit || !isLib(aisleHit.box)) {
  fail('prominence (center aisle, room caster): library not struck, hit ' + (aisleHit && aisleHit.box.type));
}
console.log('prominence: the room caster strikes the library from the center aisle');

// --- Grady's wing: closed to a guest
if (!room.wing) fail('room exposes no wing state');
if (room.wing.doorOpen) fail('wing door must start closed for a guest');
if (room.wing.lightsOn) fail('wing lights must start off for a guest');
if (room.canEnter(12.9, 8.3)) fail('guest canEnter the wing interior');
if (room.canEnter(9.85, 8.2)) fail('guest canEnter the wing doorway');
if (!room.canEnter(0, 0)) fail('canEnter broke for the lab floor');
const doorBoxB3 = room.boxes.find((b) => b.type === 'door' && b.y0 === 0);
if (!doorBoxB3) fail('no door box in the scene');
// aiming at the closed door names whose it is
room.cam.x = 8.6; room.cam.z = 8.2; room.cam.yaw = Math.PI / 2;
pump(3);
if (!byId.prompt.innerHTML.includes('it opens for Grady')) {
  fail('closed-door prompt does not name Grady: ' + byId.prompt.innerHTML);
}
console.log('wing, as a guest: door closed, lights off, interior and doorway unenterable, door prompt names Grady');

// --- grady visits: the wing opens (case-insensitive)
room.setGuest('GRADY');
if (!room.wing.doorOpen) fail('grady: door did not open');
if (!room.wing.lightsOn) fail('grady: wing lights did not come on');
if (!room.canEnter(9.85, 8.2)) fail('grady: doorway still unenterable');
if (!room.canEnter(12.9, 8.3)) fail('grady: wing interior still unenterable');
// the door slides home into the wall pocket (the
// slide is wall-clock timed, so pump while waiting)
await waitFor(() => { pump(2); return doorBoxB3.z0 > 8.9 ? true : null; }, 5000, 'wing door slide');
// first entry produces the welcome line
room.cam.x = 12.9; room.cam.z = 8.3; room.cam.yaw = 0;
pump(3);
if (!byId.prompt.innerHTML.includes('Grady') || !byId.prompt.innerHTML.includes('library wing')) {
  fail('welcome line missing on first entry: ' + byId.prompt.innerHTML);
}
console.log('wing, as Grady: door open and slid home, lights on, wing enterable, welcome line on first entry');
// and it closes again for the next guest
room.setGuest('guest');
if (room.wing.doorOpen || room.wing.lightsOn) fail('wing did not close again for a guest');
if (room.canEnter(12.9, 8.3)) fail('wing interior enterable again for a guest');

// --- the 1978 calculator: a working attended device
if (!room.calculator || room.calculator.display() !== '0') {
  fail('calculator does not start at 0: ' + (room.calculator && room.calculator.display()));
}
room.cam.x = 2.55; room.cam.z = -1.5; room.cam.yaw = Math.PI;
pump(3);
if (!byId.prompt.innerHTML.includes('1978 calculator')) {
  fail('calculator prompt does not name it: ' + byId.prompt.innerHTML);
}
const keyEv = (type, ev) => {
  for (const fn of documentStub._docListeners[type] || []) fn(ev);
};
const tap = (ev) => { keyEv('keydown', ev); keyEv('keyup', ev); };
tap({ code: 'Digit2', key: '2' });
tap({ code: 'Equal', key: '+' });
tap({ code: 'Digit3', key: '3' });
tap({ code: 'Enter', key: 'Enter' });
if (room.calculator.display() !== '5') fail('calculator: 2 + 3 Enter reads ' + room.calculator.display() + ', want 5');
tap({ code: 'KeyC', key: 'c' });
if (room.calculator.display() !== '0') fail('calculator: C reads ' + room.calculator.display() + ', want 0');
console.log('1978 calculator: prompt names it, 2 + 3 Enter reads 5, C clears to 0');

// ===========================================================================
// Part C — Room v4: proxy addressing + the phext.tech
// SSO bounce.
//
// The house pattern (wbic16/awsbox @ 1ca584e —
// deploy/ravel/README.md, deploy/ravel/ravel_sso_gate.py,
// nginx/etc/nginx/sites-available/ravel.phext.io): the
// browser enters sign-in at the site's own
// /api/auth/login?return=<local path>; the gate 302s
// to https://phext.tech/api/auth/sso/<audience>
// ?return=<path>; the provider's assertion returns to
// /api/auth/callback and the gate seals its own
// session cookie. Behind auth_request, an
// unauthenticated box call answers 401/403.

// --- direct mode, asserted on the room loaded above:
// served from the hub door (no public origin), the
// tailnet addresses rule, exactly as before v4.
if (!room.transport) fail('room exposes no transport facts');
if (room.transport.publicMode) fail('hub-door room should be in direct (tailnet) mode');
for (const stC of room.stations) {
  if (stC.proxy !== '/box/' + stC.node) fail('station ' + stC.node + ' proxy path: ' + stC.proxy);
  if (room.transport.baseFor(stC) !== 'http://' + stC.hostIp + ':' + stC.port) {
    fail('direct base for ' + stC.node + ': ' + room.transport.baseFor(stC));
  }
  if (room.transport.wsFor(stC) !== 'ws://' + stC.hostIp + ':' + stC.port + '/ws') {
    fail('direct ws for ' + stC.node + ': ' + room.transport.wsFor(stC));
  }
}
console.log('proxy addressing, direct mode: all 25 stations keep tailnet base + ws URLs; each carries its /box/<node> proxy path');

// --- a fresh room in a fresh vm context, served from
// the public origin, every box call answering 401.
function publicRoomRun(preStamp) {
  const byIdC = {};
  for (const id of ['stage', 'status', 'prompt', 'stationlist']) byIdC[id] = new El('div');
  const docC = {
    getElementById(id) { return byIdC[id] || null; },
    createElement(tag) {
      if (tag === 'canvas') return new CanvasEl();
      return new El(tag);
    },
    addEventListener(t, fn) { (docC._docListeners ||= {}); (docC._docListeners[t] ||= []).push(fn); },
    _docListeners: {},
  };
  const store = new Map();
  if (preStamp) store.set('ultima-sso-bounce', String(Date.now()));
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const navigations = [];
  const fetched = [];
  const wsUrls = [];
  const loc = {
    origin: 'https://reboot.phext.io', protocol: 'https:',
    host: 'reboot.phext.io', hostname: 'reboot.phext.io',
    pathname: '/room.html', search: '?guest=grady',
  };
  Object.defineProperty(loc, 'href', {
    get() { return 'https://reboot.phext.io/room.html?guest=grady'; },
    set(v) { navigations.push({ url: v, statusAtNav: byIdC.status._text }); },
  });
  const sandbox = {
    document: docC,
    location: loc,
    localStorage: storage,
    sessionStorage: storage,
    console,
    setTimeout, clearTimeout,
    URLSearchParams,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    requestAnimationFrame: () => {},
    WebSocket: class {
      constructor(url) { wsUrls.push(String(url)); this.readyState = 3; }
      send() {} close() {}
    },
    fetch: async (url) => {
      const u = String(url);
      fetched.push(u);
      if (u.includes('lab-roster.json')) return { ok: true, json: async () => roster };
      if (u.includes('lab-hosting.json')) return { ok: true, json: async () => hosting };
      if (u.includes('books.json')) return { ok: true, json: async () => booksData };
      if (u.includes('unlocks.json')) return { ok: true, json: async () => unlocksData };
      if (u.includes('/box/')) return { ok: false, status: 401, json: async () => ({}), text: async () => '' };
      throw new Error('unexpected fetch in Part C: ' + u);
    },
  };
  runInContext(roomSrc, createContext(sandbox), { filename: 'room.js' });
  return { sandbox, byIdC, navigations, fetched, wsUrls };
}

// run 1: a signed-out visitor. The first 401 must
// produce exactly one bounce to the house login URL —
// return target the room itself, ?guest= preserved —
// with the HUD line set before the navigation.
const run1 = publicRoomRun(false);
await waitFor(() => run1.sandbox.__room, 10000, 'public room boot');
const pub1 = run1.sandbox.__room;
if (!pub1.transport.publicMode) fail('public-origin room is not in public mode');
{
  const stA = pub1.stations[0];
  if (pub1.transport.baseFor(stA) !== '/box/aletheia-core') {
    fail('public base: ' + pub1.transport.baseFor(stA));
  }
  if (pub1.transport.wsFor(stA) !== 'wss://reboot.phext.io/box/aletheia-core/ws') {
    fail('public ws: ' + pub1.transport.wsFor(stA));
  }
}
if (!run1.wsUrls.includes('wss://reboot.phext.io/box/aletheia-core/ws')) {
  fail('live connect did not use the proxy ws URL: ' + run1.wsUrls.slice(0, 3).join(', '));
}
if (!run1.fetched.some((u) => u === '/box/aletheia-core/api/state')) {
  fail('no proxied state call recorded: ' + run1.fetched.slice(0, 6).join(', '));
}
await waitFor(() => (run1.navigations.length ? true : null), 10000, 'the SSO bounce');
await sleep(400); // the other stations' first polls land; the guard must hold
if (run1.navigations.length !== 1) {
  fail('bounces: got ' + run1.navigations.length + ', want exactly 1');
}
const wantLogin = '/api/auth/login?return=' + encodeURIComponent('/room.html?guest=grady');
if (run1.navigations[0].url !== wantLogin) {
  fail('bounce URL: got ' + run1.navigations[0].url + ', want ' + wantLogin);
}
if (!run1.navigations[0].statusAtNav.includes('signing you in via phext.tech')) {
  fail('HUD line at bounce: ' + run1.navigations[0].statusAtNav);
}
{
  const sso = pub1.transport.sso();
  if (!sso.bounced || sso.refused) fail('sso state after bounce: ' + JSON.stringify(sso));
}
console.log('SSO bounce: exactly one navigation to ' + wantLogin + ' — house login shape, return = the room with ?guest= preserved, HUD line set first');

// run 2: the same visitor back from sign-in (fresh
// sessionStorage stamp), the gate still refusing.
// No second bounce: the refusal lands in the HUD
// and the stations stay dark.
const run2 = publicRoomRun(true);
await waitFor(() => run2.sandbox.__room, 10000, 'returned room boot');
await waitFor(() => (run2.sandbox.__room.transport.sso().refused ? true : null),
  10000, 'the refusal after return');
await sleep(300);
if (run2.navigations.length !== 0) {
  fail('returned visitor bounced again: ' + JSON.stringify(run2.navigations));
}
if (!run2.byIdC.status._text.includes('did not admit this room')) {
  fail('refusal HUD line: ' + run2.byIdC.status._text);
}
console.log('SSO loop guard: a returned-but-refused visitor is not bounced again; the refusal is in the HUD, stations dark');

// ===========================================================================
// Part D — Room v5 SPIKE (?local=1, LOCAL-WASM-EXPLORATION.md §5)
// Runs as a child process in the main context — the way the
// exploration measured (§3). A vm sandbox taxes the caster's
// global-heavy loops ~30x (~190-270 ms/frame sandboxed vs ~6 ms
// main-context), which would gate the harness, not the page.
const partD = spawn(process.execPath,
  [new URL('./verify-room-partd.mjs', import.meta.url).pathname],
  { stdio: 'inherit' });
const partDExit = await new Promise((res) => partD.on('exit', res));
if (partDExit !== 0) fail('Part D (the ?local=1 spike) failed in its child process, exit ' + partDExit);

// ===========================================================================
// Part E — the async-frames rule (Will, 2026-12-08)
// Same main-context child-process reasoning as Part D.
const partE = spawn(process.execPath,
  [new URL('./verify-room-parte.mjs', import.meta.url).pathname],
  { stdio: 'inherit' });
const partEExit = await new Promise((res) => partE.on('exit', res));
if (partEExit !== 0) fail('Part E (async frames) failed in its child process, exit ' + partEExit);

console.log('PASS: all Room parts — fixtures A/B/B2/B3, proxy+SSO addressing C, local spike D, async frames E');
process.exit(0);
