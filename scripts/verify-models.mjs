// Per-model verification for the machine shelf: every
// model year's WASM build boots, states its own banner,
// answers HELP, and boots both demo media (floppy + SSD)
// plus the real Disk II fixture. Exits nonzero on any
// failure.
// Usage: node scripts/verify-models.mjs
// Copyright (c) 2026 Phext, Inc. MIT license.
import { readFileSync } from 'node:fs';

const MODELS = [
  { key: 's1977', wasm: 'dist/bux-s1977.wasm', machines: 4, banner: '64K RAM - 262144 HZ' },
  { key: 's1979', wasm: 'dist/bux-s1979.wasm', machines: 4, banner: '64K RAM - 500000 HZ' },
  { key: 's1981', wasm: 'dist/bux-s1981.wasm', machines: 4, banner: '128K RAM - 500000 HZ' },
  { key: 's1982', wasm: 'dist/bux.wasm', machines: 8, banner: '64K RAM - 1000000 HZ' },
];

let failures = 0;
const fail = (model, msg) => { failures++; console.error(`FAIL [${model}] ${msg}`); };

for (const m of MODELS) {
  const buf = readFileSync(m.wasm);
  const { instance } = await WebAssembly.instantiate(buf, {});
  const ex = instance.exports;
  const mem = ex.memory;
  ex.ultima_boot();

  const shadowText = (i) => {
    const ptr = ex.ultima_shadow_ptr(i);
    const bytes = new Uint8Array(mem.buffer, ptr, ex.ultima_shadow_len());
    let out = '';
    for (let r = 0; r < 24; r++) {
      out += String.fromCharCode(...bytes.slice(r * 40, r * 40 + 40)).replace(/\0/g, ' ') + '\n';
    }
    return out;
  };
  const run = (frames) => { for (let f = 0; f < frames; f++) ex.ultima_run_frame(); };
  const stage = (bytes) => {
    const ptr = ex.ultima_disk_stage_ptr(bytes.length);
    new Uint8Array(mem.buffer, ptr, bytes.length).set(bytes);
  };

  run(900);
  // Machine count: the last machine has a framebuffer,
  // one past it does not.
  if (!ex.ultima_fb_ptr(m.machines - 1)) fail(m.key, `machine ${m.machines - 1} has no framebuffer`);
  if (ex.ultima_fb_ptr(m.machines)) fail(m.key, `machine ${m.machines} should not exist on a ${m.machines}-machine box`);
  // The banner states the model year.
  if (!shadowText(0).includes(m.banner)) fail(m.key, `banner missing '${m.banner}'`);
  // HELP answers on machine 0.
  for (const ch of 'HELP\r') ex.ultima_key(ch.charCodeAt(0));
  run(300);
  if (!shadowText(0).includes('RUN XXXX')) fail(m.key, 'HELP not answered');

  // The demo floppy boots.
  stage(readFileSync('dist/demo-disk.img'));
  if (ex.ultima_disk_commit(0) !== 0) fail(m.key, 'demo disk insert rejected');
  else if (ex.ultima_boot_disk(0) !== 0) fail(m.key, 'demo disk boot refused');
  else {
    run(300);
    if (!shadowText(0).includes('BUX DISK BOOT')) fail(m.key, 'demo disk did not run');
  }

  // The demo SSD boots.
  stage(readFileSync('dist/demo-ssd.img'));
  if (ex.ultima_ssd_commit(0) !== 0) fail(m.key, 'demo ssd insert rejected');
  else if (ex.ultima_ssd_boot(0) !== 0) fail(m.key, 'demo ssd boot refused');
  else {
    run(300);
    if (!shadowText(0).includes('BUX SSD BOOT')) fail(m.key, 'demo ssd did not run');
  }

  // The real Disk II fixture boots through slot 6.
  stage(readFileSync('dist/test-dos.dsk'));
  if (ex.ultima_boot_real(0) !== 0) fail(m.key, 'real image rejected');
  else {
    run(600);
    const ramBase = ex.ultima_shadow_ptr(0) - 0xD400;
    const row = (r) => {
      const addr = 0x400 + (r & 7) * 128 + (r >> 3) * 40;
      let s = '';
      for (let c = 0; c < 20; c++) s += String.fromCharCode(mem.buffer ? new Uint8Array(mem.buffer, ramBase + addr + c, 1)[0] & 0x7F : 0);
      return s;
    };
    if (!row(0).startsWith('BUX DISK II BOOT OK')) fail(m.key, `real image row 0: '${row(0)}'`);
    if (!row(2).startsWith('SECTOR ONE VIA RWTS!')) fail(m.key, `real image row 2: '${row(2)}'`);
  }

  console.log(`checked ${m.key}: ${m.machines} machines, banner '${m.banner}'`);
}

if (failures) { console.error(`${failures} model check(s) failed`); process.exit(1); }
console.log('PASS: all four model years boot, banner, answer HELP, and boot floppy + SSD + real Disk II media');
