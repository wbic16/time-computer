#!/bin/bash
# Build the Ultima workstation site into dist/.
#
# Clones wbic16/bux at the pinned revision, builds the Bux
# library for wasm32-unknown-unknown (the Phext, Inc. ROM
# image is committed in bux at assets/monitor.bin and is
# embedded in the library), and assembles the static site:
# web/index.html + web/ultima.js + bux.wasm.
#
# Copyright (c) 2026 Phext, Inc. MIT license.
set -euo pipefail
cd "$(dirname "$0")"

BUX_REV="36ad19b23efbed57c3a2826f24c71a0d1f8d1792"

if [ ! -d build/bux/.git ]; then
  mkdir -p build
  git clone git@github.com:wbic16/bux.git build/bux
fi
cd build/bux
git fetch origin
git checkout --detach "$BUX_REV"
cd ../..

cargo build --release --target wasm32-unknown-unknown --lib \
  --manifest-path build/bux/Cargo.toml

rm -rf dist
mkdir -p dist
cp web/index.html web/ultima.js dist/
cp build/bux/target/wasm32-unknown-unknown/release/bux.wasm dist/
cp build/bux/assets/demo-disk.img dist/
cp build/bux/tools/test-dsk/test-dos.dsk dist/
cp build/bux/assets/demo-ssd.img dist/
echo "built dist/ (bux @ $BUX_REV)"
