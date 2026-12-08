#!/usr/bin/env bash
# Build the reboot.phext.io publish tree: the Ultima computer
# lab, built by this repo's own build.sh at the current HEAD.
# Run from the hub clone of wbic16/time-computer.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "${HERE}/../.." && pwd)"

( cd "${REPO}" && bash build.sh )

mkdir -p "${HERE}/publish"
cp "${REPO}/dist/index.html" "${HERE}/publish/index.html"
cp "${REPO}/dist/lab.html" "${HERE}/publish/lab.html"
cp "${REPO}/dist/ultima.js" "${HERE}/publish/ultima.js"
cp "${REPO}/dist/front.js" "${HERE}/publish/front.js"
cp "${REPO}/dist/room.html" "${HERE}/publish/room.html"
cp "${REPO}/dist/room.js" "${HERE}/publish/room.js"
cp "${REPO}/dist/lab-roster.json" "${HERE}/publish/lab-roster.json"
cp "${REPO}/dist/lab-hosting.json" "${HERE}/publish/lab-hosting.json"
cp "${REPO}/dist/books.json" "${HERE}/publish/books.json"
cp "${REPO}/dist/unlocks.json" "${HERE}/publish/unlocks.json"
cp "${REPO}/dist/launch-disk.img" "${HERE}/publish/launch-disk.img"
cp "${REPO}/dist/bux.wasm" "${HERE}/publish/bux.wasm"
cp "${REPO}/dist/demo-disk.img" "${HERE}/publish/demo-disk.img"
cp "${REPO}/dist/test-dos.dsk" "${HERE}/publish/test-dos.dsk"
cp "${REPO}/dist/demo-ssd.img" "${HERE}/publish/demo-ssd.img"
cp "${REPO}/dist/bux-s1977.wasm" "${HERE}/publish/bux-s1977.wasm"
cp "${REPO}/dist/bux-s1979.wasm" "${HERE}/publish/bux-s1979.wasm"
cp "${REPO}/dist/bux-s1981.wasm" "${HERE}/publish/bux-s1981.wasm"
cp "${HERE}/static/404.html" "${HERE}/publish/404.html"

TC_REV="$(cd "${REPO}" && git rev-parse --short HEAD)"
EE=$(( ( $(date +%s) - 1795327200 ) / 420 + 1 ))
printf '{\n  "site": "reboot.phext.io",\n  "lab": "ultima-1.0",\n  "time_computer_rev": "%s",\n  "built_ee": %s\n}\n' \
  "${TC_REV}" "${EE}" > "${HERE}/publish/version.json"
echo "publish tree built at EE ${EE} from time-computer ${TC_REV}"
