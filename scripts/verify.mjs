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
// The banner must state the model year (EE 2042): the
// S1982 landing never committed the rebuilt ROM asset,
// and the boxes booted an S1981 banner for a day before
// a browser check read the actual line.
if (!shadowText(0).includes('64K RAM - 1000000 HZ')) {
  console.error('FAIL: ROM banner does not state the S1982 spec');
  process.exit(1);
}
for (let i = 0; i < 8; i++) {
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
console.log('boot lines empty on all 8 machines (text shadow read)');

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

// Boot Disk path: stage the shipped demo disk into
// machine 3, boot it, and read the text shadow — sector
// 0's banner on row 0, and sector 1's line on row 1,
// which only arrives if the boot sector's read through
// the floppy registers ($DFE0-$DFE3, buffer $D900)
// really crossed.
const disk = readFileSync('dist/demo-disk.img');
const dsp = ex.ultima_disk_stage_ptr(disk.length);
new Uint8Array(mem.buffer, dsp, disk.length).set(disk);
if (ex.ultima_disk_commit(3) !== 0) {
  console.error('FAIL: demo disk rejected on insert');
  process.exit(1);
}
if (ex.ultima_boot_disk(3) !== 0) {
  console.error('FAIL: demo disk refused to boot');
  process.exit(1);
}
for (let f = 0; f < 120; f++) ex.ultima_run_frame();
const t3 = shadowText(3);
const row0 = t3.split('\n')[0].trimEnd();
const row1 = t3.split('\n')[1].trimEnd();
console.log('machine 3 shadow row 0:', JSON.stringify(row0));
console.log('machine 3 shadow row 1:', JSON.stringify(row1));
if (row0 !== 'BUX DISK BOOT - SECTOR 0 RUNNING') {
  console.error('FAIL: boot sector banner missing:\n' + t3);
  process.exit(1);
}
if (row1 !== 'SECTOR 1 READ VIA FLOPPY REGISTERS') {
  console.error('FAIL: sector 1 did not arrive via the floppy registers:\n' + t3);
  process.exit(1);
}
if (litPixels(3) < 1000) {
  console.error('FAIL: boot sector framebuffer block missing, lit =', litPixels(3));
  process.exit(1);
}
console.log('boot disk: sector 0 ran, sector 1 read via the floppy registers (text shadow read)');

// Real Disk II path: stage the synthetic-but-real-format
// test image into machine 4 and boot it through
// ultima_boot_real. The guest banners the Apple text page
// ($0400 in RAM, read via the shadow pointer arithmetic:
// shadow = RAM + $D400), then reads sector 1 through the
// card firmware's READSECT entry. The rendered frame must
// carry the text (the compat profile renders host-side).
const tdsk = readFileSync('dist/test-dos.dsk');
if (tdsk.length !== 143360) {
  console.error('FAIL: test-dos.dsk is ' + tdsk.length + ' bytes, not 143360');
  process.exit(1);
}
const tsp = ex.ultima_disk_stage_ptr(tdsk.length);
new Uint8Array(mem.buffer, tsp, tdsk.length).set(tdsk);
if (ex.ultima_boot_real(4) !== 0) {
  console.error('FAIL: real Disk II image refused on machine 4');
  process.exit(1);
}
for (let f = 0; f < 300; f++) ex.ultima_run_frame();
const ramBase = ex.ultima_shadow_ptr(4) - 0xD400;
const ram4 = new Uint8Array(mem.buffer, ramBase, 65536);
function appleRow(row) {
  const base = 0x0400 + (row & 7) * 128 + (row >> 3) * 40;
  let out = '';
  for (let i = 0; i < 40; i++) out += String.fromCharCode(ram4[base + i] & 0x7F);
  return out.trimEnd();
}
const arow0 = appleRow(0);
const arow2 = appleRow(2);
console.log('machine 4 text row 0:', JSON.stringify(arow0));
console.log('machine 4 text row 2:', JSON.stringify(arow2));
if (!arow0.startsWith('BUX DISK II BOOT OK')) {
  console.error('FAIL: Disk II boot banner missing on the text page');
  process.exit(1);
}
if (!arow2.startsWith('SECTOR ONE VIA RWTS!')) {
  console.error('FAIL: sector 1 did not arrive via READSECT');
  process.exit(1);
}
if (litPixels(4) < 500) {
  console.error('FAIL: compat text page not rendered, lit =', litPixels(4));
  process.exit(1);
}
console.log('real disk: 143,360-byte image booted through the Disk II path, sector 1 read via READSECT (text page read)');

// Hot-plug SSD path: stage the SSD demo image into
// machine 5, commit it to the drive, boot from it. The
// boot sector banners the shadow, then reads sector 1
// through the SSD registers.
const ssd = readFileSync('dist/demo-ssd.img');
const ssp = ex.ultima_disk_stage_ptr(ssd.length);
new Uint8Array(mem.buffer, ssp, ssd.length).set(ssd);
if (ex.ultima_ssd_commit(5) !== 0) {
  console.error('FAIL: SSD image refused on machine 5');
  process.exit(1);
}
if (ex.ultima_ssd_boot(5) !== 0) {
  console.error('FAIL: SSD boot refused on machine 5');
  process.exit(1);
}
for (let f = 0; f < 120; f++) ex.ultima_run_frame();
const srows = shadowText(5).split('\n');
console.log('machine 5 shadow row 0:', JSON.stringify(srows[0].trimEnd()));
console.log('machine 5 shadow row 1:', JSON.stringify(srows[1].trimEnd()));
if (!srows[0].startsWith('BUX SSD BOOT - SECTOR 0 RUNNING')) {
  console.error('FAIL: SSD boot banner missing');
  process.exit(1);
}
if (!srows[1].startsWith('SECTOR 1 READ VIA SSD REGISTERS')) {
  console.error('FAIL: sector 1 did not arrive via the SSD registers');
  process.exit(1);
}
if (litPixels(5) < 1000) {
  console.error('FAIL: SSD boot frame not painted, lit =', litPixels(5));
  process.exit(1);
}
console.log('ssd: demo image hot-plugged and booted on machine 5, sector 1 read via the SSD registers (text shadow read)');

console.log('PASS: boot banner on 8 machines, HELP answered, ROM import ran on machine 1 only, boot disk ran on machine 3, real .dsk booted on machine 4, SSD booted on machine 5');
