#!/usr/bin/env bash
# WSL wrapper: runs the solver through the Windows node.exe that owns the
# YellowFox browser. Copies the script to a Windows-local path (node.exe cannot
# read from /mnt), forwards the API key with WSLENV and passes playwright-core.
#
#   ./scripts/solve.sh --ws ws://[::1]:PORT/TOKEN --url https://site.tld/ \
#       --attempts 5 --rounds 4 --log attempts.jsonl --shots shots/
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_WIN="${NODE_WIN:-/mnt/c/nvm4w/nodejs/node.exe}"
PW_WIN="${PW_WIN:-D:/YandexDisk/Coding/Arbitrazh/YellowFox/.tmp/meta-token-hunt/node_modules/playwright-core}"
WIN_USER="${WIN_USER:-allsp}"
STAGE_DIR="${STAGE_DIR:-/mnt/c/Users/$WIN_USER/AppData/Local/Temp}"

if [ ! -x "$NODE_WIN" ]; then
  echo "Windows node not found at $NODE_WIN (set NODE_WIN)" >&2
  exit 2
fi

for f in solve.js run.js lib.js; do cp "$HERE/$f" "$STAGE_DIR/hc_$f"; done
exec env WSLENV=GEMINI_API_KEY "$NODE_WIN" "C:/Users/$WIN_USER/AppData/Local/Temp/hc_solve.js" \
  --playwright "$PW_WIN" "$@"
