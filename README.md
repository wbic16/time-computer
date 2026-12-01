# Ultima — the Time Computer

Ultima is the environment that hosts emulators and keeps the
whole alternate computing history in one place. **Bux** is its
first emulator: a quad-box of four Apple II-class machines
(6502, 64K each, 280x192 framebuffers, cascading 262,144 Hz
clocks) in one box.

This repo holds the **web workstation**: the first feedback
surface for Ultima. Four machine screens on one panel, in the
browser, running Bux compiled to WebAssembly.

## The Phext, Inc. ROM

Every machine boots the **Phext, Inc. ROM** by default — our
clean-room monitor, built from scratch (6502 assembly source
and its assembler live in the bux repo: `monitor/monitor.asm`,
`tools/build_monitor.py`). It draws its own text into the
framebuffer with its own font and offers:

| Input            | Meaning                                   |
|------------------|-------------------------------------------|
| `HELP`           | list commands                             |
| `CLS`            | clear the screen                          |
| `XXXX`           | examine 16 bytes at hex address `XXXX`    |
| `XXXX: BB BB …`  | deposit hex bytes starting at `XXXX`      |
| `RUN XXXX`       | jump to address `XXXX`                    |

Banner on boot: `PHEXT, INC. ROM` / `ULTIMA BUX MONITOR`.
Input is case-insensitive; backspace edits the line.

## Your own ROMs

Era 1's Ultima lets users supply their own ROMs. **Import
ROM** loads a file you pick from your own disk as the focused
machine's boot image: the machine cold-reboots into it, and
the page displays the file's SHA-256. Images are
**top-aligned** — the last byte lands at `$FFFF`, so the
reset vector is read from the image's own top, as with any
ROM dump — and may be at most 64 KB. **Restore Phext, Inc.
ROM** returns the machine to the shipped firmware. Nothing
is uploaded anywhere; the bytes never leave your browser.

## Layout

- `web/` — the workstation page (`index.html` + `ultima.js`, no frameworks)
- `build.sh` — pins wbic16/bux, builds it for `wasm32-unknown-unknown`, assembles `dist/`
- `serve.sh` — serves `dist/` over HTTP (v0: `python3 -m http.server`, port 8934)
- `scripts/verify.mjs` — headless node verification of the WASM build (boot banner, HELP, ROM import)

## Build & run

```sh
./build.sh
node scripts/verify.mjs dist/bux.wasm
./serve.sh        # http://100.88.154.1:8934/
```

## Copyright

Copyright (c) 2026 Phext, Inc. MIT license (see `LICENSE`).
