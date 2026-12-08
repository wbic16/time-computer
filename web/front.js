// The Bux Computers front door (EE 3104).
//
// One Bux machine, one big monitor, and the launch
// disk: the screen is drawn by the machine's own 6502
// running the launch program - nothing here simulates
// the boot. ENTER (or a tap on the monitor, or the
// link below) walks through the door into the lab.
//
// Copyright (c) 2026 Phext, Inc. MIT license.

const W = 280, H = 192, FB_LEN = W * H;
const DECAY = 0.72; // Bux CRT phosphor decay per presented frame

let ex = null;
let memory = null;
let pane = null;
let entered = false;

function setStatus(html) {
  document.getElementById('status').innerHTML = html;
}

function buildPane() {
  const stage = document.getElementById('stage');
  const canvas = document.createElement('canvas');
  canvas.width = W * 3;
  canvas.height = H * 3;
  canvas.id = 'door';
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const offCtx = off.getContext('2d');
  pane = {
    canvas, ctx: canvas.getContext('2d'),
    off, offCtx, img: offCtx.createImageData(W, H),
    glow: new Float32Array(FB_LEN),
  };
  stage.appendChild(canvas);
  canvas.addEventListener('click', enterLab);
  canvas.addEventListener('dblclick', () => {
    if (!canvas.requestFullscreen) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else canvas.requestFullscreen();
  });
}

function renderPane() {
  const ptr = ex.ultima_fb_ptr(0);
  if (!ptr) return;
  const fb = new Uint8Array(memory.buffer, ptr, FB_LEN);
  const d = pane.img.data;
  const glow = pane.glow;
  for (let k = 0; k < FB_LEN; k++) {
    const lit = fb[k];
    const decayed = glow[k] * DECAY;
    const v = lit > decayed ? lit : decayed;
    glow[k] = v;
    const o = k * 4;
    d[o] = v;                    // red: full intensity
    d[o + 1] = v * 0.52;         // green: orange phosphor
    d[o + 2] = v * 0.06;         // blue: a trace
    d[o + 3] = 255;
  }
  pane.offCtx.putImageData(pane.img, 0, 0);
  pane.ctx.imageSmoothingEnabled = true;
  pane.ctx.drawImage(pane.off, 0, 0, pane.canvas.width, pane.canvas.height);
}

// The machine runs on its own clock (Will's rule,
// 2026-12-08: frames run async — the sim's frame
// rate is not the visualizer's). A timer driver
// advances it by the wall time actually elapsed,
// in whole 1/60 s frames, capped at 6 frames per
// tick so a stalled tab drops machine time instead
// of bursting through a backlog. The render loop
// below only samples the latest framebuffer, at
// whatever rate the display paints.
let simTimer = null;
function startSim() {
  if (simTimer) return;
  let last = Date.now();
  let acc = 0;
  simTimer = setInterval(() => {
    if (!ex) return;
    const now = Date.now();
    acc += now - last;
    last = now;
    let n = Math.floor(acc / (1000 / 60));
    if (n > 6) { n = 6; acc = 0; } else { acc -= n * (1000 / 60); }
    for (let i = 0; i < n; i++) ex.ultima_run_frame();
  }, 10);
  // A background driver must not pin its host's
  // lifetime: in node (the gates) an unref'd timer
  // lets the process exit when its work is done.
  if (typeof simTimer === 'object' && simTimer.unref) simTimer.unref();
}

function frame() {
  renderPane();
  requestAnimationFrame(frame);
}

function enterLab() {
  if (entered) return;
  entered = true;
  location.href = 'lab.html';
}

async function boot() {
  buildPane();
  try {
    const resp = await fetch('bux.wasm');
    if (!resp.ok) throw new Error('fetch bux.wasm: HTTP ' + resp.status);
    const buf = await resp.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(buf, {});
    ex = instance.exports;
    memory = ex.memory;
    ex.ultima_boot();
    ex.ultima_set_focus(0);
    const dresp = await fetch('launch-disk.img');
    if (!dresp.ok) throw new Error('fetch launch-disk.img: HTTP ' + dresp.status);
    const disk = new Uint8Array(await dresp.arrayBuffer());
    const sptr = ex.ultima_disk_stage_ptr(disk.length);
    new Uint8Array(memory.buffer, sptr, disk.length).set(disk);
    if (ex.ultima_disk_commit(0) !== 0) throw new Error('the launch disk was rejected');
    if (ex.ultima_boot_disk(0) !== 0) throw new Error('the launch disk did not boot');
    setStatus('The screen above is drawn by a real Bux machine, running the launch disk. ' +
      'Press <b>ENTER</b> to enter the lab.');
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') enterLab();
    });
    startSim();
    requestAnimationFrame(frame);
  } catch (err) {
    setStatus('<span class="err">Boot failed: ' + err.message + '</span>');
  }
}

boot();
