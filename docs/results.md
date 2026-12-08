# Measured results

All numbers below come from live runs against real hCaptcha widgets, one browser
profile, one residential IP, `gemini-3.5-flash`, default options
(`--attempts 2 --rounds 5-6 --retry-per-challenge 2`).

## Runs

| target | sitekey | runs | solved | success | mean | min–max |
| --- | --- | --- | --- | --- | --- | --- |
| hCaptcha demo page | `a5f74b19-…` | 8 | 8 | 100% | 41.3 s | 36.9–47.0 s |
| hosting panel login | `26b661f7-…` | 22 | 22 | 100% | 43.0 s | 38.1–48.1 s |
| **total** | | **30** | **30** | **100%** | **42.8 s** | **36.1–48.1 s** |

Each run starts in a **fresh browser context**. Without that, a solved widget
re-issues its token on reload and the runner reports a fake 100% in a few
seconds — which is exactly what the first measurement attempt did.

## Challenge pages

60 challenge pages were answered in those 30 runs.

| instruction served | pages | accepted | rejected | skipped |
| --- | --- | --- | --- | --- |
| Click the animals in the quantities shown in the checklist | 32 | 32 | 0 | 0 |
| Click on the instruments you hit with hands or sticks | 28 | 28 | 0 | 0 |

Every page was accepted on the first answer — no retry, no re-plan, no skip.
Both families are 2-page challenges, which is why 30 runs produce 60 pages.

The counting family is the interesting one: the instruction asks for a *quantity*
per animal ("2 cats, 1 dog"), so the answer is not a fixed set of objects and a
lookup table cannot produce it.

## Families seen during the session

The pool is bound to the widget session and rotates only after a successful
solve, so a batch of 30 runs mostly re-serves the same recent phrasing.

| family | instruction | seen |
| --- | --- | --- |
| plural action / instruments | Click on the instruments you hit with hands or sticks | batch |
| counting | Click the animals in the quantities shown in the checklist | batch |
| single object select | Select the item related to sports and games | earlier runs |
| geometric | Click on all cells where two lines overlap | earlier runs |
| object class | Identify animals that can be found at home as pets | earlier runs |

## Comparison with a token service

Same sitekey (`26b661f7-…`), same browser profile, AZcaptcha `HCaptchaTaskProxyless`:

| attempt | result | time | billed |
| --- | --- | --- | --- |
| 1 | `ERROR_CAPTCHA_UNSOLVABLE` | 32 s | no |
| 2 | `ERROR_CAPTCHA_UNSOLVABLE` | 42 s | no |
| 3 | `ERROR_CAPTCHA_UNSOLVABLE` | 35 s | no |

The service has no task type for point selection or counting, so it fails before
spending credit. On a classic checkbox-only sitekey the same service works fine
($0.0015 per solve) — this is not a general verdict on token services, only on
this generation of challenges.

## What is not measured

- **Drag challenges.** Implemented, never served. Unproven.
- **Grid/cell image classification** ("select all images with a bus"): not served
  on these sitekeys. The solver treats it as a click plan over cell centres, but
  no live run exercises it.
- **Multiple IPs.** The proxy profiles planned for multi-IP harvesting were not
  reachable in this environment, so all runs share one IP.
