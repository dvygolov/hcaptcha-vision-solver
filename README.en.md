# hCaptcha Vision Solver

An hCaptcha solver that does not look answers up in a database — it **reads the challenge instruction and looks at the picture**, the way a person does. It drives your own browser over CDP, so the token is issued to the exact fingerprint that will submit the form.

```text
iframe[frame=challenge] ──▶ instruction + screenshot ──▶ vision model ──▶ click plan ──▶ mouse ──▶ P1_… token
```

## Why, if token services exist

Token services (Anti-Captcha, AZcaptcha, YesCaptcha and the rest) sell hCaptcha as "send a sitekey, get a token". That stops working when hCaptcha serves the **current generation** of challenges: point selection ("Click on the instruments you hit with hands or sticks") and counting ("Click the animals in the quantities shown in the checklist"). There is no API and no training for those.

Verified against a live site with a real sitekey: three AZcaptcha runs → `ERROR_CAPTCHA_UNSOLVABLE` after 32–42 s, nothing billed. This solver produces a token on the same site in 35–47 seconds.

## Measured

| target | runs | solved | mean | min–max |
| --- | --- | --- | --- | --- |
| hCaptcha demo page | 18 | 18 | 40.5 s | 36.1–48.1 s |
| hosting panel login | 22 | 22 | 43.4 s | 38.1–48.1 s |
| **total** | **40** | **40 (100%)** | **42.1 s** | **36.1–48.1 s** |

80 challenge pages across those 40 runs, **every one accepted on the first answer**: 0 rejections, 0 skips, 0 re-questions. Both families are two-page challenges, hence twice as many pages as runs. Raw logs live in [`data/runs/`](data/runs).

The counting one is the interesting case: “Click the animals in the quantities shown in the checklist” asks for a concrete quantity (“2 cats, 1 dog”), so the answer is not a fixed object set and no lookup table can produce it.

Every run starts in a **fresh browser context**. Without that, an already-solved widget simply re-issues a token on reload and the runner reports a fake 100% in seconds — which is what the first, meaningless series did.

Details and the token-service comparison on the same sitekey: [`docs/results.md`](docs/results.md).

Honest caveats:

- measurements cover two public sitekeys (hCaptcha's own demo and a hosting panel), one browser profile and one IP;
- "page accepted" means the widget advanced to the next page or handed out a token, not that a login succeeded;
- the drag branch is implemented, but no live drag challenge appeared during this session, so treat it as unproven.

## Quick start

```bash
git clone https://github.com/dvygolov/hcaptcha-vision-solver
cd hcaptcha-vision-solver
export GEMINI_API_KEY=…            # or GOOGLE_API_KEY
```

You need a browser started with an open CDP port:

```bash
chrome --remote-debugging-port=9222
curl -s http://127.0.0.1:9222/json/version | grep webSocketDebuggerUrl
```

One run:

```bash
node scripts/solve.js \
  --ws "ws://127.0.0.1:9222/devtools/browser/<id>" \
  --url "https://site.tld/login" \
  --log runs.jsonl --shots shots/
```

A batch (every run gets a fresh browser context, so an already-issued token cannot fake a success):

```bash
node scripts/run.js --ws "…" --url "https://site.tld/login" --runs 10 --log runs.jsonl
node scripts/report.js runs.jsonl
```

### Plan only, from a picture

```bash
node scripts/solve.js --image shot.png --instruction "Select the item related to sports and games"
```

```json
{
  "objects": [{ "label": "tennis racket", "center": [505, 470] }],
  "action": "click",
  "points": [[505, 470]],
  "none_match": false,
  "confidence": 0.98
}
```

## How it works

| step | what happens |
| --- | --- |
| 1 | no widget yet → click `#checkbox` inside `iframe[frame=checkbox]` |
| 2 | wait for `iframe[frame=challenge]`, read the instruction text and `page N of M` |
| 3 | screenshot the whole iframe, preload the challenge background images |
| 4 | ask the vision model: objects with centres, what to click, drag or skip |
| 5 | model coordinates are normalised `0..1000` → `box.x + nx/1000*box.width` |
| 6 | click with the mouse, then `Skip` / `Next` / `Verify` |
| 7 | verdict: token appeared → solved; frame hash changed → next page; unchanged → rejected, retry with a hint |

The details that make or break this are in [`references/`](references): widget anatomy, observed instructions, prompt design, WSL→Windows pitfalls.

## Options

| option | default | meaning |
| --- | --- | --- |
| `--ws` | — | browser CDP websocket |
| `--url` | first tab | which page to work on |
| `--image` | — | "plan only from a file" mode |
| `--instruction` | — | instruction for `--image` |
| `--model` | `gemini-3.5-flash` | vision model |
| `--attempts` | 5 | widget restarts on failure |
| `--rounds` | 4 | challenge pages per attempt |
| `--retry-per-challenge` | 2 | retries on one page |
| `--log` | — | JSONL, one line per attempt |
| `--shots` | — | screenshot directory |
| `--dry-run` | off | read and plan, never click |
| `--playwright` | `playwright-core` | path to playwright-core |

## Limits

- **The model reasons over the picture, it does not know the answer.** The weak spot is a set with no match: the model sometimes stretches a plausible object. The widget then re-rolls, with no penalty.
- **The instruction is pinned to the widget session.** Reloading the tab shows the same phrase; a new wording arrives after a successful solve or in a new context. That is why the batch runner creates a fresh context per run.
- **Same browser as the one that submits the form.** The token is bound to the fingerprint; moving it elsewhere is pointless.
- **Cost** is vision-model calls, not human labour: roughly 2–4 `gemini-3.5-flash` requests per challenge.

## Files

```text
scripts/solve.js     solver: attach, read instruction, model, clicks, log
scripts/run.js       batch runner: N runs, each in a fresh context
scripts/report.js    JSONL summary: success, timings, per-instruction breakdown
scripts/lib.js       pure 0..1000 grid maths and plan parsing
scripts/*.sh         WSL → Windows node wrappers (see references/wsl-windows.md)
tests/lib.test.js    unit tests (node --test)
references/          widget anatomy, instructions, prompt design, WSL pitfalls
SKILL.md             agent skill (Codex / Claude Code)
data/examples/       real challenge frames
docs/results.md      all measurements: runs, pages, families, what is untested
data/runs/           raw JSONL logs of every run
```

## License

MIT. Use it on your own sites and for your own tasks; bypassing someone else's protection is your risk and your arrangement with that service's owner.
