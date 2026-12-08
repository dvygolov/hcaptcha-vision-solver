# Running a Windows browser and Windows node from WSL

The solver is plain node + `playwright-core` and works on any platform, but the
YellowFox/Camoufox browser on this host runs on the Windows side, which adds
three gotchas worth knowing before the first run.

## 1. Environment variables are not forwarded

A Windows `.exe` started from WSL sees only the variables listed in `WSLENV`:

```bash
WSLENV=GEMINI_API_KEY /mnt/c/nvm4w/nodejs/node.exe scripts/solve.js …
```

Without it the solver exits with `GEMINI_API_KEY is not set` while the same
variable is visible in the Linux shell.

## 2. Windows node cannot read scripts from the WSL filesystem

`node.exe` invoked on `/mnt/c/...` works, but on a WSL path it fails with

```
Error: Cannot read package config \\?\UNC\wsl.localhost\package.json
```

Copy the script to a Windows-local path first (`cp scripts/solve.js /mnt/c/…/hv_solve.js`)
and run it from there. `scripts/solve.sh` does the copy, the `WSLENV` forwarding
and the module path in one step.

## 3. playwright-core is resolved from a Windows path

The Windows node process resolves `require('playwright-core')` against its own
`node_modules`. Pass it explicitly:

```bash
--playwright "D:/YandexDisk/Coding/Arbitrazh/YellowFox/.tmp/meta-token-hunt/node_modules/playwright-core"
```

Version matters: v1.60 connects fine, v1.59 fails with HTTP 428.

## Attaching to YellowFox

YellowFox exposes a CDP WebSocket per launched profile; the value is shown by the
CLI and changes per launch:

```bash
node scripts/solve.js --ws "ws://[::1]:59683/<token>"
```

`chromium.connect(ws)` is the supported mode. `connectOverCDP` against the same
endpoint is broken in this build.

The solver picks the first tab by default and switches to `--url` when given.
Keep automation in tabs of one window: separate windows make the desktop
unreadable and lose the session context.

## Sanity check before a real run

```bash
curl -s "http://127.0.0.1:<broker-port>/…"   # broker alive
node -e "console.log(process.env.GEMINI_API_KEY ? 'env ok' : 'env missing')"
node scripts/solve.js --image data/examples/sports-item-racket.png \
  --instruction "Select the item related to sports and games"
```

If the offline plan returns the racket, the model and key are fine and any later
failure belongs to the browser layer.
