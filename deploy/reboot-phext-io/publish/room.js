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

// ---------------------------------------------------------------------------
// geometry

function addBox(list, x0, y0, z0, x1, y1, z1, type, station, color, field) {
  const b = { x0, y0, z0, x1, y1, z1, type, station, color, field: field || null };
  list.push(b);
  return b;
}

function buildRoom(roster) {
  boxes = [];
  interactables = [];
  // walls
  addBox(boxes, -10.2, 0, -4.6, 10.2, 3.2, -4.3, 'wall', -1, [26, 20, 15]);
  addBox(boxes, -10.2, 0, 19.4, 10.2, 3.2, 19.7, 'wall', -1, [26, 20, 15]);
  addBox(boxes, -10.2, 0, -4.6, -9.9, 3.2, 19.7, 'wall', -1, [22, 17, 13]);
  addBox(boxes, 9.9, 0, -4.6, 10.2, 3.2, 19.7, 'wall', -1, [22, 17, 13]);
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
  });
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
  let best = null;
  for (const b of interactables) {
    // cheap: cast against the full box list but keep only plugs
    void b;
  }
  const hit = castRay(dx, dz, 2.8);
  if (hit && hit.box.type === 'plug') best = hit;
  return best;
}

const FIELD_LABEL = {
  power_cable: 'power cable',
  video_cable: 'video cable',
  box_switch: 'box power switch',
  monitor_switch: 'monitor switch',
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
      for (let y = 0; y < VH; y++) {
        const o = (y * VW + cx) * 4;
        if (y < yTop) {
          data[o] = 5; data[o + 1] = 4; data[o + 2] = 3; data[o + 3] = 255;
        } else if (y <= yBot) {
          if (hit.box.type === 'screen') {
            const st = stations[hit.box.station];
            const u = Math.min(FB_W - 1, Math.max(0, ((hit.x - hit.box.x0) / (hit.box.x1 - hit.box.x0) * FB_W) | 0));
            const v = Math.min(FB_H - 1, Math.max(0, ((1 - (y - yTop) / Math.max(1, yBot - yTop)) * FB_H) | 0));
            const pv = st ? st.phos[v * FB_W + u] : 0;
            data[o] = pv; data[o + 1] = pv * 0.52; data[o + 2] = pv * 0.06; data[o + 3] = 255;
          } else {
            let c = shade(hit.box.color, fog * faceF * (target ? 1.7 : 1));
            if (hit.box.type === 'desk') {
              const st = stations[hit.box.station];
              if (st) {
                const g = st.excitation * 90 * fog;
                c = [c[0] + g, c[1] + g * 0.52, c[2] + g * 0.06];
              }
            }
            if (hit.box.type === 'plug') {
              const st = stations[hit.box.station];
              const on = st && st.state && st.state.physical[hit.box.field];
              if (on) c = shade([90, 230, 120], fog * (target ? 1.7 : 1));
            }
            data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
          }
        } else {
          // floor: checker by world position at this row's depth
          const p = y - horizon + 0.5;
          const dist = (CAM_H * PROJ) / p * 1.0;
          const wx = cam.x + dx * dist / cosF * cosF; // approx along-ray point
          const wz = cam.z + dz * dist / cosF * cosF;
          const check = ((Math.floor(wx * 2) + Math.floor(wz * 2)) & 1) ? 16 : 11;
          const ff = 1 / (1 + dist * 0.10);
          data[o] = check * ff + 4; data[o + 1] = check * 0.8 * ff + 3; data[o + 2] = check * 0.6 * ff + 2; data[o + 3] = 255;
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
          const ff = 1 / (1 + dist * 0.10);
          data[o] = 14 * ff + 4; data[o + 1] = 11 * ff + 3; data[o + 2] = 8 * ff + 2;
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
    if (hit) togglePhysical(stations[hit.box.station], hit.box.field);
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
  if (hit) togglePhysical(stations[hit.box.station], hit.box.field);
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
        view: 0, excitation: 0, reachable: false, ws: null,
      };
    });
    buildRoom(roster);
    buildList();
    for (const st of stations) connectStation(st);
    statusEl.textContent = 'The lab is open: ' + stations.length + ' workstations. Every plug and switch is live — the boxes own the truth.';
    globalThis.__room = { stations, cam };
    requestAnimationFrame(frame);
  } catch (err) {
    statusEl.textContent = 'The roster did not load: ' + err.message;
  }
}

boot();
