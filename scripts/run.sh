#!/usr/bin/env bash
# WSL wrapper for the batch runner (fresh browser context per run).
#
#   ./scripts/run.sh --ws ws://[::1]:PORT/TOKEN --url https://site.tld/ \
#       --runs 10 --log runs.jsonl --shots runs/
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_WIN="${NODE_WIN:-/mnt/c/nvm4w/nodejs/node.exe}"
PW_WIN="${PW_WIN:-D:/YandexDisk/Coding/Arbitrazh/YellowFox/.tmp/meta-token-hunt/node_modules/playwright-core}"
WIN_USER="${WIN_USER:-allsp}"
STAGE_DIR="${STAGE_DIR:-/mnt/c/Users/$WIN_USER/AppData/Local/Temp}"

mkdir -p "$STAGE_DIR/hc_stage"
cp "$HERE"/*.js "$STAGE_DIR/hc_stage/"

exec env WSLENV=GEMINI_API_KEY "$NODE_WIN" "C:/Users/$WIN_USER/AppData/Local/Temp/hc_stage/run.js" \
  --playwright "$PW_WIN" "$@"
