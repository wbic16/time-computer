#!/usr/bin/env python3
"""Machine shelf builds: per-model WASM variants of the
pinned bux, each configured to its model year's spec
(MODELS.md). The 6502 core is byte-identical across
models — as it was in the shipped products — the model
year lives in the consts around it: machine count,
clock, aux store, SSD size/rate, net rate, and the ROM
banner line.

S1982 is the tree's own configuration and ships as
dist/bux.wasm from the main build; this script adds
dist/bux-s1977.wasm, dist/bux-s1979.wasm and
dist/bux-s1981.wasm.

Run from the time-computer repo root after build.sh's
main build (needs build/bux checked out at BUX_REV).

Copyright (c) 2026 Phext, Inc. MIT license.
"""
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "build" / "bux"
WORK = ROOT / "build" / "models"
DIST = ROOT / "dist"

MODELS = {
    "s1977": dict(machines=4, cpu=262_144, aux=0,
                  ssd_bytes=8_388_608, ssd_bps=262_144, net=128,
                  banner="64K RAM - 262144 HZ"),
    "s1979": dict(machines=4, cpu=500_000, aux=0,
                  ssd_bytes=8_388_608, ssd_bps=262_144, net=128,
                  banner="64K RAM - 500000 HZ"),
    "s1981": dict(machines=4, cpu=500_000, aux=65_536,
                  ssd_bytes=8_388_608, ssd_bps=262_144, net=128,
                  banner="128K RAM - 500000 HZ"),
}


def patch(path, pairs):
    s = path.read_text()
    for old, new in pairs:
        if old == new:
            continue
        if s.count(old) != 1:
            print(f"FAIL: anchor {old[:60]!r} found {s.count(old)}x in {path}")
            sys.exit(1)
        s = s.replace(old, new)
    path.write_text(s)


def build(model, cfg):
    dst = WORK / model
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(SRC, dst, ignore=shutil.ignore_patterns(
        ".git", "target"))
    patch(dst / "src/lib.rs", [
        ("pub const MACHINES: usize = 8;",
         f"pub const MACHINES: usize = {cfg['machines']};"),
        ("pub const CPU_HZ: u64 = 1_000_000;",
         f"pub const CPU_HZ: u64 = {cfg['cpu']};"),
        ("pub const AUX_PER_MACHINE: usize = 0;",
         f"pub const AUX_PER_MACHINE: usize = {cfg['aux']};"),
    ])
    patch(dst / "src/ssd.rs", [
        ("pub const SSD_BYTES: usize = 10_485_760;",
         f"pub const SSD_BYTES: usize = {cfg['ssd_bytes']};"),
        ("pub const SSD_BYTES_PER_SEC: u64 = 614_400;",
         f"pub const SSD_BYTES_PER_SEC: u64 = {cfg['ssd_bps']};"),
    ])
    patch(dst / "src/net.rs", [
        ("pub const NET_BYTES_PER_SEC: u64 = 150;",
         f"pub const NET_BYTES_PER_SEC: u64 = {cfg['net']};"),
    ])
    patch(dst / "monitor/monitor.asm", [
        ('.text "64K RAM - 1000000 HZ\\r"',
         f'.text "{cfg["banner"]}\\r"'),
    ])
    subprocess.run(
        [sys.executable, "tools/build_monitor.py",
         "monitor/monitor.asm", "assets/monitor.bin"],
        cwd=dst, check=True, capture_output=True, text=True)
    subprocess.run(
        ["cargo", "build", "--release", "--target",
         "wasm32-unknown-unknown", "--lib",
         "--manifest-path", str(dst / "Cargo.toml")],
        check=True, capture_output=True, text=True)
    out = dst / "target/wasm32-unknown-unknown/release/bux.wasm"
    shutil.copy(out, DIST / f"bux-{model}.wasm")
    print(f"built dist/bux-{model}.wasm "
          f"({cfg['machines']} machines, {cfg['cpu']} Hz, "
          f"banner '{cfg['banner']}')")


def main():
    if not (SRC / "Cargo.toml").exists():
        print("FAIL: build/bux missing — run build.sh first")
        sys.exit(1)
    DIST.mkdir(exist_ok=True)
    for model, cfg in MODELS.items():
        build(model, cfg)


if __name__ == "__main__":
    main()
