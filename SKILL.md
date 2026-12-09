---
name: hcaptcha-vision-solver
description: Solve hCaptcha pointer challenges (select the item related to…, click on…, click all cells where two lines overlap, drag X to Y) with a vision model driving a real browser over CDP, when token services (AZcaptcha, YesCaptcha, 2captcha-style workers) return ERROR_CAPTCHA_UNSOLVABLE. Use when a task requires passing an hCaptcha widget interactively, harvesting what hCaptcha asks, or measuring solve rates from a JSONL log.
---

# hCaptcha vision solver

Token services sell solutions for hCaptcha's classic checkbox/grid flow. The
current widget instead hands out *pointer* challenges — "Select the item related
to sports and games", "Click on the instruments you hit with hands or sticks",
"Click on all cells where two lines overlap", "Drag the X to the Y" — and those
have no API: there is nothing to submit but a picture and an instruction.

This skill drives the widget itself: a real browser (so cookies, fingerprint and
IP stay intact) asks the challenge, a vision model decides where to click or
drag, and the solver reports whether hCaptcha accepted the answer. Every attempt
is written to a JSONL log, so the solve rate is measured, not assumed.

## Two hard rules

1. **The widget must be solved in the browser that owns the challenge.** The
   token is bound to the session, the fingerprint and the user agent. Injecting
   a token from another browser does not work; solving in the attached browser
   does.
2. **A vision model reasons, it does not know.** Coordinates come back on a
   0..1000 grid, so they can be mapped onto any frame size; the model never
   returns pixels. Rejections are expected — the solver retries per challenge
   (default 2 tries) and per attempt (default 5 attempts).

## Requirements

- Node >= 18 and `playwright-core` (peer dependency, no other packages).
- `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) in the environment.
- A browser that exposes CDP or a Playwright endpoint: Chrome/Edge/Brave with
  `--remote-debugging-port`, `npx playwright launch-server --browser chromium`,
  or an anti-detect browser with such an endpoint (YellowFox verified).
  A plain Firefox started with `--remote-debugging-port` does **not** work — it
  only speaks WebDriver BiDi, which this solver does not implement.

Sanity check that the install works, without a browser:

```bash
node scripts/solve.js --image data/examples/sports-item-racket.png \
  --instruction "Select the item related to sports and games"
```

## Quick start

```bash
# plan only, no browser — validate the prompt against a saved screenshot
GEMINI_API_KEY=... node scripts/solve.js --image shot.png \
  --instruction "Select the item related to sports and games"

# live: attach to a running Chromium-based browser over CDP/WS
GEMINI_API_KEY=... node scripts/solve.js \
  --ws ws://127.0.0.1:9222/devtools/browser/<id> \
  --url https://target.site/ --attempts 5 --rounds 4 \
  --log attempts.jsonl --shots shots/

# what happened?
node scripts/report.js attempts.jsonl

# batch: N runs, each in a fresh context, then one summary
node scripts/run.js --ws ws://127.0.0.1:9222/devtools/browser/<id> \
  --url https://target.site/ --runs 10 --log runs.jsonl
```

Exit code `0` means the widget issued a token (`h-captcha-response` is on the
page). Non-zero means all attempts were exhausted — parse the log rather than
guessing why.

## How it works

```
attach over CDP ──▶ click the checkbox ──▶ challenge iframe appears
      │                                            │
      │                          screenshot the frame (PNG, whole frame)
      │                                            │
      │                        vision model → JSON plan for the instruction
      │                                            │
      │                          click / multi-click / drag / skip
      │                                            │
      │                          submit (Skip | Next | Verify)
      │                                            │
      └── token issued? ◀── compare the frame hash with the previous one
             │                      │                    │
           solved            hash changed →        hash same →
        (exit 0)             next page, repeat     rejected, retry with
                             the round             "already tried" hint
```

Acceptance is decided by two facts only:

- the `h-captcha-response` token appeared on the page → the widget passed;
- the challenge frame screenshot hash changed after submitting → hCaptcha moved
  to the next page, so the round continues;
- the hash is identical → the same page is still up, the answer was rejected.

The visible "Please try again. ⚠️" banner is **not** a rejection signal: on some
sites it is rendered from the first second and stays forever. Trusting it makes
the solver give up on answers that were actually accepted — this bug cost a
whole debugging round, see `references/challenge-anatomy.md`.

## What the plan looks like

```json
{"objects":[{"label":"drum","center":[308,490]},{"label":"drum","center":[548,357]}],
 "action":"click","points":[[308,490],[548,357]],"confidence":0.93}
```

- `action: "click"` — one or many points; plural wording in the instruction means
  every match, not the best one.
- `action: "drag"` — `from`/`to` in the same 0..1000 grid, played as
  `mouse.move → down → 18 interpolated moves → up`. Implemented, but no live
  drag challenge was served during this session, so treat it as unproven until a
  run shows `drag` in the log with `result: accepted`.
- `action: "skip"` — nothing in the picture matches. The solver presses Skip and
  takes whatever challenge comes next.

## Options

| flag | default | meaning |
| --- | --- | --- |
| `--ws` | — | CDP/WS endpoint of the running browser (required for live mode) |
| `--url` | first page | page whose widget to solve; also used to pick the tab |
| `--model` | `gemini-3.5-flash` | vision model; see `references/prompt-design.md` |
| `--attempts` | 5 | widget sessions (each starts by clicking the checkbox) |
| `--rounds` | 4 | challenge pages per session (multi-page widgets exist) |
| `--retry-per-challenge` | 2 | answers per page before refreshing it |
| `--log` | — | JSONL log, one row per widget session |
| `--shots` | — | directory for challenge screenshots |
| `--playwright` | `playwright-core` | explicit path when the module is not on `NODE_PATH` |
| `--image` / `--instruction` | — | offline plan mode, no browser |
| `--dry-run` | — | screenshot + plan, never click |

## Measured behaviour (2026-12-08)

Two live sitekeys, same browser profile, same IP, Gemini 3.5 Flash, default
options, every run in a **fresh browser context**:

| target | runs | solved | mean | min–max |
| --- | --- | --- | --- | --- |
| hCaptcha demo page | 18 | 18 | 40.5 s | 36.1–48.1 s |
| hosting panel login | 22 | 22 | 43.4 s | 38.1–48.1 s |
| **total** | **40** | **40 (100%)** | **42.1 s** | **36.1–48.1 s** |

80 challenge pages, every one accepted on the first answer (0 rejected, 0
skipped, 0 re-planned). Raw logs: `data/runs/`. Families met: plural action ("instruments you hit with
hands or sticks"), counting ("animals in the quantities shown in the
checklist"), single object select ("item related to sports and games"),
geometric ("all cells where two lines overlap"), object class ("animals you can
find at home as pets"). The counting family is why a lookup table cannot work:
the expected answer depends on the quantities printed in the checklist.

The same sitekey is **never** solved by AZcaptcha: three
`HCaptchaTaskProxyless` calls returned `ERROR_CAPTCHA_UNSOLVABLE` in 32–42 s
without billing. That is the whole point of this skill — token services cannot
answer a pointer challenge.

### Through proxies: more families, verified drag

A direct IP keeps serving the same two sentences. Switching exit IP (YellowFox
proxy profiles: `proxy list` → `profile create --proxy-id <id>` → `profile start`
→ the returned `endpoint` is the `--ws`) changed the pool:

| family | example |
| --- | --- |
| drag rabbit | `Drag the pipe into place to complete the rabbit's path` / `Перетащите трубу, чтобы кролик добрался до другой стороны` / `Arrastra el tubo…` |
| drag spaceship | `Please drag the spaceship to the star` |
| semantic question | `Which animal is typically raised on a farm? Click it` |
| semantic set | `Find all the items powered by electricity` |
| motion similarity | `Select all animals that move like the example` |

Drag is now verified: `mouse.down → 18 moves → mouse.up` was accepted on several
pages in a row. Proxied totals: 31 runs → 8 never reached a challenge (proxy
refused the connection or the widget did not load in time), 22 of the remaining
23 solved. Solver accuracy held; latency did not.

Instructions arrive in the session language (`en-US`, `ru-RU`, `es-ES`); pass the
sentence through untranslated.

Measurement trap worth remembering: a solved widget re-issues a token on reload,
so a runner without fresh contexts reports a fake 100% in seconds. Use
`scripts/run.js`, which creates a new context per run.

## Failure modes and what they mean

| symptom | cause | action |
| --- | --- | --- |
| `challenge did not appear` | checkbox click missed, or the widget already passed | check `h-captcha-response` in the log row |
| every try `rejected`, same hash | answer wrong or incomplete (plural wording) | raise `--retry-per-challenge`, read the `objects` in the log |
| `closed_without_token` | widget closed on its own (session/IP flagged) | reload the page, lower the concurrency, retry |
| `vision 429/5xx` | model quota | switch `--model`, rerun |
| token issued but the site rejects the login | site-side validation (wrong creds) | the captcha is solved; the rest is not this skill's job |

## Files

| path | purpose |
| --- | --- |
| `scripts/solve.js` | the solver: attach, plan, act, verify, log |
| `scripts/run.js` | batch runner: N runs, fresh browser context each |
| `scripts/report.js` | summarize a JSONL log (success rate per instruction) |
| `scripts/lib.js` | pure 0..1000 grid maths + plan parsing (unit-tested) |
| `tests/lib.test.js` | `node --test tests/*.test.js` |
| `references/challenge-anatomy.md` | iframe layout, coordinates, buttons, token, traps |
| `references/observed-instructions.md` | instruction pool seen so far, with dates |
| `references/prompt-design.md` | why the prompt looks like this, model choice, tuning |
| `references/wsl-windows.md` | running a Windows Chrome/node from WSL, `WSLENV`, UNC paths |
| `data/examples/` | challenge screenshots used to regression-check the prompt |
