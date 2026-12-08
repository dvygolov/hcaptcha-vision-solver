#!/usr/bin/env node
/*
 * Batch runner: solve the same site N times, each run in a fresh browser
 * context, so every run really starts from an unsolved widget (a solved widget
 * silently re-issues a token on reload and would fake a 100% success rate).
 *
 * Usage:
 *   node scripts/run.js --ws ws://127.0.0.1:PORT/DEVTOOLS --url https://site.tld/ \
 *     --runs 10 [--model gemini-3.5-flash] [--attempts 2] [--rounds 5] \
 *     [--log runs.jsonl] [--shots dir] [--pause 4] [--playwright PATH]
 *
 * Prints one progress line per run and a JSON summary at the end.
 */

'use strict';

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const out = { runs: 5, attempts: 2, rounds: 5, retryPerChallenge: 2, pause: 4, model: 'gemini-3.5-flash' };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => { i += 1; if (i >= argv.length) throw new Error(`missing value for ${a}`); return argv[i]; };
    switch (a) {
      case '--ws': out.ws = next(); break;
      case '--url': out.url = next(); break;
      case '--runs': out.runs = parseInt(next(), 10); break;
      case '--attempts': out.attempts = parseInt(next(), 10); break;
      case '--rounds': out.rounds = parseInt(next(), 10); break;
      case '--retry-per-challenge': out.retryPerChallenge = parseInt(next(), 10); break;
      case '--pause': out.pause = parseInt(next(), 10); break;
      case '--model': out.model = next(); break;
      case '--log': out.log = next(); break;
      case '--shots': out.shots = next(); break;
      case '--playwright': out.playwright = next(); break;
      case '--help': case '-h': out.help = true; break;
      default: throw new Error(`unknown argument: ${a}`);
    }
  }
  return out;
}

const args = parseArgs(process.argv);
if (args.help || !args.ws || !args.url) {
  console.log(fs.readFileSync(__filename, 'utf8').split('/*')[1].split('*/')[0].replace(/^\s*\* ?/gm, '').trim());
  process.exit(args.help ? 0 : 2);
}
if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
  console.error('GEMINI_API_KEY is not set'); process.exit(2);
}

const { chromium } = require(args.playwright || 'playwright-core');
const { solvePage } = require('./solve.js');

(async () => {
  const browser = await chromium.connect(args.ws, { timeout: 20000 });
  const results = [];

  for (let run = 1; run <= args.runs; run += 1) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    let row;
    try {
      await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(3000);
      row = await solvePage(page, {
        model: args.model,
        attempts: args.attempts,
        rounds: args.rounds,
        retryPerChallenge: args.retryPerChallenge,
        shotsDir: args.shots ? path.join(args.shots, `run${run}`) : null,
        onRow: (r) => {
          if (args.log) {
            fs.mkdirSync(path.dirname(path.resolve(args.log)), { recursive: true });
            fs.appendFileSync(args.log, `${JSON.stringify({ run, ...r })}\n`);
          }
        },
      });
    } catch (e) {
      row = { solved: false, note: `runner error: ${e.message.split('\n')[0]}` };
    }
    results.push(row);
    const rounds = (row.rounds || []).map((rd) => `${rd.instruction} [${(rd.tries || []).map((t) => `${t.action}:${t.result}`).join(' ')}]`);
    console.log(`run ${run}/${args.runs}: ${row.solved ? 'solved' : 'FAILED'} ${row.duration_ms || 0} ms${row.note ? ` (${row.note})` : ''}`);
    for (const r of rounds) console.log(`    ${r}`);
    await ctx.close().catch(() => {});
    if (run < args.runs) await new Promise((r) => setTimeout(r, args.pause * 1000));
  }

  const solved = results.filter((r) => r.solved).length;
  const times = results.filter((r) => r.solved && r.duration_ms).map((r) => r.duration_ms);
  const summary = {
    site: args.url,
    runs: results.length,
    solved,
    success_rate: Number((solved / results.length).toFixed(3)),
    avg_ms: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
    min_ms: times.length ? Math.min(...times) : null,
    max_ms: times.length ? Math.max(...times) : null,
    failures: results.filter((r) => !r.solved).map((r) => r.note || 'unknown'),
  };
  if (args.log) fs.appendFileSync(args.log, `${JSON.stringify({ summary })}\n`);
  console.log('');
  console.log(JSON.stringify(summary, null, 2));
  process.exit(solved === results.length ? 0 : 1);
})();
