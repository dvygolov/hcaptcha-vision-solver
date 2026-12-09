```
                      hcaptcha-vision-solver
    _            __     __  _ _             __          __  _
   | |           \ \   / / | | |            \ \        / / | |
   | |__  _   _   \ \_/ /__| | | _____      _\ \  /\  / /__| |__
   | '_ \| | | |   \   / _ \ | |/ _ \ \ /\ / /\ \/  \/ / _ \ '_ \
   | |_) | |_| |    | |  __/ | | (_) \ V  V /  \  /\  /  __/ |_) |
   |_.__/ \__, |    |_|\___|_|_|\___/ \_/\_/    \/  \/ \___|_.__/
           __/ |
          |___/             https://yellowweb.top

If you like this script, PLEASE DONATE!
```

[Support this project](https://yellowweb.top/donate)

# hCaptcha Vision Solver

Solves the hCaptcha challenges that token services (AZcaptcha, 2captcha, Anti-Captcha) cannot: **point selection**, **counting** and **drag**. A vision model reads the instruction, looks at the picture, and the solver clicks in your own browser.

```
Click the animals in the quantities shown in the checklist   ✓
Drag the pipe into place to complete the rabbit's path       ✓
Click on the instruments you hit with hands or sticks        ✓
Select the item related to sports and games                  ✓
Click on all cells where two lines overlap                   ✓
```

Any language the widget serves (EN, RU, ES tested). 71 live runs, raw logs in [`data/runs/`](data/runs/).

## How it works

1. Attaches to your browser over CDP / Playwright.
2. Clicks the hCaptcha checkbox and waits for the challenge.
3. Screenshots the challenge frame and sends it with the instruction text to a vision model (Gemini).
4. Clicks, drags or skips as the model decides, then submits.
5. Repeats page by page until the page holds a token in `h-captcha-response`. Every attempt goes to a JSONL log.

The token is issued to the browser that will submit the form, so the fingerprint matches.

## Install

Requirements: Node 18+, `playwright-core`, `GEMINI_API_KEY`, and a browser with an open CDP endpoint.

```bash
git clone https://github.com/dvygolov/hcaptcha-vision-solver
cd hcaptcha-vision-solver
export GEMINI_API_KEY=...
```

As an agent skill (anything that reads `SKILL.md`: Claude Code, Codex, Pi/BB):

```bash
git clone https://github.com/dvygolov/hcaptcha-vision-solver ~/.claude/skills/hcaptcha-vision-solver
```

## Use

Start a browser with CDP and take its `webSocketDebuggerUrl`:

```bash
chrome --remote-debugging-port=9222
curl -s http://127.0.0.1:9222/json/version
```

Solve the widget on a page (exit code `0` = token issued):

```bash
node scripts/solve.js --ws ws://127.0.0.1:9222/devtools/browser/<id> \
  --url https://site.tld/login --log runs.jsonl
```

Batch of N runs, each in a fresh context, then a summary:

```bash
node scripts/run.js --ws ... --url https://site.tld/ --runs 10 --log runs.jsonl
node scripts/report.js runs.jsonl
```

Plan only, from a screenshot, without a browser:

```bash
node scripts/solve.js --image shot.png --instruction "Select the item related to sports and games"
```

## Options

| option | default | |
| --- | --- | --- |
| `--ws` | — | CDP websocket of the browser |
| `--url` | first tab | page with the widget |
| `--model` | `gemini-3.5-flash` | vision model |
| `--attempts` | 5 | widget sessions per run |
| `--rounds` | 4 | challenge pages per session |
| `--retry-per-challenge` | 2 | answers per page |
| `--log` / `--shots` | — | JSONL log / screenshot directory |
| `--image` / `--instruction` | — | plan-only mode, no browser |
| `--dry-run` | — | plan, never click |
| `--playwright` | `playwright-core` | path to the module |

## Browsers

| works | does not |
| --- | --- |
| Chrome, Edge, Brave, Chromium (`--remote-debugging-port`) | Firefox via `--remote-debugging-port` (BiDi only) |
| Playwright server (`npx playwright launch-server --browser chromium`) | Safari |
| Anti-detect browsers with a Playwright endpoint (YellowFox verified) | |

## License

MIT
