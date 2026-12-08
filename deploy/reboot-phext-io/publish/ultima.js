// Ultima workstation page logic. Hand-rolled: fetch the Bux WASM
// module, boot the quad-box, blit each machine's 280x192
// framebuffer to its pane with phosphor persistence, route the
// keyboard through the KVM focus, and support user ROM import.
// Copyright (c) 2026 Phext, Inc. MIT license.
'use strict';

const W = 280, H = 192, FB_LEN = W * H;
const DECAY = 0.72; // Bux CRT phosphor decay per presented frame

let ex = null;        // wasm exports
let memory = null;    // wasm linear memory
let focus = 0;
const panes = [];     // {canvas, ctx, off, offCtx, img, glow:Float32Array, tag}

const statusEl = document.getElementById('status');
function setStatus(html) { statusEl.innerHTML = html; }

// The machine shelf: one Bux box per model year, each
// its own pinned build of the same byte-identical core
// (MODELS.md) — the year lives in the consts around
// the core. Picking a machine swaps the whole lab.
const MODELS = {
  s1977: { name: 'S1977', sub: 'THE FOUNDING QUAD', wasm: 'bux-s1977.wasm', machines: 4, ssdBytes: 8388608, ssdBps: 262144, spec: '4 \u00D7 262144 Hz \u00B7 64 KB each \u00B7 8 MB SSD' },
  s1979: { name: 'S1979', sub: 'THE CLOCK PRODUCT', wasm: 'bux-s1979.wasm', machines: 4, ssdBytes: 8388608, ssdBps: 262144, spec: '4 \u00D7 500000 Hz \u00B7 64 KB each \u00B7 8 MB SSD' },
  s1981: { name: 'S1981', sub: 'THE MEMORY PRODUCT', wasm: 'bux-s1981.wasm', machines: 4, ssdBytes: 8388608, ssdBps: 262144, spec: '4 \u00D7 500000 Hz \u00B7 128 KB each \u00B7 8 MB SSD' },
  s1982: { name: 'S1982', sub: 'THE DELIVERABLE', wasm: 'bux.wasm', machines: 8, ssdBytes: 10485760, ssdBps: 614400, spec: '8 \u00D7 1000000 Hz \u00B7 64 KB each \u00B7 10 MB SSD' },
};
let currentModel = 's1982';
let switching = false;
// Assigned by installDiskControls; the pane drop
// wiring lives at module level so a model switch can
// rebind the fresh panes' drives.
let bootDiskBytes = null;
let fetchMedia = null;

function buildPanes(count) {
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  panes.length = 0;
  for (let i = 0; i < count; i++) {
    const wrap = document.createElement('div');
    wrap.className = 'pane' + (i === 0 ? ' focused' : '');
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = 'MACHINE ' + i;
    const canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    wrap.appendChild(tag); wrap.appendChild(canvas);
    grid.appendChild(wrap);
    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const offCtx = off.getContext('2d');
    const p = {
      wrap, tag, canvas, ctx: canvas.getContext('2d'),
      off, offCtx, img: offCtx.createImageData(W, H),
      glow: new Float32Array(FB_LEN),
    };
    canvas.addEventListener('click', () => setFocus(i));
    canvas.addEventListener('touchend', (e) => { e.preventDefault(); setFocus(i); }, { passive: false });
    canvas.addEventListener('dblclick', () => {
      setFocus(i);
      if (document.fullscreenElement) document.exitFullscreen();
      else if (canvas.requestFullscreen) canvas.requestFullscreen();
    });
    // The physical drive render: a Disk II floppy slot
    // and a hot-plug SSD caddy, both drop targets.
    const drive = document.createElement('div');
    drive.className = 'drive';
    const mkSlot = (via, inner, label) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.dataset.via = via;
      const fill = document.createElement('span');
      fill.className = inner;
      const led = document.createElement('span');
      led.className = 'led' + (via === 'ssd' ? ' g' : '');
      const lab = document.createElement('span');
      lab.className = 'drive-label';
      lab.textContent = label;
      slot.appendChild(fill); slot.appendChild(led); slot.appendChild(lab);
      return slot;
    };
    const floppySlot = mkSlot('floppy', 'mouth', 'DISK II');
    const ssdSlot = mkSlot('ssd', 'grip', 'SSD · HOT-PLUG');
    drive.appendChild(floppySlot); drive.appendChild(ssdSlot);
    wrap.appendChild(drive);
    p.slots = [floppySlot, ssdSlot];
    panes.push(p);
  }
}

function setFocus(i) {
  focus = i;
  panes.forEach((p, j) => p.wrap.classList.toggle('focused', j === i));
  if (ex) ex.ultima_set_focus(i);
}

function renderPane(i) {
  const p = panes[i];
  const ptr = ex.ultima_fb_ptr(i);
  if (!ptr) return;
  const fb = new Uint8Array(memory.buffer, ptr, FB_LEN);
  const d = p.img.data;
  const glow = p.glow;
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
  p.offCtx.putImageData(p.img, 0, 0);
  p.ctx.imageSmoothingEnabled = true;
  p.ctx.drawImage(p.off, 0, 0, p.canvas.width, p.canvas.height);
}

// The box runs on its own clock (Will's rule,
// 2026-12-08: frames run async — the sim's frame
// rate is not the visualizer's). A timer driver
// advances the machines by the wall time actually
// elapsed, in whole 1/60 s frames, capped at 6
// frames per tick so a stalled tab drops machine
// time instead of bursting through a backlog. The
// render loop below only samples the latest
// framebuffers, at whatever rate the display
// paints; when no new frame exists it re-paints
// the last one (the phosphor decay in renderPane
// is display physics and lives there).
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

let cycleTimer = 0;
function frame(ts) {
  for (let i = 0; i < panes.length; i++) renderPane(i);
  if (ts - cycleTimer > 500) {
    cycleTimer = ts;
    const counts = panes.map((_, i) => Number(ex.ultima_cycles(i))).join(' · ');
    panes.forEach((p, i) => {
      p.tag.textContent = 'MACHINE ' + i + ' · ' + Number(ex.ultima_cycles(i)).toLocaleString() + ' CYC';
    });
    void counts;
  }
  requestAnimationFrame(frame);
}

// The one input path into the focused machine. The physical
// keyboard handler and every on-screen key call this, so KVM
// focus behavior is identical however a byte arrives.
function sendByte(byte) {
  if (!ex) return;
  ex.ultima_key(byte);
}

function installKeyboard() {
  document.addEventListener('keydown', (e) => {
    if (!ex) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    let byte = null;
    if (e.key === 'Enter') byte = 13;
    else if (e.key === 'Backspace') byte = 127;
    else if (e.key.length === 1) {
      const c = e.key.charCodeAt(0);
      if (c < 128) byte = c;
    }
    if (byte !== null) {
      e.preventDefault();
      sendByte(byte);
    }
  });
}

// On-screen keyboard for touch data entry (Will, EE 1863):
// the full set the Phext, Inc. ROM monitor needs. Buttons
// fire on pointerdown with preventDefault — no tap delay,
// no focus theft, no synthesized-click double-fire.
const KBD_ROWS = [
  '1234567890',
  'QWERTYUIOP',
  'ASDFGHJKL',
  'ZXCVBNM',
];
function buildKeyboard() {
  const kbd = document.getElementById('kbd');
  const mkKey = (label, byte, cls) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kbd-key' + (cls ? ' ' + cls : '');
    b.textContent = label;
    b.dataset.byte = String(byte);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); sendByte(byte); });
    return b;
  };
  for (const row of KBD_ROWS) {
    const r = document.createElement('div');
    r.className = 'kbd-row';
    for (const ch of row) r.appendChild(mkKey(ch, ch.charCodeAt(0)));
    if (row === 'ZXCVBNM') r.appendChild(mkKey('⌫', 127, 'med'));
    kbd.appendChild(r);
  }
  const last = document.createElement('div');
  last.className = 'kbd-row';
  for (const ch of ':./;') last.appendChild(mkKey(ch, ch.charCodeAt(0)));
  last.appendChild(mkKey('SPACE', 32, 'wide'));
  last.appendChild(mkKey('ENTER ⏎', 13, 'med'));
  kbd.appendChild(last);
  document.getElementById('kbdtoggle').addEventListener('click', () => {
    const shown = getComputedStyle(kbd).display !== 'none';
    kbd.classList.toggle('show', !shown);
    kbd.classList.toggle('hide', shown);
  });
}

async function sha256Hex(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function installControls() {
  document.getElementById('reset').addEventListener('click', () => {
    ex.ultima_reset_all();
    setStatus('All machines reset to their boot images. Focused machine: <b>' + focus + '</b>.');
  });
  document.getElementById('restore').addEventListener('click', () => {
    ex.ultima_rom_restore(focus);
    setStatus('Machine <b>' + focus + '</b> restored to the <b>Phext, Inc. ROM</b> and rebooted.');
  });
  document.getElementById('romfile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length === 0 || bytes.length > 65536) {
      setStatus('<span class="err">ROM import rejected: file is ' + bytes.length +
        ' bytes (must be 1..65536).</span>');
      return;
    }
    const hex = await sha256Hex(buf);
    const ptr = ex.ultima_rom_stage_ptr(bytes.length);
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    ex.ultima_rom_commit(focus);
    setStatus('Imported ROM on machine <b>' + focus + '</b>: <b>' + file.name + '</b> · ' +
      bytes.length + ' bytes · sha256 <b>' + hex + '</b> · loaded at $' +
      (0x10000 - bytes.length).toString(16).toUpperCase().padStart(4, '0') + ', machine rebooted.');
  });
}

function installDiskControls() {
  const MEDIA = {
    demo: { file: 'demo-disk.img', name: 'demo-disk.img (Phext, Inc.)', via: 'floppy' },
    test: { file: 'test-dos.dsk', name: 'test-dos.dsk (Phext, Inc. test image, real format)', via: 'floppy' },
    ssddemo: { file: 'demo-ssd.img', name: 'demo-ssd.img (Phext, Inc.)', via: 'ssd' },
  };
  const flashDrive = (idx, via) => {
    const p = panes[idx];
    if (!p || !p.slots) return;
    const slot = p.slots.find(sl => sl.dataset.via === via) || p.slots[0];
    slot.classList.add('active');
    setTimeout(() => slot.classList.remove('active'), 1400);
  };
  bootDiskBytes = async (bytes, name, target = focus, via = 'floppy') => {
    if (via === 'ssd') {
      // The hot-plug SSD path: Bux-standard images
      // only — a real Disk II image belongs in the
      // floppy slot, where the slot-6 emulation lives.
      if (bytes.length === 143360) {
        setStatus('<span class="err">' + name + ' is a real Disk II image — drop it on the floppy slot, not the SSD caddy.</span>');
        return;
      }
      if (bytes.length === 0 || bytes.length > MODELS[currentModel].ssdBytes) {
        setStatus('<span class="err">SSD insert rejected: ' + name + ' is ' + bytes.length +
          ' bytes (this model\'s SSD holds 1..' + MODELS[currentModel].ssdBytes + ').</span>');
        return;
      }
      const hex = await sha256Hex(bytes.buffer);
      const ptr = ex.ultima_disk_stage_ptr(bytes.length);
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      if (ex.ultima_ssd_commit(target) !== 0) {
        setStatus('<span class="err">SSD insert failed on machine <b>' + target + '</b>.</span>');
        return;
      }
      flashDrive(target, 'ssd');
      if (ex.ultima_ssd_boot(target) !== 0) {
        setStatus('<span class="err">Machine <b>' + target + '</b>: <b>' + name +
          '</b> is in the SSD but blank — nothing to boot.</span>');
        return;
      }
      setFocus(target);
      setStatus('Hot-plugged the SSD on machine <b>' + target + '</b> and booted it: <b>' + name + '</b> · ' +
        bytes.length + ' bytes · sha256 <b>' + hex + '</b> · sector 0 at $0800, follow-ups through the SSD registers at ' + MODELS[currentModel].ssdBps.toLocaleString('en-US') + ' B/s.');
      return;
    }
    if (bytes.length === 143360) {
      // A real Disk II image: the machine enters the
      // Apple-compat profile and boots through the
      // emulated slot-6 controller.
      const hex = await sha256Hex(bytes.buffer);
      const ptr = ex.ultima_disk_stage_ptr(bytes.length);
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      if (ex.ultima_boot_real(target) !== 0) {
        setStatus('<span class="err">Real Disk II boot failed on machine <b>' + target + '</b>.</span>');
        return;
      }
      flashDrive(target, 'floppy');
      setFocus(target);
      setStatus('Booted machine <b>' + target + '</b> from a real Disk II image: <b>' + name + '</b> · ' +
        '143,360 bytes · sha256 <b>' + hex + '</b> · Apple-compat profile — sector 0 read through the emulated Disk II.');
      return;
    }
    if (bytes.length === 0 || bytes.length > 1228800) {
      setStatus('<span class="err">Disk import rejected: ' + name + ' is ' + bytes.length +
        ' bytes (the floppy container holds 1..1228800).</span>');
      return;
    }
    const hex = await sha256Hex(bytes.buffer);
    const ptr = ex.ultima_disk_stage_ptr(bytes.length);
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    if (ex.ultima_disk_commit(target) !== 0) {
      setStatus('<span class="err">Disk insert failed on machine <b>' + target + '</b>.</span>');
      return;
    }
    flashDrive(target, 'floppy');
    if (ex.ultima_boot_disk(target) !== 0) {
      setStatus('<span class="err">Machine <b>' + target + '</b>: <b>' + name +
        '</b> is inserted but blank — nothing to boot.</span>');
      return;
    }
    setFocus(target);
    setStatus('Booted machine <b>' + target + '</b> from disk: <b>' + name + '</b> · ' +
      bytes.length + ' bytes · sha256 <b>' + hex + '</b> · sector 0 running at $0800.');
  };
  document.getElementById('diskfile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    bootDiskBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  });
  fetchMedia = async (kind) => {
    const m = MEDIA[kind];
    const resp = await fetch(m.file);
    if (!resp.ok) throw new Error('fetch ' + m.file + ': HTTP ' + resp.status);
    return { bytes: new Uint8Array(await resp.arrayBuffer()), name: m.name, via: m.via };
  };
  // Library disks: click boots the focused machine;
  // drag carries the medium to any machine's drive.
  const wireDisk = (id, kind) => {
    const el = document.getElementById(id);
    el.addEventListener('click', async () => {
      try {
        const m = await fetchMedia(kind);
        bootDiskBytes(m.bytes, m.name, focus, m.via);
      } catch (err) {
        setStatus('<span class="err">Library disk failed: ' + err.message + '</span>');
      }
    });
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/ultima-media', kind);
      e.dataTransfer.effectAllowed = 'copy';
    });
  };
  wireDisk('demodisk', 'demo');
  wireDisk('testdsk', 'test');
  wireDisk('ssddemo', 'ssddemo');
  wirePaneDrops();
}

// Drive drop targets: a library medium boots through
// its own device path on the target machine; a file
// from the OS takes the path of the slot it lands on.
// Bound per pane build — a model switch rebuilds the
// panes, and the fresh drives need their own wiring.
function wirePaneDrops() {
  panes.forEach((p, idx) => {
    if (!p.slots) return;
    for (const slot of p.slots) {
      const via = slot.dataset.via;
      slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('dragover'); });
      slot.addEventListener('dragleave', () => slot.classList.remove('dragover'));
      slot.addEventListener('drop', async (e) => {
        e.preventDefault();
        slot.classList.remove('dragover');
        const kind = e.dataTransfer.getData('text/ultima-media');
        if (kind && MEDIA[kind]) {
          try {
            const m = await fetchMedia(kind);
            bootDiskBytes(m.bytes, m.name, idx, m.via);
          } catch (err) {
            setStatus('<span class="err">Library disk failed: ' + err.message + '</span>');
          }
          return;
        }
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
          const f = files[0];
          bootDiskBytes(new Uint8Array(await f.arrayBuffer()), f.name, idx, via);
        }
      });
    }
  });
}

async function startBox(wasmFile) {
  const resp = await fetch(wasmFile);
  if (!resp.ok) throw new Error('fetch ' + wasmFile + ': HTTP ' + resp.status);
  const buf = await resp.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(buf, {});
  ex = instance.exports;
  memory = ex.memory;
  ex.ultima_boot();
  ex.ultima_set_focus(0);
  startSim();
}

function buildMachineShelf() {
  const shelf = document.getElementById('machineshelf');
  for (const key of Object.keys(MODELS)) {
    const m = MODELS[key];
    const card = document.createElement('div');
    card.className = 'machine' + (key === currentModel ? ' active' : '');
    card.dataset.model = key;
    const scr = document.createElement('div');
    scr.className = 'mscreen';
    const nm = document.createElement('div');
    nm.className = 'mname';
    nm.textContent = m.name + ' \u00B7 ' + m.sub;
    const sp = document.createElement('div');
    sp.className = 'mspec';
    sp.textContent = m.spec;
    card.appendChild(scr); card.appendChild(nm); card.appendChild(sp);
    card.addEventListener('click', () => switchModel(key));
    shelf.appendChild(card);
  }
}

async function switchModel(key) {
  if (switching || key === currentModel || !ex) return;
  switching = true;
  const m = MODELS[key];
  try {
    setStatus('Switching the lab to the <b>' + m.name + '</b> &mdash; ' + m.sub.toLowerCase() + '&hellip;');
    buildPanes(m.machines);
    await startBox(m.wasm);
    currentModel = key;
    document.querySelectorAll('.machine').forEach(c =>
      c.classList.toggle('active', c.dataset.model === key));
    setFocus(0);
    wirePaneDrops();
    setStatus('The lab is now the <b>' + m.name + '</b> \u00B7 ' + m.sub + ' \u2014 ' + m.spec +
      '. Drag a disk from the library onto a drive, or click a pane and type \u2014 try <b>HELP</b>.');
  } catch (err) {
    setStatus('<span class="err">Model switch failed: ' + err.message + '</span>');
  }
  switching = false;
}

async function boot() {
  buildMachineShelf();
  buildPanes(MODELS.s1982.machines);
  try {
    await startBox(MODELS.s1982.wasm);
    buildKeyboard();
    installKeyboard();
    installControls();
    installDiskControls();
    setStatus('Booted: eight machines running the <b>Phext, Inc. ROM</b>. ' +
      'Pick a machine on the top shelf to swap the whole lab to another model year \u2014 ' +
      'or drag a disk from the library onto a drive and type <b>HELP</b>.');
    requestAnimationFrame(frame);
  } catch (err) {
    setStatus('<span class="err">Boot failed: ' + err.message + '</span>');
  }
}

boot();
