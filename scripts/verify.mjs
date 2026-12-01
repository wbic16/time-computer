// Headless verification of the Ultima workstation WASM build.
// Boots the box in node, confirms the Phext, Inc. ROM drew its
// banner into every machine's framebuffer, types HELP into
// machine 0 and confirms the screen answers, then imports a
// tiny hand-made ROM onto machine 1 and confirms it runs
// (and that machine 0 is untouched). Exits nonzero on failure.
//
// Usage: node scripts/verify.mjs [path-to-bux.wasm]
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync } from 'node:fs';

const path = process.argv[2] || 'dist/bux.wasm';
const buf = readFileSync(path);
const { instance } = await WebAssembly.instantiate(buf, {});
const ex = instance.exports;
const mem = ex.memory;
if (!mem) { console.error('FAIL: wasm exports no memory'); process.exit(1); }

ex.ultima_boot();
const FB = ex.ultima_fb_len();

function litPixels(i) {
  const ptr = ex.ultima_fb_ptr(i);
  const fb = new Uint8Array(mem.buffer, ptr, FB);
  let n = 0;
  for (const b of fb) if (b > 0) n++;
  return n;
}

// 5 machine-seconds: boot clears the framebuffer (~0.6M
// cycles) and draws the banner well inside this.
for (let f = 0; f < 900; f++) ex.ultima_run_frame();
const counts = [0, 1, 2, 3].map(litPixels);
console.log('lit pixels per machine after boot:', counts.join(', '));
if (counts.some(c => c < 400)) {
  console.error('FAIL: banner not drawn on every machine');
  process.exit(1);
}
if (counts.some(c => c > 10000)) {
  console.error('FAIL: screen not cleared — too many lit pixels (clear broken?)');
  process.exit(1);
}

// Text-level boot check (EE 1868): pixel counts cannot read.
// The boot prompt line must be exactly empty — the phantom
// 'J' (0xEA sled fill at the keyboard register) sat there
// undetected by the pixel band.
function shadowText(i) {
  const ptr = ex.ultima_shadow_ptr(i);
  const bytes = new Uint8Array(mem.buffer, ptr, ex.ultima_shadow_len());
  let out = '';
  for (let r = 0; r < 24; r++) {
    out += String.fromCharCode(...bytes.slice(r * 40, r * 40 + 40)).replace(/\0/g, ' ') + '\n';
  }
  return out;
}
for (let i = 0; i < 4; i++) {
  const t = shadowText(i);
  if (!t.includes('READY.')) {
    console.error('FAIL: machine ' + i + ' never reached READY');
    process.exit(1);
  }
  if (t.split('\n')[6].trimEnd() !== '>') {
    console.error('FAIL: machine ' + i + ' boot line is not empty: ' + JSON.stringify(t.split('\n')[6]));
    process.exit(1);
  }
}
console.log('boot lines empty on all 4 machines (text shadow read)');

// Type HELP<CR> into machine 0; the help text must redraw it.
ex.ultima_set_focus(0);
for (const ch of 'HELP\r') {
  ex.ultima_key(ch.charCodeAt(0));
  for (let f = 0; f < 4; f++) ex.ultima_run_frame();
}
for (let f = 0; f < 120; f++) ex.ultima_run_frame();
const after = litPixels(0);
console.log('lit pixels on machine 0 after HELP:', after, '(was', counts[0] + ')');
if (after <= counts[0]) {
  console.error('FAIL: HELP did not change machine 0\'s screen');
  process.exit(1);
}

// HELP must have run as HELP (EE 1868: it used to run as
// "JHELP" and answer "?", which the pixel delta passed).
const t0 = shadowText(0);
if (!t0.includes('HELP - THIS TEXT')) {
  console.error('FAIL: HELP did not answer with its text:\n' + t0);
  process.exit(1);
}
if (t0.includes('JHELP')) {
  console.error('FAIL: command line still polluted (JHELP)');
  process.exit(1);
}
if (shadowText(1).split('\n')[6].trimEnd() !== '>') {
  console.error('FAIL: machine 1 line moved while machine 0 typed');
  process.exit(1);
}
console.log('HELP answered as HELP (text shadow read); machine 1 untouched');

// Import path: a 256-byte hand-made ROM. Top-aligned it loads
// at $FF00; it lights the first two framebuffer pixels and
// spins. Vectors: NMI/IRQ -> an RTI at $FF0B, RESET -> $FF00.
const rom = new Uint8Array(256);
rom.set([0xA9, 0xFF, 0x8D, 0x00, 0x02, 0x8D, 0x01, 0x02, 0x4C, 0x00, 0xFF, 0x40], 0);
rom[250] = 0x0B; rom[251] = 0xFF;
rom[252] = 0x00; rom[253] = 0xFF;
rom[254] = 0x0B; rom[255] = 0xFF;
const sp = ex.ultima_rom_stage_ptr(rom.length);
new Uint8Array(mem.buffer, sp, rom.length).set(rom);
ex.ultima_rom_commit(1);
for (let f = 0; f < 60; f++) ex.ultima_run_frame();
const fb1 = new Uint8Array(mem.buffer, ex.ultima_fb_ptr(1), FB);
console.log('machine 1 fb[0], fb[1] after ROM import:', fb1[0], fb1[1]);
if (fb1[0] !== 255 || fb1[1] !== 255) {
  console.error('FAIL: imported ROM did not run on machine 1');
  process.exit(1);
}
if (litPixels(0) < 400) {
  console.error('FAIL: machine 0 lost its screen during machine 1 import');
  process.exit(1);
}

console.log('PASS: boot banner on 4 machines, HELP answered, ROM import ran on machine 1 only');
