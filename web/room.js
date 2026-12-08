// The Room — Ultima's spatial lab (ULTIMA-SPATIAL.md).
//
// A window, not an emulator: each of the 25 workstations
// is a Bux box running natively on its ranch node (the
// bux box server). This page ray-casts the room, draws
// each monitor from that station's live framebuffer
// stream (phosphor surface: per-cell excitation and
// decay, 1977a orange), and sends interaction — plugs,
// switches, keys — to the box servers, which own the
// physical graph. A station whose node is unreachable
// renders present and dark.
//
// Room v2 (Will's played findings, 2026-12-07): five
// lights per workstation — ceiling panel, desk lamp,
// phosphor, power LED, under-shelf strip — so the room
// is workable with every machine off, and furniture: a
// chair and a shelf hutch at every desk, wall shelving,
// a clock, a whiteboard, posters, plants, a rug.
//
// Plain JS, no dependencies. Copyright (c) 2026
// Phext, Inc. MIT license.

const VW = 480, VH = 300, FB_W = 280, FB_H = 192, FB_LEN = FB_W * FB_H;
const FOV = 66 * Math.PI / 180;
const PROJ = (VW / 2) / Math.tan(FOV / 2);
const CAM_H = 1.6;
const DECAY = 0.72; // per 1/60 s, the lab's phosphor constant

const stage = document.getElementById('stage');
const statusEl = document.getElementById('status');
const promptEl = document.getElementById('prompt');
const listEl = document.getElementById('stationlist');
const canvas = document.createElement('canvas');
canvas.width = VW;
canvas.height = VH;
stage.appendChild(canvas);
const ctx = canvas.getContext('2d');
const img = ctx.createImageData(VW, VH);

const cam = { x: 0, z: -3.2, yaw: 0 };
const keysDown = {};
let stations = [];
let boxes = [];       // raycast AABBs
let interactables = []; // subset of boxes
let fixtures = [];    // the five lights per station

// ---------------------------------------------------------------------------
// geometry

function addBox(list, x0, y0, z0, x1, y1, z1, type, station, color, field) {
  const b = { x0, y0, z0, x1, y1, z1, type, station, color, field: field || null };
  list.push(b);
  return b;
}

function addFixture(station, kind, x, y, z, radius, color, intensity) {
  const f = { station, kind, x, y, z, radius, color, intensity };
  fixtures.push(f);
  return f;
}

function buildRoom(roster) {
  boxes = [];
  interactables = [];
  fixtures = [];
  // walls
  addBox(boxes, -10.2, 0, -4.6, 10.2, 3.2, -4.3, 'wall', -1, [26, 20, 15]);
  addBox(boxes, -10.2, 0, 19.4, 10.2, 3.2, 19.7, 'wall', -1, [26, 20, 15]);
  addBox(boxes, -10.2, 0, -4.6, -9.9, 3.2, 19.7, 'wall', -1, [22, 17, 13]);
  addBox(boxes, 9.9, 0, -4.6, 10.2, 3.2, 19.7, 'wall', -1, [22, 17, 13]);
  buildRoomFurniture();
  const bookCols = [[150, 60, 50], [60, 110, 160], [70, 140, 80], [190, 150, 60], [130, 90, 160]];
  roster.forEach((r, i) => {
    const col = i % 5, row = (i / 5) | 0;
    const cx = (col - 2) * 3.6, cz = 1.6 + row * 3.6;
    stations[i].cx = cx;
    stations[i].cz = cz;
    addBox(boxes, cx - 0.85, 0, cz - 0.45, cx + 0.85, 0.74, cz + 0.45, 'desk', i, [74, 54, 34]);
    addBox(boxes, cx + 0.18, 0.74, cz - 0.02, cx + 0.73, 0.94, cz + 0.46, 'box', i, [168, 152, 128]);
    addBox(boxes, cx - 0.48, 0.74, cz + 0.22, cx + 0.18, 1.26, cz + 0.34, 'monitor', i, [52, 46, 40]);
    addBox(boxes, cx - 0.44, 0.80, cz + 0.185, cx + 0.14, 1.20, cz + 0.215, 'screen', i, [0, 0, 0]);
    addBox(boxes, cx - 0.42, 0.74, cz - 0.24, cx + 0.10, 0.77, cz - 0.06, 'keyboard', i, [140, 128, 108]);
    const plug = (x, y, z, field, color) => {
      const b = addBox(boxes, x - 0.045, y - 0.045, z - 0.045, x + 0.045, y + 0.045, z + 0.045, 'plug', i, color, field);
      interactables.push(b);
    };
    plug(cx - 0.72, 0.82, cz + 0.32, 'power_cable', [196, 60, 44]);       // on the desk, back left
    plug(cx + 0.45, 1.00, cz + 0.22, 'video_cable', [70, 110, 200]);      // on top of the box
    plug(cx + 0.45, 0.84, cz - 0.065, 'box_switch', [230, 140, 40]);      // the box's front face
    plug(cx + 0.235, 0.88, cz + 0.28, 'monitor_switch', [240, 200, 90]);  // the monitor's right bezel

    // --- furniture at the desk -------------------------------------------
    // chair, tucked at the desk front
    addBox(boxes, cx - 0.28, 0.44, cz - 1.02, cx + 0.28, 0.49, cz - 0.58, 'chair', i, [110, 52, 46]);
    addBox(boxes, cx - 0.28, 0.49, cz - 1.06, cx + 0.28, 1.04, cz - 0.99, 'chair', i, [96, 46, 40]);
    addBox(boxes, cx - 0.05, 0, cz - 0.85, cx + 0.05, 0.44, cz - 0.75, 'chair', i, [36, 32, 28]);
    // cable tray under the desk
    addBox(boxes, cx - 0.8, 0.52, cz + 0.08, cx + 0.8, 0.58, cz + 0.42, 'tray', i, [30, 26, 22]);
    // shelf hutch behind the desk: floor-standing posts,
    // two boards, books on the lower, a storage box above
    addBox(boxes, cx - 0.84, 0, cz + 0.56, cx - 0.78, 2.06, cz + 0.64, 'shelf', i, [70, 52, 36]);
    addBox(boxes, cx + 0.78, 0, cz + 0.56, cx + 0.84, 2.06, cz + 0.64, 'shelf', i, [70, 52, 36]);
    addBox(boxes, cx - 0.84, 1.48, cz + 0.52, cx + 0.84, 1.53, cz + 0.68, 'shelf', i, [84, 62, 40]);
    addBox(boxes, cx - 0.84, 2.0, cz + 0.52, cx + 0.84, 2.05, cz + 0.68, 'shelf', i, [84, 62, 40]);
    let bx = cx - 0.7;
    for (let k = 0; k < 4; k++) {
      const bw = 0.05 + ((i * 7 + k * 13) % 5) * 0.012;
      const bh = 0.2 + ((i * 3 + k * 11) % 6) * 0.02;
      addBox(boxes, bx, 1.53, cz + 0.55, bx + bw, 1.53 + bh, cz + 0.65, 'book', i, bookCols[(i + k) % 5]);
      bx += bw + 0.03;
    }
    addBox(boxes, cx + 0.3, 2.05, cz + 0.54, cx + 0.68, 2.32, cz + 0.66, 'storage', i, [120, 104, 84]);

    // --- the five lights --------------------------------------------------
    // 1. ceiling panel above the station (always on)
    addBox(boxes, cx - 0.55, 3.06, cz - 0.35, cx + 0.55, 3.18, cz + 0.35, 'fixture', i, [255, 244, 214], 'ceiling');
    addFixture(i, 'ceiling', cx, 3.1, cz, 2.9, [1.0, 0.96, 0.86], 0.95);
    // 2. desk lamp: base, post, and a head that is the
    // station's fifth interactable (default ON, Room-local)
    addBox(boxes, cx - 0.68, 0.74, cz - 0.36, cx - 0.56, 0.77, cz - 0.24, 'lampbody', i, [40, 36, 32]);
    addBox(boxes, cx - 0.635, 0.77, cz - 0.325, cx - 0.605, 1.08, cz - 0.295, 'lampbody', i, [40, 36, 32]);
    const head = addBox(boxes, cx - 0.64, 1.06, cz - 0.37, cx - 0.52, 1.16, cz - 0.25, 'plug', i, [255, 190, 90], 'lamp');
    interactables.push(head);
    addFixture(i, 'lamp', cx - 0.58, 1.11, cz - 0.31, 2.3, [1.0, 0.86, 0.6], 0.95);
    // 3. the monitor's phosphor (machine-powered; its glow
    // rides the desk term in the renderer, as in v1)
    addFixture(i, 'phosphor', cx - 0.15, 1.0, cz + 0.2, 1.7, [1.0, 0.52, 0.06], -1);
    // 4. the box's power LED, proud of the front face
    addBox(boxes, cx + 0.605, 0.885, cz - 0.048, cx + 0.635, 0.915, cz - 0.02, 'led', i, [24, 30, 26]);
    addFixture(i, 'led', cx + 0.62, 0.9, cz - 0.03, 0.8, [0.45, 1.0, 0.55], 0.35);
    // 5. under-shelf strip light behind the desk (always on)
    addBox(boxes, cx - 0.7, 1.42, cz + 0.545, cx + 0.7, 1.47, cz + 0.6, 'fixture', i, [255, 214, 150], 'sconce');
    addFixture(i, 'sconce', cx, 1.45, cz + 0.57, 2.6, [1.0, 0.82, 0.55], 0.6);
  });
  buildLightGrid();
}

// Room-scale furniture: the lab as a place people work in.
function buildRoomFurniture() {
  const bookCols = [[150, 60, 50], [60, 110, 160], [70, 140, 80], [190, 150, 60], [130, 90, 160], [200, 200, 190]];
  // shelving along the west wall: three units, books aboard
  for (const z0 of [1.2, 7.2, 13.2]) {
    const seed = (z0 * 10) | 0;
    for (const y of [0.5, 1.1, 1.7]) {
      addBox(boxes, -9.88, y, z0, -9.5, y + 0.05, z0 + 4.4, 'shelf', -1, [84, 62, 40]);
    }
    addBox(boxes, -9.88, 0, z0, -9.5, 2.25, z0 + 0.06, 'shelf', -1, [70, 52, 36]);
    addBox(boxes, -9.88, 0, z0 + 4.34, -9.5, 2.25, z0 + 4.4, 'shelf', -1, [70, 52, 36]);
    for (const y of [0.55, 1.15, 1.75]) {
      let bz = z0 + 0.25;
      for (let k = 0; k < 7; k++) {
        const bw = 0.16 + ((seed + k * 7) % 4) * 0.05;
        const bh = 0.24 + ((seed + k * 5) % 5) * 0.04;
        addBox(boxes, -9.86, y, bz, -9.56, y + bh, bz + bw, 'book', -1, bookCols[(seed + k) % 6]);
        bz += bw + 0.09;
        if (bz > z0 + 4.0) break;
      }
    }
    addBox(boxes, -9.86, 1.75, z0 + 3.2, -9.58, 2.05, z0 + 3.9, 'storage', -1, [120, 104, 84]);
  }
  // wall clock on the north wall, hands at ten past ten
  addBox(boxes, -0.45, 2.15, 19.28, 0.45, 2.95, 19.4, 'clock', -1, [228, 224, 208]);
  addBox(boxes, -0.03, 2.52, 19.24, 0.03, 2.88, 19.28, 'clockhand', -1, [28, 26, 24]);
  addBox(boxes, 0.0, 2.5, 19.24, 0.3, 2.56, 19.28, 'clockhand', -1, [28, 26, 24]);
  // sign bars beside the clock
  const signCols = [[255, 150, 50], [255, 120, 40], [255, 170, 70], [255, 140, 45], [255, 110, 35], [255, 160, 60]];
  for (let k = 0; k < 6; k++) {
    addBox(boxes, -3.3 + k * 1.1, 2.62, 19.3, -2.5 + k * 1.1, 2.9, 19.4, 'sign', -1, signCols[k]);
  }
  // whiteboard on the east wall, with writing and a tray
  addBox(boxes, 9.82, 1.0, 6.5, 9.9, 2.2, 9.5, 'whiteboard', -1, [222, 226, 222]);
  addBox(boxes, 9.79, 1.86, 7.0, 9.82, 1.92, 9.0, 'writing', -1, [60, 90, 160]);
  addBox(boxes, 9.79, 1.62, 7.0, 9.82, 1.68, 8.4, 'writing', -1, [180, 60, 50]);
  addBox(boxes, 9.79, 1.38, 7.0, 9.82, 1.44, 8.8, 'writing', -1, [60, 90, 160]);
  addBox(boxes, 9.8, 0.94, 6.5, 9.9, 1.0, 9.5, 'shelf', -1, [120, 116, 110]);
  // posters on the west wall
  addBox(boxes, -9.9, 1.25, -3.4, -9.84, 2.35, -1.9, 'poster', -1, [150, 60, 140]);
  addBox(boxes, -9.9, 1.55, -3.1, -9.83, 1.75, -2.2, 'poster', -1, [240, 200, 90]);
  addBox(boxes, -9.9, 1.25, 18.0, -9.84, 2.35, 19.3, 'poster', -1, [40, 120, 150]);
  // plants in three corners
  for (const [px, pz] of [[-9.25, -3.75], [9.25, 18.75], [-9.25, 18.75]]) {
    addBox(boxes, px - 0.22, 0, pz - 0.22, px + 0.22, 0.36, pz + 0.22, 'pot', -1, [122, 72, 42]);
    addBox(boxes, px - 0.3, 0.36, pz - 0.3, px + 0.3, 1.0, pz + 0.3, 'plant', -1, [44, 108, 50]);
    addBox(boxes, px - 0.18, 1.0, pz - 0.18, px + 0.18, 1.3, pz + 0.18, 'plant', -1, [54, 124, 58]);
  }
  // side table by the door, a book and a mug on it
  addBox(boxes, 2.25, 0, -3.8, 2.95, 0.56, -3.1, 'table', -1, [70, 52, 36]);
  addBox(boxes, 2.35, 0.56, -3.65, 2.7, 0.63, -3.3, 'book', -1, [150, 40, 40]);
  addBox(boxes, 2.78, 0.56, -3.35, 2.88, 0.66, -3.25, 'mug', -1, [205, 205, 200]);
}

// ---------------------------------------------------------------------------
// lighting: the fixtures' contribution, baked to a floor-plan
// grid. A shaded point only ever looks up its own cell, and a
// cell only ever sums the fixtures of the (at most four)
// stations whose centers bracket it — no per-pixel fixture
// loops. The grid rebuilds when a lamp toggles or an LED
// changes state. The phosphor is not baked: its glow rides
// the renderer's desk term, as in v1.

const GRID_X0 = -10.2, GRID_Z0 = -4.6, GRID_CELL = 0.3;
const GRID_NX = 68, GRID_NZ = 81;
let lightGrid = new Float32Array(GRID_NX * GRID_NZ * 3);
let lightSig = null;

function fixtureLight(f, x, z) {
  const dx = x - f.x, dz = z - f.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d >= f.radius) return 0;
  const t = 1 - d / f.radius;
  return f.intensity * t * t;
}

function stationLedLit(st) {
  return !!(st && st.state && st.state.physical && st.state.physical.power_cable && st.state.physical.box_switch);
}

function lightSignature() {
  let s = '';
  for (const st of stations) s += (st.lamp ? '1' : '0') + (stationLedLit(st) ? '1' : '0');
  return s;
}

function buildLightGrid() {
  lightGrid = new Float32Array(GRID_NX * GRID_NZ * 3);
  const byStation = new Map();
  for (const f of fixtures) {
    if (f.kind === 'phosphor') continue;
    if (!byStation.has(f.station)) byStation.set(f.station, []);
    byStation.get(f.station).push(f);
  }
  for (let gz = 0; gz < GRID_NZ; gz++) {
    for (let gx = 0; gx < GRID_NX; gx++) {
      const x = GRID_X0 + (gx + 0.5) * GRID_CELL;
      const z = GRID_Z0 + (gz + 0.5) * GRID_CELL;
      const cf = (x + 7.2) / 3.6, rf = (z - 1.6) / 3.6;
      let r = 0, g = 0, b = 0;
      for (const ci of [Math.floor(cf), Math.ceil(cf)]) {
        for (const ri of [Math.floor(rf), Math.ceil(rf)]) {
          if (ci < 0 || ci > 4 || ri < 0 || ri > 4) continue;
          const idx = ri * 5 + ci;
          const st = stations[idx];
          const list = byStation.get(idx);
          if (!st || !list) continue;
          for (const f of list) {
            if (f.kind === 'lamp' && !st.lamp) continue;
            if (f.kind === 'led' && !stationLedLit(st)) continue;
            const v = fixtureLight(f, x, z);
            if (v > 0) { r += v * f.color[0]; g += v * f.color[1]; b += v * f.color[2]; }
          }
        }
      }
      const o = (gz * GRID_NX + gx) * 3;
      lightGrid[o] = Math.min(1.5, r);
      lightGrid[o + 1] = Math.min(1.5, g);
      lightGrid[o + 2] = Math.min(1.5, b);
    }
  }
  lightSig = lightSignature();
}

function lightAt(x, z) {
  let gx = ((x - GRID_X0) / GRID_CELL) | 0;
  let gz = ((z - GRID_Z0) / GRID_CELL) | 0;
  gx = Math.max(0, Math.min(GRID_NX - 1, gx));
  gz = Math.max(0, Math.min(GRID_NZ - 1, gz));
  const o = (gz * GRID_NX + gx) * 3;
  return [lightGrid[o], lightGrid[o + 1], lightGrid[o + 2]];
}

function castRay(dx, dz, maxT) {
  // slab test against every AABB; returns nearest hit
  let best = null;
  for (const b of boxes) {
    let tmin = 0, tmax = maxT || 1e9, axis = -1;
    // x slab
    if (Math.abs(dx) < 1e-9) {
      if (cam.x < b.x0 || cam.x > b.x1) continue;
    } else {
      let t1 = (b.x0 - cam.x) / dx, t2 = (b.x1 - cam.x) / dx;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; axis = 0; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    // z slab
    if (Math.abs(dz) < 1e-9) {
      if (cam.z < b.z0 || cam.z > b.z1) continue;
    } else {
      let t1 = (b.z0 - cam.z) / dz, t2 = (b.z1 - cam.z) / dz;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) { tmin = t1; axis = 2; }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    // y slab (eye at CAM_H)
    {
      let t1 = (b.y0 - CAM_H) / 1, t2 = (b.y1 - CAM_H) / 1;
      void t1; void t2;
    }
    if (!best || tmin < best.t) {
      best = { t: tmin, box: b, axis, x: cam.x + dx * tmin, z: cam.z + dz * tmin };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// station state + transport

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function stationBase(st) {
  return 'http://' + st.hostIp + ':' + st.port;
}

function connectStation(st) {
  st.fb = {};            // machine -> Uint8Array
  st.phos = new Float32Array(FB_LEN);
  st.view = 0;
  st.excitation = 0;
  st.state = null;
  st.reachable = false;
  if (typeof WebSocket !== 'undefined') {
    try {
      const ws = new WebSocket('ws://' + st.hostIp + ':' + st.port + '/ws');
      st.ws = ws;
      ws.onopen = () => { st.reachable = true; };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.t === 'state') {
            st.state = msg.s;
            st.reachable = true;
          } else if (msg.t === 'fb') {
            st.fb[msg.m] = b64ToBytes(msg.b64);
            if (msg.m === st.view) noteFb(st);
          }
        } catch (e) { /* a bad frame never breaks the room */ }
      };
      ws.onclose = () => {
        st.reachable = false;
        setTimeout(() => { if (!st.dead) connectStationSoft(st); }, 5000);
      };
      ws.onerror = () => { try { ws.close(); } catch (e) {} };
    } catch (e) { /* fall through to polling */ }
  }
  pollStation(st);
}

function connectStationSoft(st) {
  // reconnect attempt without resetting the phosphor
  const keep = { fb: st.fb, phos: st.phos, view: st.view, state: st.state, excitation: st.excitation };
  connectStation(st);
  st.fb = keep.fb; st.phos = keep.phos; st.view = keep.view; st.state = keep.state; st.excitation = keep.excitation;
}

function noteFb(st) {
  const fb = st.fb[st.view];
  if (!fb) return;
  let sum = 0;
  for (let i = 0; i < FB_LEN; i++) sum += fb[i];
  st.excitation = sum / (FB_LEN * 255);
}

async function pollStation(st) {
  // HTTP fallback / heartbeat: state every 2 s; the
  // viewed framebuffer too when no WS is feeding it.
  for (;;) {
    try {
      const r = await fetch(stationBase(st) + '/api/state');
      if (r.ok) {
        st.state = await r.json();
        st.reachable = true;
        if (!st.ws || st.ws.readyState !== 1) {
          const fr = await fetch(stationBase(st) + '/api/fb64/' + st.view);
          if (fr.ok) {
            st.fb[st.view] = b64ToBytes(await fr.text());
            noteFb(st);
          }
        }
      } else {
        st.reachable = false;
      }
    } catch (e) {
      st.reachable = false;
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
}

function toggleInteractable(st, field) {
  // One path for every interactable. The desk lamp is Room
  // furniture — its state lives here, not on the box
  // server; the four plugs and switches are the server's.
  if (field === 'lamp') { st.lamp = !st.lamp; return; }
  togglePhysical(st, field);
}

async function togglePhysical(st, field) {
  try {
    if (st.ws && st.ws.readyState === 1) {
      st.ws.send(JSON.stringify({ t: 'phys', f: field }));
    }
    const r = await fetch(stationBase(st) + '/api/physical', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ field }),
    });
    if (r.ok) st.state = await r.json();
  } catch (e) { /* dark station: the plug simply doesn't answer */ }
}

async function sendKey(st, byte) {
  try {
    if (st.ws && st.ws.readyState === 1) {
      st.ws.send(JSON.stringify({ t: 'key', m: st.view, b: byte }));
      return;
    }
    await fetch(stationBase(st) + '/api/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ machine: st.view, byte }),
    });
  } catch (e) {}
}

// ---------------------------------------------------------------------------
// interaction

function centerTarget() {
  const dx = Math.sin(cam.yaw), dz = Math.cos(cam.yaw);
  // The interactables sit ON larger furniture — a cable end
  // on the desk, the lamp head above it — and the flat
  // caster's XZ slab test always reports the furniture
  // first. So the interactable path takes the nearest
  // interactable the center ray passes through, within
  // reach (2.8 m), whatever furniture shares its footprint.
  let best = null;
  for (const b of interactables) {
    let tmin = 0, tmax = 2.8;
    if (Math.abs(dx) < 1e-9) {
      if (cam.x < b.x0 || cam.x > b.x1) continue;
    } else {
      let t1 = (b.x0 - cam.x) / dx, t2 = (b.x1 - cam.x) / dx;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-9) {
      if (cam.z < b.z0 || cam.z > b.z1) continue;
    } else {
      let t1 = (b.z0 - cam.z) / dz, t2 = (b.z1 - cam.z) / dz;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (!best || tmin < best.t) {
      best = { t: tmin, box: b, x: cam.x + dx * tmin, z: cam.z + dz * tmin };
    }
  }
  return best;
}

const FIELD_LABEL = {
  power_cable: 'power cable',
  video_cable: 'video cable',
  box_switch: 'box power switch',
  monitor_switch: 'monitor switch',
  lamp: 'desk lamp',
};

function attendedStation() {
  let best = null, bestD = 2.6;
  for (const st of stations) {
    const d = Math.hypot(st.cx - cam.x, st.cz - cam.z);
    if (d < bestD) { bestD = d; best = st; }
  }
  return best;
}

function updatePrompt() {
  const hit = centerTarget();
  if (hit) {
    const st = stations[hit.box.station];
    if (hit.box.field === 'lamp') {
      promptEl.innerHTML = '<b>' + st.node + '</b> &middot; desk lamp is ' + (st.lamp ? 'ON' : 'OFF') +
        ' &mdash; press <b>E</b> to turn it ' + (st.lamp ? 'off' : 'on');
      return hit;
    }
    const on = st.state && st.state.physical[hit.box.field];
    promptEl.innerHTML = '<b>' + st.node + '</b> &middot; ' + FIELD_LABEL[hit.box.field] +
      ' is ' + (on ? 'ON' : 'OFF') + ' &mdash; press <b>E</b> to ' + (on ? 'disconnect' : 'connect');
    return hit;
  }
  const st = attendedStation();
  if (st) {
    promptEl.innerHTML = 'At <b>' + st.node + '</b> &middot; screen ' + (st.view + 1) +
      (st.state && st.state.powered ? ' &middot; running, ' + (st.state.cycles[st.view] || 0).toLocaleString() + ' cycles' : ' &middot; dark');
  } else {
    promptEl.textContent = '';
  }
  return null;
}

// ---------------------------------------------------------------------------
// rendering

function shade(color, f) {
  return [Math.min(255, color[0] * f), Math.min(255, color[1] * f), Math.min(255, color[2] * f)];
}

function render(dt) {
  // phosphor decay / excitation
  const decayF = Math.pow(DECAY, dt / 16.7);
  for (const st of stations) {
    const fb = st.fb[st.view];
    const lit = st.state && st.state.screen_lit;
    if (!fb && !st.phos.some((v) => v > 0.5)) continue;
    for (let i = 0; i < FB_LEN; i++) {
      const target = lit && fb ? fb[i] : 0;
      const d = st.phos[i] * decayF;
      st.phos[i] = target > d ? target : d;
    }
  }

  const data = img.data;
  const horizon = VH / 2;
  for (let cx = 0; cx < VW; cx++) {
    const rel = Math.atan((cx - VW / 2) / PROJ);
    const ang = cam.yaw + rel;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const hit = castRay(dx, dz, 60);
    const cosF = Math.cos(rel);
    let ceilTo = horizon, floorFrom = horizon;
    if (hit) {
      const t = hit.t * cosF;
      const yTop = horizon - (hit.box.y1 - CAM_H) * PROJ / t;
      const yBot = horizon - (hit.box.y0 - CAM_H) * PROJ / t;
      const fog = 1 / (1 + t * 0.055);
      const faceF = hit.axis === 0 ? 0.72 : 1.0;
      const target = centerTargetCache && centerTargetCache.box === hit.box;
      const L = lightAt(hit.x, hit.z);
      for (let y = 0; y < VH; y++) {
        const o = (y * VW + cx) * 4;
        if (y < yTop) {
          data[o] = 5 + L[0] * 9; data[o + 1] = 4 + L[1] * 9; data[o + 2] = 3 + L[2] * 9; data[o + 3] = 255;
        } else if (y <= yBot) {
          if (hit.box.type === 'screen') {
            const st = stations[hit.box.station];
            const u = Math.min(FB_W - 1, Math.max(0, ((hit.x - hit.box.x0) / (hit.box.x1 - hit.box.x0) * FB_W) | 0));
            const v = Math.min(FB_H - 1, Math.max(0, ((1 - (y - yTop) / Math.max(1, yBot - yTop)) * FB_H) | 0));
            const pv = st ? st.phos[v * FB_W + u] : 0;
            data[o] = pv; data[o + 1] = pv * 0.52; data[o + 2] = pv * 0.06; data[o + 3] = 255;
          } else if (hit.box.type === 'fixture') {
            // emissive: ceiling panels and shelf strips burn
            // steady, independent of any machine
            const c = shade(hit.box.color, 0.3 + 0.7 * fog);
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          } else if (hit.box.type === 'led') {
            const st = stations[hit.box.station];
            const c = stationLedLit(st) ? shade([90, 255, 130], 0.35 + 0.65 * fog) : [16, 20, 18];
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          } else {
            let c = shade(hit.box.color, fog * faceF * (target ? 1.7 : 1));
            c = [
              Math.min(255, c[0] + hit.box.color[0] * L[0] * 0.7),
              Math.min(255, c[1] + hit.box.color[1] * L[1] * 0.7),
              Math.min(255, c[2] + hit.box.color[2] * L[2] * 0.7),
            ];
            if (hit.box.type === 'desk') {
              const st = stations[hit.box.station];
              if (st) {
                const g = st.excitation * 90 * fog;
                c = [c[0] + g, c[1] + g * 0.52, c[2] + g * 0.06];
              }
            }
            if (hit.box.type === 'plug') {
              const st = stations[hit.box.station];
              if (hit.box.field === 'lamp') {
                if (st && st.lamp) c = shade([255, 200, 115], (0.35 + 0.65 * fog) * (target ? 1.4 : 1));
              } else {
                const on = st && st.state && st.state.physical[hit.box.field];
                if (on) c = shade([90, 230, 120], fog * (target ? 1.7 : 1));
              }
            }
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          }
        } else {
          // floor: checker by world position at this row's depth;
          // the center walkway carries a rug
          const p = y - horizon + 0.5;
          const dist = (CAM_H * PROJ) / p * 1.0;
          const wx = cam.x + dx * dist / cosF * cosF; // approx along-ray point
          const wz = cam.z + dz * dist / cosF * cosF;
          let fr, fg, fb2;
          if (wx > -1.9 && wx < 1.9 && wz > -3.6 && wz < 18.6) {
            const rc = ((Math.floor(wx * 2) + Math.floor(wz * 2)) & 1) ? 54 : 42;
            fr = rc; fg = rc * 0.4; fb2 = rc * 0.44;
          } else {
            const check = ((Math.floor(wx * 2) + Math.floor(wz * 2)) & 1) ? 16 : 11;
            fr = check; fg = check * 0.8; fb2 = check * 0.6;
          }
          const ff = 1 / (1 + dist * 0.10);
          const Lf = lightAt(wx, wz);
          data[o] = fr * ff * 0.55 + fr * Lf[0] * 1.1 + 4;
          data[o + 1] = fg * ff * 0.55 + fg * Lf[1] * 1.1 + 3;
          data[o + 2] = fb2 * ff * 0.55 + fb2 * Lf[2] * 1.1 + 2;
          data[o + 3] = 255;
        }
      }
      ceilTo = yTop; floorFrom = yBot;
      void ceilTo; void floorFrom;
    } else {
      for (let y = 0; y < VH; y++) {
        const o = (y * VW + cx) * 4;
        if (y < horizon) {
          data[o] = 5; data[o + 1] = 4; data[o + 2] = 3;
        } else {
          const p = y - horizon + 0.5;
          const dist = (CAM_H * PROJ) / p;
          const wx = cam.x + dx * dist / cosF * cosF;
          const wz = cam.z + dz * dist / cosF * cosF;
          const ff = 1 / (1 + dist * 0.10);
          const Lf = lightAt(wx, wz);
          data[o] = 14 * ff * 0.55 + 14 * Lf[0] * 0.95 + 4;
          data[o + 1] = 11 * ff * 0.55 + 11 * Lf[1] * 0.95 + 3;
          data[o + 2] = 8 * ff * 0.55 + 8 * Lf[2] * 0.95 + 2;
        }
        data[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

let centerTargetCache = null;
let lastFrame = Date.now();
function frame() {
  const now = Date.now();
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;
  // movement
  const step = 0.0032 * dt;
  const turn = 0.0026 * dt;
  const fwd = (keysDown['KeyW'] || keysDown['ArrowUp'] ? 1 : 0) - (keysDown['KeyS'] || keysDown['ArrowDown'] ? 1 : 0);
  const strafe = (keysDown['KeyD'] ? 1 : 0) - (keysDown['KeyA'] ? 1 : 0);
  if (keysDown['ArrowLeft']) cam.yaw -= turn;
  if (keysDown['ArrowRight']) cam.yaw += turn;
  if (fwd || strafe) {
    const sx = Math.sin(cam.yaw), sz = Math.cos(cam.yaw);
    const nx = cam.x + (sx * fwd + sz * strafe) * step;
    const nz = cam.z + (sz * fwd - sx * strafe) * step;
    if (nx > -9.4 && nx < 9.4 && nz > -3.9 && nz < 18.9) {
      let blocked = false;
      for (const st of stations) {
        if (Math.abs(nx - st.cx) < 1.05 && Math.abs(nz - st.cz) < 0.75) { blocked = true; break; }
      }
      if (!blocked) { cam.x = nx; cam.z = nz; }
    }
  }
  centerTargetCache = centerTarget();
  if (lightSignature() !== lightSig) buildLightGrid();
  render(dt);
  updatePrompt();
  refreshList();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// station list overlay

const rowEls = [];
function buildList() {
  listEl.innerHTML = '';
  rowEls.length = 0;
  for (const st of stations) {
    const row = document.createElement('div');
    row.className = 'row';
    const dot = document.createElement('span');
    dot.className = 'dot';
    row.appendChild(dot);
    const name = document.createElement('span');
    name.textContent = st.node;
    row.appendChild(name);
    if (st.hostedBy !== st.node) {
      const host = document.createElement('span');
      host.className = 'host';
      host.textContent = 'via ' + st.hostedBy;
      row.appendChild(host);
    }
    row.addEventListener('click', () => {
      cam.x = st.cx;
      cam.z = st.cz - 1.7;
      cam.yaw = 0;
    });
    listEl.appendChild(row);
    rowEls.push(row);
  }
}

let listTick = 0;
function refreshList() {
  if ((listTick++ & 31) !== 0) return;
  stations.forEach((st, i) => {
    const row = rowEls[i];
    if (!row) return;
    let cls = 'row';
    if (st.state && st.state.screen_lit) cls += ' lit';
    else if (st.state && st.state.powered) cls += ' on';
    row.className = cls;
  });
}

// ---------------------------------------------------------------------------
// input

document.addEventListener('keydown', (e) => {
  keysDown[e.code] = true;
  const st = attendedStation();
  if (e.code === 'KeyE') {
    const hit = centerTarget();
    if (hit) toggleInteractable(stations[hit.box.station], hit.box.field);
    return;
  }
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    if (st && st.state) {
      st.view = (st.view + (e.code === 'BracketRight' ? 1 : st.state.machines - 1)) % st.state.machines;
      st.phos = new Float32Array(FB_LEN);
      noteFb(st);
    }
    return;
  }
  if (st && st.state && st.state.powered && e.key && e.key.length === 1) {
    let b = e.key.toUpperCase().charCodeAt(0);
    sendKey(st, b);
  } else if (st && st.state && st.state.powered && e.code === 'Enter') {
    sendKey(st, 13);
  } else if (st && st.state && st.state.powered && e.code === 'Backspace') {
    sendKey(st, 127);
  }
});
document.addEventListener('keyup', (e) => { keysDown[e.code] = false; });

let dragging = false, lastMX = 0;
canvas.addEventListener('mousedown', (e) => {
  dragging = true;
  lastMX = e.clientX || 0;
  const hit = centerTarget();
  if (hit) toggleInteractable(stations[hit.box.station], hit.box.field);
});
document.addEventListener('mouseup', () => { dragging = false; });
document.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  const x = e.clientX || 0;
  cam.yaw += (x - lastMX) * 0.005;
  lastMX = x;
});

// ---------------------------------------------------------------------------
// boot

async function boot() {
  try {
    const [rosterR, hostingR] = await Promise.all([fetch('lab-roster.json'), fetch('lab-hosting.json')]);
    const roster = (await rosterR.json()).stations;
    const hosting = (await hostingR.json()).stations;
    const hostBy = {};
    for (const h of hosting) hostBy[h.station] = h;
    stations = roster.map((r) => {
      const h = hostBy[r.station] || {};
      return {
        idx: r.station - 1,
        station: r.station,
        node: r.node,
        ip: r.ip,
        variant: r.variant,
        hostedBy: h.hosted_by || r.node,
        hostIp: h.host_ip || r.ip,
        port: h.port || 19770,
        cx: 0, cz: 0, state: null, fb: {}, phos: new Float32Array(FB_LEN),
        view: 0, excitation: 0, reachable: false, ws: null, lamp: true,
      };
    });
    buildRoom(roster);
    buildList();
    for (const st of stations) connectStation(st);
    statusEl.textContent = 'The lab is open: ' + stations.length + ' workstations. Every plug and switch is live — the boxes own the truth.';
    globalThis.__room = { stations, cam, fixtures, lightAt, boxes, interactables };
    requestAnimationFrame(frame);
  } catch (err) {
    statusEl.textContent = 'The roster did not load: ' + err.message;
  }
}

boot();
