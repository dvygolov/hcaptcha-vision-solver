#!/usr/bin/env node
/*
 * hCaptcha vision solver.
 *
 * Attaches to a running Chromium over CDP/WebSocket (YellowFox, Camoufox,
 * plain Chromium), reads the challenge instruction, asks a vision model what to
 * do (single click / multiple clicks / drag / skip), performs it, and reports
 * whether hCaptcha accepted the answer. Every attempt goes to a JSONL log.
 *
 * The solver is instruction-driven: nothing is hardcoded for one site or one
 * challenge wording. It covers the pointer families hCaptcha serves today —
 * "select the item related to X", "click on the X", "click on all cells where
 * two lines overlap", "drag the X to the Y", "click each image containing X",
 * plus "nothing matches" -> Skip — and multi-page challenges.
 *
 * Acceptance is measured, not guessed: after submitting, the solver waits for
 * the `h-captcha-response` token, and compares the challenge screenshot with
 * the previous one to tell "the widget advanced to the next page" from "the
 * answer was rejected and the same page is still up".
 *
 * Usage:
 *   node scripts/solve.js --ws ws://127.0.0.1:PORT/DEVTOOLS \
 *     [--url https://site.tld/] [--model gemini-3.5-flash] \
 *     [--attempts 5] [--rounds 4] [--retry-per-challenge 2] \
 *     [--log attempts.jsonl] [--shots dir] [--playwright PATH] [--dry-run]
 *
 *   node scripts/solve.js --image shot.png --instruction "Select the item related to sports and games"
 *     # plan only, no browser: prints the JSON plan for a saved screenshot
 *
 * Requires GEMINI_API_KEY (or GOOGLE_API_KEY) in the environment.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const { parsePlan, toPixels, planPoints } = require('./lib.js');
const path = require('path');

const CHALLENGE_SEL = 'iframe[src*="frame=challenge"]';
const CHECKBOX_SEL = 'iframe[src*="frame=checkbox"]';

function parseArgs(argv) {
  const out = {
    attempts: 5, rounds: 4, retryPerChallenge: 2, model: 'gemini-3.5-flash', dryRun: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`missing value for ${a}`);
      return argv[i];
    };
    switch (a) {
      case '--ws': out.ws = next(); break;
      case '--url': out.url = next(); break;
      case '--model': out.model = next(); break;
      case '--attempts': out.attempts = parseInt(next(), 10); break;
      case '--rounds': out.rounds = parseInt(next(), 10); break;
      case '--retry-per-challenge': out.retryPerChallenge = parseInt(next(), 10); break;
      case '--log': out.log = next(); break;
      case '--shots': out.shots = next(); break;
      case '--playwright': out.playwright = next(); break;
      case '--image': out.image = next(); break;
      case '--instruction': out.instruction = next(); break;
      case '--dry-run': out.dryRun = true; break;
      case '--help': case '-h': out.help = true; break;
      default: throw new Error(`unknown argument: ${a}`);
    }
  }
  return out;
}

const IS_MAIN = require.main === module;
const args = IS_MAIN ? parseArgs(process.argv) : {};
const API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
if (IS_MAIN) {
  if (args.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('/*')[1].split('*/')[0].replace(/^\s*\* ?/gm, '').trim());
    process.exit(0);
  }
  if (!API_KEY) { console.error('GEMINI_API_KEY is not set'); process.exit(2); }
  if (!args.image && !args.ws) { console.error('--ws (CDP websocket) or --image is required'); process.exit(2); }
}

/* ---------------------------------------------------------------- vision --- */

const PROMPT = (instruction, tried) => `You are solving an hCaptcha pointer challenge.

The instruction on the challenge screen: "${instruction}"

The attached image is a screenshot of the whole challenge frame: header with the
instruction, the picture (cartoon objects, or an image grid, or geometric lines),
and a footer with buttons (Skip / Next / Verify, refresh, language).

Decide the action that satisfies the instruction:
- "click": one or several points to click, in order.
- "drag": slide one object onto another (puzzles such as "drag the X to the Y",
  "connect the dots", sliders).
- "skip": nothing in the picture matches the instruction.

Rules:
- Read the instruction literally. Plural wording ("instruments", "animals",
  "all cells") means EVERY match in the picture, not just the best one.
- "Click on all cells where two lines overlap" means every intersection of two
  separate lines, not the endpoints and not the crossing of one line with itself.
- Report the visual centre of the object you want to hit, not the top-left corner.
- Faded, ghosted or semi-transparent copies are decoys; prefer the solid object.
- For image grids, report the centre of every cell that matches.
- Coordinates are normalized to a 0..1000 grid with the origin at the top-left
  of the whole screenshot (x right, y down). Do not return pixels.
- If nothing matches, use "skip"; never invent an object.
${tried && tried.length ? `- Already rejected in this same challenge: ${JSON.stringify(tried)}. That answer was wrong. Change it: add a missing object if the wording is plural, or pick a different one. Do not answer "skip" while a plausible match is visible.` : ''}

Return ONLY JSON:
{"objects":[{"label":"...","center":[x,y]}],
 "action":"click"|"drag"|"skip",
 "points":[[x,y],...],
 "from":[x,y],"to":[x,y],
 "confidence":<0..1>}`;

async function askVision(model, imageBuffer, instruction, tried) {
  const body = {
    contents: [{
      parts: [
        { text: PROMPT(instruction, tried) },
        { inline_data: { mime_type: 'image/png', data: imageBuffer.toString('base64') } },
      ],
    }],
    generationConfig: { response_mime_type: 'application/json', temperature: 0 },
  };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await res.json();
  if (!res.ok) {
    throw new Error(`vision ${res.status}: ${((payload.error || {}).message || '').slice(0, 200)}`);
  }
  const text = ((payload.candidates || [{}])[0].content?.parts || [])
    .map((p) => p.text || '').join('').trim();
  return parsePlan(text);
}

/* ----------------------------------------------------------------- utils --- */

const nowIso = () => new Date().toISOString();
const sha = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
const point = (v) => Array.isArray(v) && v.length === 2
  && Number.isFinite(Number(v[0])) && Number.isFinite(Number(v[1]))
  ? [Number(v[0]), Number(v[1])] : null;

function logRow(file, row) {
  if (!file) return;
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`);
}

/* ------------------------------------------------------- browser helpers --- */

async function readToken(page) {
  return page.evaluate(() => {
    const sels = ['textarea[name="h-captcha-response"]', 'textarea[id="h-captcha-response"]',
      'input[name="h-captcha-response"]', 'textarea[name="g-recaptcha-response"]'];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (el && el.value) return el.value;
    }
    return '';
  });
}

async function challengeState(page) {
  const frameEl = page.locator(CHALLENGE_SEL);
  const visible = await frameEl.isVisible().catch(() => false);
  if (!visible) return { visible: false };
  const frame = page.frameLocator(CHALLENGE_SEL);
  const text = await frame.locator('body').innerText().catch(() => '');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const pages = (text.match(/page (\d+) of (\d+)/i) || []).slice(1);
  return {
    visible: true,
    instruction: lines[0] || '',
    text: text.replace(/\s+/g, ' ').slice(0, 220),
    button: (await frame.locator('div.button-submit').innerText().catch(() => '')).trim(),
    page: pages[0] || null,
    of: pages[1] || null,
  };
}

async function waitFor(page, predicate, timeoutMs, stepMs = 300) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await page.waitForTimeout(stepMs);
  }
  return false;
}

/**
 * The picture of a challenge is a CSS background-image on `.image`
 * (`https://imgs3.hcaptcha.com/...`). A screenshot taken before it loads is
 * blank, and a vision model then answers "nothing matches" for an empty frame.
 * Wait until every referenced image is decoded, best effort, then settle.
 */
async function waitForChallengeImages(page, attempts = 3) {
  const frame = page.frames().find((f) => f.url().includes('frame=challenge'));
  if (!frame) return 0;
  const collect = () => frame.evaluate(() => {
    const urls = [];
    for (const el of document.querySelectorAll('img, div, canvas')) {
      if (el.tagName === 'IMG' && el.src) urls.push(el.src);
      const bg = getComputedStyle(el).backgroundImage || '';
      const m = /url\("?([^")]+)"?\)/.exec(bg);
      if (m && /hcaptcha\.com|\/tip\/|\/puzzle\/|\/media\//.test(m[1])) urls.push(m[1]);
    }
    return [...new Set(urls)];
  }).catch(() => []);
  for (let i = 0; i < attempts; i += 1) {
    const urls = await collect();
    if (urls.length) {
      await frame.evaluate((list) => Promise.race([
        Promise.all(list.map((u) => new Promise((resolve) => {
          const img = new Image();
          img.onload = resolve;
          img.onerror = resolve;
          img.src = u;
        }))),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]), urls).catch(() => {});
      await page.waitForTimeout(700);
      return urls.length;
    }
    await page.waitForTimeout(800);
  }
  return 0;
}

async function challengeShot(page, file) {
  const el = page.locator(CHALLENGE_SEL);
  const grab = () => (file ? el.screenshot({ path: file, timeout: 20000 }) : el.screenshot({ timeout: 20000 }));
  let buf;
  try {
    buf = await grab();
  } catch {
    // A slow or dead proxy makes the frame unreachable for a moment; one retry
    // is enough to tell "hiccup" from "this challenge is not paintining at all".
    await page.waitForTimeout(1500);
    buf = await grab().catch(() => null);
  }
  if (!buf) return null;
  return { buf, hash: sha(buf) };
}

async function framePoint(page) {
  const frameEl = page.locator(CHALLENGE_SEL);
  await frameEl.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(250);
  const box = await frameEl.boundingBox();
  if (!box || box.width < 100) throw new Error(`challenge frame has no usable box (${JSON.stringify(box)})`);
  return { box, toPx: (point) => toPixels(box, point) };
}

async function performPlan(page, plan) {
  const { box, toPx } = await framePoint(page);
  const result = { action: plan.action, frame: [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)], clicks: [], drag: null };
  if (plan.action === 'click') {
    for (const raw of planPoints(plan)) {
      const p = point(raw);
      if (!p) continue;
      const [x, y] = toPx(p);
      await page.mouse.click(x, y);
      result.clicks.push([Math.round(x), Math.round(y)]);
      await page.waitForTimeout(450);
    }
  } else if (plan.action === 'drag') {
    const from = point(plan.from);
    const to = point(plan.to);
    if (!from || !to) throw new Error('drag plan without from/to');
    const [x1, y1] = toPx(from);
    const [x2, y2] = toPx(to);
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    const steps = 18;
    for (let i = 1; i <= steps; i += 1) {
      await page.mouse.move(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps);
      await page.waitForTimeout(25);
    }
    await page.mouse.up();
    result.drag = [[Math.round(x1), Math.round(y1)], [Math.round(x2), Math.round(y2)]];
  }
  return result;
}

async function submit(page) {
  const btn = page.frameLocator(CHALLENGE_SEL).locator('div.button-submit');
  const label = (await btn.innerText().catch(() => '')).trim();
  await btn.click({ timeout: 8000 }).catch(() => {});
  return label;
}

async function refreshChallenge(page) {
  await page.frameLocator(CHALLENGE_SEL).locator('div.button-refresh').click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

/* ------------------------------------------------------------- one round --- */

/**
 * Answer one page of the widget. Returns {status, tries}: status is "solved"
 * (token issued), "advanced" (next page / new challenge served) or "stuck"
 * (same page still up after every retry).
 */
async function solveRound(page, round, o) {
  const { attempt, model, shotsDir } = o;
  const roundRow = { round, tries: [] };
  let state = await challengeState(page);
  if (!state.visible) return { status: 'gone', row: roundRow, state };

  roundRow.instruction = state.instruction;
  roundRow.page = state.page;
  roundRow.of = state.of;

  const tried = [];
  let before = null;

  for (let tryNo = 1; tryNo <= o.retryPerChallenge; tryNo += 1) {
    state = await challengeState(page);
    if (!state.visible) return { status: 'gone', row: roundRow, state };

    const shotFile = shotsDir
      ? (() => {
        fs.mkdirSync(path.resolve(shotsDir), { recursive: true });
        return path.resolve(shotsDir, `a${attempt}_r${round}_t${tryNo}.png`);
      })()
      : null;
    const images = await waitForChallengeImages(page);
    const shot = await challengeShot(page, shotFile);
    if (!shot) {
      tryRow.note = 'frame screenshot failed';
      continue;
    }
    before = shot.hash;

    const tryRow = { try: tryNo, shot: shotFile ? path.basename(shotFile) : null, image_hash: shot.hash, images };
    roundRow.tries.push(tryRow);

    let plan;
    try {
      plan = await askVision(model, shot.buf, state.instruction, tried);
    } catch (e) {
      tryRow.vision_error = e.message.split('\n')[0];
      return { status: 'stuck', row: roundRow, state };
    }
    tryRow.action = plan.action;
    tryRow.objects = plan.objects || null;
    tryRow.points = plan.points || null;
    tryRow.drag = plan.action === 'drag' ? [plan.from, plan.to] : null;
    tryRow.confidence = plan.confidence;

    if (!o.dryRun && plan.action === 'skip' && !(plan.objects || []).length && tryNo === 1) {
      // A blank frame (picture still loading) also reads as "nothing matches".
      // Take a second look before accepting that verdict.
      await page.waitForTimeout(1800);
      const again = await challengeShot(page);
      if (again && again.hash !== shot.hash) {
        tryRow.note = 'frame changed while planning, replanned';
        tryRow.action = plan.action = 'click';
        try { plan = await askVision(model, again.buf, state.instruction, tried); } catch { /* keep skip */ }
      }
    }

    if (o.dryRun) return { status: 'stuck', row: roundRow, state };

    try {
      if (plan.action !== 'skip') tryRow.performed = await performPlan(page, plan);
      tryRow.button = await submit(page);
    } catch (e) {
      tryRow.action_error = e.message.split('\n')[0];
      return { status: 'stuck', row: roundRow, state };
    }

    await waitFor(page, async () => (await readToken(page)) !== ''
      || !(await page.locator(CHALLENGE_SEL).isVisible().catch(() => false)), 8000);

    const token = await readToken(page);
    if (token) {
      tryRow.result = 'accepted';
      roundRow.token_length = token.length;
      return { status: 'solved', row: roundRow, state, token };
    }

    const after = await challengeState(page);
    if (!after.visible) {
      tryRow.result = 'closed_without_token';
      return { status: 'gone', row: roundRow, state: after };
    }

    const afterShot = await challengeShot(page);
    tryRow.after_hash = afterShot.hash;
    tryRow.after_text = after.text;
    tryRow.after_button = after.button;
    if (afterShot.hash !== before) {
      // After a Skip hCaptcha serves a *different* challenge, not the next page;
      // both change the frame, but the log has to say which one happened.
      tryRow.result = plan.action === 'skip' ? 'rerolled' : 'advanced';
      roundRow.instruction_after = after.instruction;
      return { status: 'advanced', row: roundRow, state: after };
    }

    tryRow.result = 'rejected';
    for (const label of (plan.objects || []).map((o) => o && o.label).filter(Boolean)) tried.push(label);
  }

  await refreshChallenge(page);
  roundRow.refreshed = true;
  return { status: 'stuck', row: roundRow, state: await challengeState(page) };
}

/* ------------------------------------------------------------------ main --- */

async function imageMode() {
  const plan = await askVision(args.model, fs.readFileSync(args.image), args.instruction || '(no instruction)', []);
  console.log(JSON.stringify({ image: args.image, instruction: args.instruction, plan }, null, 2));
  return 0;
}

/**
 * Get from "widget on screen" to "challenge visible".
 *
 * Over a slow proxy the checkbox iframe does not exist yet when the page is
 * ready, and a single click attempt then fails while the widget pops up seconds
 * later. So: click what is there, wait, retry a few times instead of burning an
 * attempt. Some widgets also skip the checkbox entirely and open the challenge
 * by themselves.
 */
async function openChallenge(page, row) {
  for (let i = 0; i < 3; i += 1) {
    if (await page.locator(CHALLENGE_SEL).isVisible().catch(() => false)) return true;
    await page.frameLocator(CHECKBOX_SEL).locator('#checkbox')
      .click({ timeout: 6000 })
      .catch((e) => { if (row) row.checkbox_error = e.message.split('\n')[0]; });
    if (await waitFor(page, () => page.locator(CHALLENGE_SEL).isVisible().catch(() => false), 10000)) return true;
    if (await readToken(page)) return false;
  }
  return false;
}

async function solvePage(page, o) {
  const log = (row) => { if (o.onRow) o.onRow(row); };
  const base = { ts: nowIso(), site: page.url(), model: o.model };
  const token0 = await readToken(page);
  if (token0) {
    const row = { ...base, attempt: 0, solved: true, note: 'token already present', token_length: token0.length };
    log(row);
    return row;
  }

  for (let attempt = 1; attempt <= o.attempts; attempt += 1) {
    const started = Date.now();
    const row = { ...base, attempt, rounds: [] };
    try {

      const appeared = await openChallenge(page, row);
      if (!appeared) {
        const token = await readToken(page);
        row.solved = Boolean(token);
        row.token_length = token.length;
        row.note = token ? 'widget passed without a challenge' : 'challenge did not appear';
        row.duration_ms = Date.now() - started;
        log(row);
        if (token) return row;
        // A widget that never materialises is usually a stalled load, not a
        // refusal: reload and let the next attempt start from a clean page.
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        await page.waitForTimeout(2500);
        continue;
      }

      let solved = false;
      for (let round = 1; round <= o.rounds; round += 1) {
        const { status, row: roundRow } = await solveRound(page, round, { ...o, attempt, model: o.model });
        row.rounds.push(roundRow);
        if (status === 'solved') { solved = true; row.token_length = roundRow.token_length; break; }
        if (status === 'gone') { solved = Boolean(await readToken(page)); break; }
        if (status === 'stuck') break;
        // "advanced" — the widget moved on to the next page of the challenge
      }

      row.solved = solved;
      row.duration_ms = Date.now() - started;
      log(row);
      if (solved) return row;
      await page.waitForTimeout(1200);
    } catch (e) {
      // A flaky proxy must cost one widget session, not the whole run.
      row.solved = false;
      row.note = `attempt error: ${e.message.split('\n')[0]}`;
      row.duration_ms = Date.now() - started;
      log(row);
      await page.waitForTimeout(1500);
    }
  }

  const row = { ...base, attempt: o.attempts, solved: false, note: 'attempts exhausted' };
  log(row);
  return row;
}

async function planOnly() {
  const plan = await askVision(args.model, fs.readFileSync(args.image), args.instruction || '(no instruction)', []);
  console.log(JSON.stringify({ image: args.image, instruction: args.instruction, plan }, null, 2));
  return 0;
}

async function cliSolve() {
  const { chromium } = require(args.playwright || 'playwright-core');
  const browser = await chromium.connect(args.ws, { timeout: 20000 });
  const ctx = browser.contexts()[0];
  const pages = ctx.pages();
  let page = args.url ? pages.find((p) => p.url().startsWith(args.url)) : pages[0];
  if (!page) { page = await ctx.newPage(); if (args.url) await page.goto(args.url, { waitUntil: 'domcontentloaded' }); }
  if (args.url && !page.url().startsWith(args.url)) await page.goto(args.url, { waitUntil: 'domcontentloaded' }).catch(() => {});

  const row = await solvePage(page, {
    model: args.model,
    attempts: args.attempts,
    rounds: args.rounds,
    retryPerChallenge: args.retryPerChallenge,
    shotsDir: args.shots,
    dryRun: args.dryRun,
    onRow: (r) => logRow(args.log, r),
  });
  console.log(JSON.stringify(row));
  return row.solved ? 0 : 1;
}

module.exports = { solvePage, askVision, readToken };

if (IS_MAIN) {
  (args.image ? planOnly() : cliSolve())
    .then((code) => process.exit(typeof code === 'number' ? code : 0))
    .catch((e) => { console.error(`solver failed: ${e.message}`); process.exit(1); });
}
