#!/usr/bin/env node
/*
 * Summarize a solver JSONL log: per-attempt outcomes, per-instruction success
 * rate, extractions that the widget accepted or rejected.
 *
 *   node scripts/report.js attempts.jsonl [--json]
 */

'use strict';

const fs = require('fs');

const file = process.argv[2];
const asJson = process.argv.includes('--json');
if (!file) { console.error('usage: report.js <log.jsonl> [--json]'); process.exit(2); }

const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
  try { return JSON.parse(l); } catch { return null; }
}).filter(Boolean);

const attempts = rows.filter((r) => r.attempt);
const summary = { file, attempts: attempts.length, solved: 0, durations: [], byInstruction: {} };

for (const row of attempts) {
  if (row.solved) { summary.solved += 1; summary.durations.push(row.duration_ms); }
  for (const round of row.rounds || []) {
    const key = round.instruction || '(none)';
    const bucket = summary.byInstruction[key] || (summary.byInstruction[key] = { rounds: 0, tries: 0, accepted: 0, rejected: 0, advanced: 0, skip_plans: 0 });
    bucket.rounds += 1;
    for (const t of round.tries || []) {
      bucket.tries += 1;
      if (t.action === 'skip') bucket.skip_plans += 1;
      if (t.result === 'accepted') bucket.accepted += 1;
      if (t.result === 'rejected') bucket.rejected += 1;
      if (t.result === 'advanced') bucket.advanced += 1;
    }
  }
}

const avg = summary.durations.length
  ? Math.round(summary.durations.reduce((a, b) => a + b, 0) / summary.durations.length) : null;
summary.success_rate = attempts.length ? Number((summary.solved / attempts.length).toFixed(3)) : null;
summary.avg_solve_ms = avg;

if (asJson) { console.log(JSON.stringify(summary, null, 2)); process.exit(0); }

console.log(`${file}`);
console.log(`attempts ${summary.attempts} · solved ${summary.solved} (${Math.round((summary.success_rate || 0) * 100)}%) · avg ${avg ? (avg / 1000).toFixed(1) + 's' : '-'}`);
console.log('');
const pad = (s, n) => String(s).padEnd(n).slice(0, n);
console.log(`${pad('instruction', 62)} ${pad('rounds', 7)} ${pad('tries', 6)} ${pad('ok', 4)} ${pad('rej', 4)} ${pad('skip', 5)}`);
for (const [instr, b] of Object.entries(summary.byInstruction)) {
  console.log(`${pad(instr, 62)} ${pad(b.rounds, 7)} ${pad(b.tries, 6)} ${pad(b.accepted, 4)} ${pad(b.rejected, 4)} ${pad(b.skip_plans, 5)}`);
}
