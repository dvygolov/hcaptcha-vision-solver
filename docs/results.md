# Measured results

All numbers below come from live runs against real hCaptcha widgets, one browser
profile, one residential IP, `gemini-3.5-flash`, default options
(`--attempts 2 --rounds 5-6 --retry-per-challenge 2`).

## Runs

| target | sitekey | runs | solved | success | mean | min–max |
| --- | --- | --- | --- | --- | --- | --- |
| hCaptcha demo page | `a5f74b19-…` | 18 | 18 | 100% | 40.5 s | 36.1–48.1 s |
| hosting panel login | `26b661f7-…` | 22 | 22 | 100% | 43.4 s | 38.1–48.1 s |
| **total** | | **40** | **40** | **100%** | **42.1 s** | **36.1–48.1 s** |

Each run starts in a **fresh browser context**. Without that, a solved widget
re-issues its token on reload and the runner reports a fake 100% in a few
seconds — which is exactly what the first measurement attempt did.

## Challenge pages

80 challenge pages were answered in those 40 runs.

| instruction served | pages | accepted | rejected | skipped |
| --- | --- | --- | --- | --- |
| Click the animals in the quantities shown in the checklist | 50 | 50 | 0 | 0 |
| Click on the instruments you hit with hands or sticks | 30 | 30 | 0 | 0 |

Every page was accepted on the first answer — no retry, no re-plan, no skip.
Both families are 2-page challenges, which is why 40 runs produce 80 pages.

The counting family is the interesting one: the instruction asks for a *quantity*
per animal ("2 cats, 1 dog"), so the answer is not a fixed set of objects and a
lookup table cannot produce it.

## Families seen during the session

The pool is bound to the widget session and rotates only after a successful
solve, so 40 runs produced only two distinct sentences.

| family | instruction | seen |
| --- | --- | --- |
| plural action / instruments | Click on the instruments you hit with hands or sticks | batch |
| counting | Click the animals in the quantities shown in the checklist | batch |
| single object select | Select the item related to sports and games | earlier runs |
| geometric | Click on all cells where two lines overlap | earlier runs |
| object class | Identify animals that can be found at home as pets | earlier runs |

## Geo / proxy series

Same solver, same demo page, but each batch went through a different proxied
browser profile (YellowFox + SOCKS5: US, FR, MD, plus a slow RU one):

| group | runs | solved | widget never loaded | solved where the widget loaded | mean |
| --- | --- | --- | --- | --- | --- |
| direct residential IP | 46 | 46 (100%) | 0 | 46/46 | 42.1 s |
| proxied US / FR / MD / RU | 31 | 22 (71%) | 8 | 22/23 (96%) | 111.4 s |

Read the second row carefully: **all 8 lost runs never reached a challenge** —
the proxy stalled, refused the connection, or the widget iframe did not arrive
inside the wait window (`page.goto: NS_ERROR_CONNECTION_REFUSED`,
`challenge did not appear`). Where the widget loaded, 22 of 23 runs passed, and
the single miss came from a run recorded *before* the widget-wait fix. Solver
accuracy did not degrade on proxies; latency did.

### Families unlocked by changing IP

The direct IP only ever served two sentences. Through other exit IPs the pool
changed, including challenges never seen before:

| family | EN | RU | ES |
| --- | --- | --- | --- |
| drag a pipe for a rabbit | `Drag the pipe into place to complete the rabbit's path`, `Place the missing pipe so the rabbit can cross` | `Перетащите трубу, чтобы кролик добрался до другой стороны` | `Arrastra el tubo para ayudar al conejo a llegar al otro lado` |
| drag a spaceship | `Please drag the spaceship to the star` | — | — |
| semantic question | `Which animal is typically raised on a farm? Click it` | `Какое животное обычно разводят на ферме? Нажмите на него` | `¿Qué animal se cría normalmente en una granja? Haz clic en él` |
| semantic set | `Find all the items powered by electricity` | — | `Encuentra todos los elementos que funcionan con electricidad` |
| motion similarity | `Select all animals that move like the example` | — | — |
| geometric | `Click on all cells where two lines overlap` | `Нажмите на все ячейки, где пересекаются две линии` | `Haga clic en todas las celdas donde se crucen dos líneas` |

**Drag is now verified live**: the pipe and spaceship challenges were accepted
after `mouse.down → 18 moves → mouse.up`, over multiple pages. One FR run was
also accepted after a *click* on the missing pipe position, so hCaptcha accepts
either interaction when the piece lands where it belongs.

Instructions arrive in the language of the widget session (`en-US`, `ru-RU`,
`es-ES` observed). The solver forwards the sentence as-is; the model answers in
the same language, so nothing is translated.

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

- **Drag challenges.** Implemented and verified through proxied runs (pipe and
  spaceship variants, several pages each).
- **Grid/cell image classification** ("select all images with a bus"): not served
  on these sitekeys. The solver treats it as a click plan over cell centres, but
  no live run exercises it.
- **Multiple IPs.** The proxy profiles planned for multi-IP harvesting were not
  reachable in this environment, so all runs share one IP.
