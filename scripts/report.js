#!/usr/bin/env node
/*
 * Summarize solver JSONL logs: per-run outcome, per-instruction answer quality.
 *
 *   node scripts/report.js runs.jsonl [more.jsonl ...] [--json]
 *
 * Columns per instruction:
 *   rounds  challenge pages that served this instruction
 *   tries   model answers on those pages
 *   ok      answers the widget accepted or that advanced to the next page
 *   rej     answers the widget rejected on the spot
 *   skip    answers where the model said "no match"
 *   reroll  skips that made hCaptcha serve a different challenge instead
 */

'use strict';

const fs = require('fs');

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const asJson = process.argv.includes('--json');
if (!files.length) { console.error('usage: report.js <log.jsonl> [more.jsonl ...] [--json]'); process.exit(2); }

function summarize(file) {
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);

  const attempts = rows.filter((r) => r.attempt);
  // One `run` (batch mode) can contain several widget sessions; count solved
  // runs separately from solved sessions, otherwise retries inflate the total.
  const runs = new Map();
  for (const r of attempts) {
    const key = r.run === undefined ? `solo:${attempts.indexOf(r)}` : `run:${r.run}`;
    runs.set(key, (runs.get(key) || false) || Boolean(r.solved));
  }
  const summary = {
    file,
    sessions: attempts.length,
    runs: runs.size,
    runs_solved: [...runs.values()].filter(Boolean).length,
    solved: 0,
    durations: [],
    by_instruction: {},
  };

  for (const row of attempts) {
    if (row.solved) { summary.solved += 1; summary.durations.push(row.duration_ms); }
    for (const round of row.rounds || []) {
      const key = round.instruction || '(none)';
      const b = summary.by_instruction[key]
        || (summary.by_instruction[key] = { rounds: 0, tries: 0, ok: 0, rejected: 0, skip: 0, rerolled: 0 });
      b.rounds += 1;
      for (const t of round.tries || []) {
        b.tries += 1;
        if (t.action === 'skip') b.skip += 1;
        if (t.result === 'accepted' || t.result === 'advanced') b.ok += 1;
        if (t.result === 'rejected') b.rejected += 1;
        if (t.result === 'rerolled') b.rerolled += 1;
      }
    }
  }

  const d = summary.durations;
  summary.avg_solve_ms = d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : null;
  summary.min_ms = d.length ? Math.min(...d) : null;
  summary.max_ms = d.length ? Math.max(...d) : null;
  summary.success_rate = summary.runs ? Number((summary.runs_solved / summary.runs).toFixed(3)) : null;
  delete summary.durations;
  return summary;
}

const summaries = files.map(summarize);
const total = { sessions: 0, runs: 0, runs_solved: 0, solved: 0, avg_solve_ms: null, by_instruction: {} };
let dsum = 0;
let dn = 0;
for (const s of summaries) {
  total.sessions += s.sessions;
  total.runs += s.runs;
  total.runs_solved += s.runs_solved;
  total.solved += s.solved;
  if (s.avg_solve_ms !== null) { dsum += s.avg_solve_ms * s.solved; dn += s.solved; }
  for (const [k, b] of Object.entries(s.by_instruction)) {
    const t = total.by_instruction[k] || (total.by_instruction[k] = { rounds: 0, tries: 0, ok: 0, rejected: 0, skip: 0, rerolled: 0 });
    for (const key of Object.keys(t)) t[key] += b[key];
  }
}
total.success_rate = total.runs ? Number((total.runs_solved / total.runs).toFixed(3)) : null;
if (dn) total.avg_solve_ms = Math.round(dsum / dn);

if (asJson) {
  console.log(JSON.stringify({ files: summaries, total }, null, 2));
  process.exit(0);
}

const pct = (n, of) => `${Math.round((n / of) * 100)}%`;
const line = (name, s) => {
  const avg = s.avg_solve_ms ? `${(s.avg_solve_ms / 1000).toFixed(1)}s` : '-';
  const sessions = s.sessions === s.runs ? '' : `, ${s.solved}/${s.sessions} sessions`;
  console.log(`${name}: ${s.runs_solved}/${s.runs} runs solved (${pct(s.runs_solved, s.runs || 1)})${sessions}, avg ${avg}`);
};
for (const s of summaries) line(s.file, s);
if (summaries.length > 1) line('TOTAL', total);

const pad = (s, n) => String(s).padEnd(n).slice(0, n);
const table = (byInstruction) => {
  console.log('');
  console.log(`${pad('instruction', 58)} ${pad('rounds', 7)} ${pad('tries', 6)} ${pad('ok', 4)} ${pad('rej', 4)} ${pad('skip', 5)} ${pad('reroll', 7)}`);
  for (const [instr, b] of Object.entries(byInstruction)) {
    console.log(`${pad(instr, 58)} ${pad(b.rounds, 7)} ${pad(b.tries, 6)} ${pad(b.ok, 4)} ${pad(b.rejected, 4)} ${pad(b.skip, 5)} ${pad(b.rerolled, 7)}`);
  }
};
for (const s of summaries) {
  if (summaries.length > 1) console.log(`\n# ${s.file}`);
  table(s.by_instruction);
}
if (summaries.length > 1) { console.log('\n# TOTAL'); table(total.by_instruction); }
