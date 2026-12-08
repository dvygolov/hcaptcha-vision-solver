# Prompt design and model choice

## What the model gets

One PNG: the whole challenge frame — instruction header, picture, footer with
the buttons. Cropping the picture alone loses the button state that tells
"nothing selected yet" from "answer submitted", so the frame is sent whole.

The prompt fixes four things that a naive "where do I click?" prompt gets wrong:

1. **Grid, not pixels.** The model is asked for a 0..1000 normalized grid. It
   returns its own 0..1000 grid even when asked for pixels, so metre is fixed and
   the solver does the mapping. Pixel requests produced coordinates that drifted
   with the picture crop.
2. **Plural wording.** "Click on the instruments you hit with hands or sticks"
   means *all* drums. Without an explicit rule the model returns the best one and
   the answer is rejected; with the rule it returns three points and passes.
3. **Rejection hints.** On the second try inside the same challenge the prompt
   receives the labels already tried and is told the answer was wrong, so it
   either adds a missing object or picks another. Without the hint it repeats the
   same answer or bails out to `skip`.
4. **No invented matches.** `skip` exists for sets with no match (a "sports and
   games" picture of a backpack, a cup and a hanger). Telling the model it may
   answer "nothing matches" is what stops random clicking.

## Answer shape

```json
{"objects":[{"label":"drum","center":[308,490]}],
 "action":"click","points":[[308,490]],
 "from":null,"to":null,"confidence":0.93}
```

Bounding boxes are deliberately **not** requested. When the model returned
`box` and `center` together they disagreed — boxes arrived as `[y1,x1,y2,x2]`
while centers were `[x,y]`, and a solver that trusted boxes clicked the wrong
half of the image. Centers alone were accurate to a few pixels of the object.

`response_mime_type: application/json` plus `temperature: 0` keeps parsing
trivial. Responses can arrive as several `parts` (one carries a
`thoughtSignature`), so the text of **all** parts is concatenated before parsing.

## Models

Checked live on 2026-12-08 against the same screenshots:

| model | status |
| --- | --- |
| `gemini-3.5-flash` | default; right answer on every object/plural/geometric case tried |
| `gemini-3.5-flash-lite` | works, slightly weaker on ambiguous categories, cheapest |
| `gemini-3.1-pro-preview` | works, slowest, best on geometric sets |
| `gemini-flash-latest` | alias, works |
| `gemini-2.5-flash` | dead — `404 model no longer available to new users` |

Cost per challenge page is one image + ~400 tokens of prompt: fractions of a
cent, and cheap enough that retrying twice per page is the sane default.

## Tuning rules

- If answers are rejected while the objects look right, the wording is probably
  plural — check the `points` count in the log before touching the prompt.
- If the model returns `skip` on a set that visibly contains a match, raise
  `--retry-per-challenge` and read the `tried` hint path; the second pass sees
  the rejected labels.
- If the model returns a point outside the picture area (header or footer), the
  prompt's "centre of the object" rule is being ignored — re-run the same
  screenshot in `--image` mode before blaming the browser.

## Known weak spot: sets with no match

`data/examples/sports-none.png` holds a calculator, a backpack, a cup and a
hanger — nothing sports-related. With the "no invented matches" rule the model
answered `skip` on one run and, on another, relabelled the calculator as a
"handheld game console" and clicked it at confidence 0.85.

The second answer is not obviously wrong (a calculator is a "game" item in the
loose sense hCaptcha uses), and the widget treats a wrong single click as a
reroll, not a penalty. So the solver does not try to out-guess it. If you need
strict behaviour, the lever is a per-object `category_fit` score and a
`skip` threshold — but that risks skipping answers the widget would accept, and
this session's live runs never needed it.
