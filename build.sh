#!/bin/bash
# Build the Ultima workstation site into dist/.
#
# Clones wbic16/bux at the pinned revision, builds the Bux
# library for wasm32-unknown-unknown (the Phext, Inc. ROM
# image is committed in bux at assets/monitor.bin and is
# embedded in the library), and assembles the static site:
# web/front.html (the door) + web/index.html (the lab,
# at lab.html) + web/ultima.js + web/front.js + bux.wasm
# + web/room.html + web/room.js (the spatial lab, a
# window onto the node-resident boxes) with its roster
# and hosting tables.
#
# Copyright (c) 2026 Phext, Inc. MIT license.
set -euo pipefail
cd "$(dirname "$0")"

BUX_REV="5dafb3c3363271c62559f369c81880fcfee00038"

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
cp web/front.html dist/index.html
cp web/index.html dist/lab.html
cp web/ultima.js web/front.js dist/
cp web/room.html web/room.js dist/
cp web/lab-roster.json web/lab-hosting.json dist/
cp web/books.json web/unlocks.json dist/
cp build/bux/target/wasm32-unknown-unknown/release/bux.wasm dist/
cp build/bux/assets/demo-disk.img dist/
cp build/bux/tools/test-dsk/test-dos.dsk dist/
cp build/bux/assets/demo-ssd.img dist/
cp build/bux/assets/launch-disk.img dist/
echo "built dist/ (bux @ $BUX_REV)"
python3 tools/build_models.py
