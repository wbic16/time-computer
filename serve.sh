#!/bin/bash
# Serve the built Ultima workstation (dist/) over HTTP.
# v0 hosting: python3 http.server under nohup on the hub.
# Usage: ./serve.sh [port]   (default 8934)
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8934}"
nohup python3 -m http.server "$PORT" --directory dist \
  > "serve-$PORT.log" 2>&1 &
echo "serving dist/ at http://100.88.154.1:$PORT/ (pid $!, log serve-$PORT.log)"
