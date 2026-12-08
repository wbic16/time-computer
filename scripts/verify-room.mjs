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
// Exits nonzero on failure.
//
// Usage: node scripts/verify-room.mjs
// Env: BUX_DIR (default /home/wbic16/bux-fix-main)
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';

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

console.log('PASS: box server contract (power chain, blind run, yank, stream, restore) + room contract (25 stations) + room v2 (5 lights/station, brightness floors, lamp path)');
process.exit(0);
