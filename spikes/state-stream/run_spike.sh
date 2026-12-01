#!/bin/bash
# State-stream replay spike -- end-to-end reproduction.
#
# Copyright (c) 2026 Phext, Inc. MIT.
#
# Stages:
#   1. build + run the Bux recorder (needs a wbic16/bux clone with
#      the recorder example installed; see recorder/README note in
#      ../README.md -- BUX_DIR, default ~/spike-stream-bux)
#   2. generate replay.zed from the recorder output
#   3. zedc check
#   4. zedc run --replay-record   (SLOW at this fork point: ~27 min
#      on aletheia-core; see README "Costs")
#   5. verify byte-exactness (verify.py)
#   6. zedc replay against the recorded ZEDRLOG1 log + verify
#
# Env: BUX_DIR, ZEDC (path to zedc), CYCLES (default 1000000)
set -e
cd "$(dirname "$0")"
BUX_DIR=${BUX_DIR:-$HOME/spike-stream-bux}
ZEDC=${ZEDC:-$HOME/spike-stream-zed/build/cargo/debug/zedc}
CYCLES=${CYCLES:-1000000}
mkdir -p work
echo "== 1. record"
(cd "$BUX_DIR" && cargo build --release --example record_stream 2>/dev/null)
"$BUX_DIR/target/release/examples/record_stream" "$CYCLES" work | tee work/record.txt
echo "== 2. generate"
python3 gen_replay.py work replay.zed
echo "== 3. zedc check"
time "$ZEDC" check replay.zed
echo "== 4. zedc run (recorded)"
time "$ZEDC" run replay.zed --stack-limit 100000 --replay-record work/replay.zedrlog > work/zed_final.txt
echo "== 5. verify run"
python3 verify.py work/zed_final.txt work
echo "== 6. zedc replay"
time "$ZEDC" replay replay.zed work/replay.zedrlog > work/replay_out.txt
python3 verify.py work/replay_out.txt work
echo "SPIKE OK"
