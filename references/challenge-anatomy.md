# hCaptcha challenge anatomy

Everything here was verified against the live widget on 2026-12-08
(FriendHosting billing, sitekey `26b661f7-f845-415b-a2ef-76fd8a11dc47`,
`newassets.hcaptcha.com` build `e4e369b5…`).

## Frames

The widget is two same-origin-less iframes injected next to the form:

| selector | what it is |
| --- | --- |
| `iframe[src*="frame=checkbox"]` | the "I am human" checkbox; click `#checkbox` inside |
| `iframe[src*="frame=challenge"]` | the challenge itself; appears after the checkbox |

The `src` looks like
`https://newassets.hcaptcha.com/captcha/v1/<build>/static/hcaptcha.html#frame=challenge&id=<id>&host=<host>&s=1&hl=en`.
The `&id=` part changes per widget instance — do not cache it.

## Inside the challenge frame

| element | meaning |
| --- | --- |
| `body` first text line | the instruction to solve |
| `div.button-submit` | `Skip` while nothing is selected → `Next` on non-final pages → `Verify` on the last page |
| `div.button-refresh` | serves a different challenge of the same kind |
| `div.close.button` | closes the widget without an answer |
| `.error-text` | "Please try again. ⚠️" — **see the trap below** |
| `body.no-selection` | body class present while the answer set is empty |

The instruction text is not in the static bundle: it arrives with the challenge
payload. There is no offline list of all wordings to download — harvest them by
opening widgets (see `observed-instructions.md`).

## Screenshots and coordinates

- Screenshot the **challenge iframe element**, not the page: header, picture and
  footer belong to it, and the vision model needs all three.
- The frame renders at device scale 1.5: a `520×570` CSS box comes out as
  `781×856` pixels. Irrelevant to the model, but explains odd pixel numbers in
  logs.
- The model answers on its own **0..1000 grid**, whatever the prompt asks for.
  Convert with

  ```
  x = box.x + nx / 1000 * box.width
  y = box.y + ny / 1000 * box.height
  ```

- Re-read `boundingBox()` right before clicking. It changes between pages and
  after scrolling; a cached box produced clicks thousands of pixels off-screen.

## Pictures load asynchronously

The picture is not always an `<img>`. Some families draw it as a CSS
`background-image` on `.task-image > .image` pointing at `imgs3.hcaptcha.com`,
others have **no** `img`, `canvas` or iframe in the frame at screenshot time.

Consequence: a screenshot taken immediately after the challenge appears can be
a blank white rectangle with only the header and buttons. A vision model reads
that as "nothing matches" and answers `skip`. The solver therefore

1. preloads every background-image URL it can find in the frame, and
2. when the plan is `skip` with zero objects, waits, re-shoots and re-plans if
   the frame changed.

The second guard is what catches the families where no URL is reachable from the
DOM. Without it a blank frame silently burns an attempt.

## The "Please try again" trap

`.error-text` is present **from the first second** on some sites, with
`display: table-cell; opacity: 1` and a real 450×16 rect — it is not a leftover
of your answer, it is the widget's default state for that session (flagged IP,
previous failure, or a re-served challenge after a rejection).

Consequences:

- never treat the banner as "my answer was rejected";
- an accepted answer can still show the banner while the token is issued;
- with the banner as the failure signal the solver retried and skipped against
  answers that were right, and the log said "rejected" for runs that passed.

Reliable signals, in order: the `h-captcha-response` token, then the challenge
frame hash (changed = next page, same = rejected).

## Token

```html
<textarea name="h-captcha-response">P1_eyJhbGciOiJIUzI1NiIs…</textarea>
```

- ~2500 chars, JWT-like `P1_<header>.<payload>.<sig>`;
- appears only after the widget fully passes (all pages);
- belongs to the browser session, the user agent and the fingerprint — it cannot
  be transplanted into another browser;
- the token is what the site posts to its own backend, which validates it with
  `POST https://api.hcaptcha.com/siteverify` and the site's secret.

## Multi-page challenges

`Next` on a non-final page, `Verify` on the last one. Grid challenges also show
"page 1 of 2" — but in the accessible name, not always in `body.innerText`, so
do not depend on it. The frame hash is the dependable page indicator.

## What the checkbox pass costs

Nothing. The widget only charges the site's quota when a token is issued, and a
wrong answer never blocks the account — the solver can retry, refresh, or skip
without penalty. What it *does* cost is model calls: one screenshot per answer.
