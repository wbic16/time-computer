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
  addEventListener() {},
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

console.log('PASS: box server contract (power chain, blind run, yank, stream, restore) + room contract (25 stations)');
process.exit(0);
