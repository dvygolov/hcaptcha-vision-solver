# Observed instruction pool

hCaptcha serves the current pointer challenges as a **picture + one sentence**.
The sentence is the whole task, and it changes the answer shape: one object,
several objects, every intersection of lines, or a drag.

## Verified wordings (2026-12-08)

| instruction | answer shape | met on |
| --- | --- | --- |
| `Select the item related to sports and games` | one object (e.g. a tennis racket), or `skip` when the set has no match | FriendHosting, hCaptcha demo |
| `Click on the instruments you hit with hands or sticks` | all drums (2–3 clicks) | FriendHosting |
| `Select the item related to sports and games` → 2 pages | one object per page | FriendHosting |
| `Identify animals that can be found at home as pets` | the pet(s) in the set (hamster, cat) | FriendHosting |
| `Click on all cells where two lines overlap` | every intersection of two separate lines | FriendHosting |
| `Click the animals in the quantities shown in the checklist` | a *number* of each animal, printed per line in the prompt | FriendHosting, hCaptcha demo (32 pages, 32 first-try accepts) |

## How the pool behaves

- **One wording per widget session.** Opening and closing the challenge ten
  times in a row serves the same sentence ten times; the pool only rotates after
  the widget is actually *solved* (or the page/session is renewed).
- Consequently, harvesting diversity means **solving** widgets on different
  sites, not reloading one page. Each solve unlocks the next wording.
- Measured: 30 runs across two sitekeys produced only **two** distinct wordings
  (instruments, animals-checklist). The other wordings in the table above came
  from earlier single solves. If you need variety, change sitekey or IP, not the
  reload button.
- Difficulty and picture set also depend on the IP and fingerprint: a flagged
  datacenter IP mostly gets harder geometric sets, a residential one gets the
  cartoon-object sets.

## Families these wordings belong to

| family | what the widget shows | interaction |
| --- | --- | --- |
| object select | rounded cartoon objects (racket, backpack, calculator, cup, hanger, knife, ghost, drum, hamster) on a generated landscape | click each matching object |
| plural action | same picture, instruction names an action | click **all** objects that fit |
| geometric | flat picture with lines/curves | click every intersection |
| grid | 3×3 photo cells | click each matching cell, possibly several pages |
| drag | two objects, one must land on the other | `mouse.down` → move → `mouse.up` |

Faded, ghosted or semi-transparent copies appear next to the solid objects. They
are decoys: the same object drawn at low opacity. The model is told to prefer
the solid one, and it usually does.

## Adding a new wording

1. Solve a widget on a new site (or from a new IP) and read the instruction from
   the JSONL log.
2. Run `--image <screenshot> --instruction "<wording>"` against the case.
3. If the plan shape is wrong (one object where the wording is plural, no drag
   where one is needed), fix `PROMPT` in `scripts/solve.js` — not the prompt of
   one particular challenge.
4. Re-check the earlier examples in `data/examples/` so the change does not
   regress them.
