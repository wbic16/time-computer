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

function buildPanes() {
  const grid = document.getElementById('grid');
  for (let i = 0; i < 8; i++) {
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

let cycleTimer = 0;
function frame(ts) {
  ex.ultima_run_frame();
  for (let i = 0; i < 4; i++) renderPane(i);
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
  const bootDiskBytes = async (bytes, name) => {
    if (bytes.length === 143360) {
      // A real Disk II image: the machine enters the
      // Apple-compat profile and boots through the
      // emulated slot-6 controller.
      const hex = await sha256Hex(bytes.buffer);
      const ptr = ex.ultima_disk_stage_ptr(bytes.length);
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      if (ex.ultima_boot_real(focus) !== 0) {
        setStatus('<span class="err">Real Disk II boot failed on machine <b>' + focus + '</b>.</span>');
        return;
      }
      setStatus('Booted machine <b>' + focus + '</b> from a real Disk II image: <b>' + name + '</b> \u00B7 ' +
        '143,360 bytes \u00B7 sha256 <b>' + hex + '</b> \u00B7 Apple-compat profile \u2014 sector 0 read through the emulated Disk II.');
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
    if (ex.ultima_disk_commit(focus) !== 0) {
      setStatus('<span class="err">Disk insert failed on machine <b>' + focus + '</b>.</span>');
      return;
    }
    if (ex.ultima_boot_disk(focus) !== 0) {
      setStatus('<span class="err">Machine <b>' + focus + '</b>: <b>' + name +
        '</b> is inserted but blank — nothing to boot.</span>');
      return;
    }
    setStatus('Booted machine <b>' + focus + '</b> from disk: <b>' + name + '</b> · ' +
      bytes.length + ' bytes · sha256 <b>' + hex + '</b> · sector 0 running at $0800.');
  };
  document.getElementById('diskfile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    bootDiskBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  });
  document.getElementById('testdsk').addEventListener('click', async () => {
    try {
      const resp = await fetch('test-dos.dsk');
      if (!resp.ok) throw new Error('fetch test-dos.dsk: HTTP ' + resp.status);
      bootDiskBytes(new Uint8Array(await resp.arrayBuffer()), 'test-dos.dsk (Phext, Inc. test image, real format)');
    } catch (err) {
      setStatus('<span class="err">Test .dsk failed: ' + err.message + '</span>');
    }
  });
  document.getElementById('demodisk').addEventListener('click', async () => {
    try {
      const resp = await fetch('demo-disk.img');
      if (!resp.ok) throw new Error('fetch demo-disk.img: HTTP ' + resp.status);
      bootDiskBytes(new Uint8Array(await resp.arrayBuffer()), 'demo-disk.img (Phext, Inc.)');
    } catch (err) {
      setStatus('<span class="err">Demo disk failed: ' + err.message + '</span>');
    }
  });
}

async function boot() {
  buildPanes();
  try {
    const resp = await fetch('bux.wasm');
    if (!resp.ok) throw new Error('fetch bux.wasm: HTTP ' + resp.status);
    const buf = await resp.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(buf, {});
    ex = instance.exports;
    memory = ex.memory;
    ex.ultima_boot();
    ex.ultima_set_focus(0);
    buildKeyboard();
    installKeyboard();
    installControls();
    installDiskControls();
    setStatus('Booted: eight machines running the <b>Phext, Inc. ROM</b>. ' +
      'Click a pane and type &mdash; try <b>HELP</b>.');
    requestAnimationFrame(frame);
  } catch (err) {
    setStatus('<span class="err">Boot failed: ' + err.message + '</span>');
  }
}

boot();
