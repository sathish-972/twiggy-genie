// Keep original organizer prompts and expectations in a local-only worksheet.
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { summarize } from './score.mjs';

const raw = readFileSync('data/official/intents.json', 'utf8');
function load(label) {
  assert(/^[\w-]{1,48}$/.test(label));
  const data = JSON.parse(readFileSync('evals/results/' + label + '/results.json', 'utf8'));
  assert.equal(data.inputHash, createHash('sha256').update(raw).digest('hex'));
  assert.deepEqual(data.metrics, summarize(data.rows, data.model));
  assert.equal(new Set(data.rows.map((r) => r.id)).size, data.rows.length);
  return data.rows;
}
const [a = 'baseline', b = 'post-fix'] = process.argv.slice(2);
const before = load(a),
  after = load(b);
const out = [];
const observed = (row) =>
  row
    ? {
        success: row.success,
        completed: row.completed,
        unmet: row.unmet,
        violations: row.violations,
        eligible: row.eligible,
        turns: row.turns,
        final: row.final,
      }
    : null;
for (const item of JSON.parse(raw)) {
  const first = before.find((r) => r.id === item.id),
    last = after.find((r) => r.id === item.id);
  if (first?.success && last?.success) continue;
  out.push({ ...item, before: observed(first), after: observed(last) });
}
mkdirSync('evals/results/local', { recursive: true });
const filename = 'evals/results/local/' + a + '-vs-' + b + '.json';
writeFileSync(filename, JSON.stringify(out, null, 2) + '\n');
console.log('Verified source digest and both summaries. Local comparison:', filename);
for (const r of out) {
  const state = (s) => (!s ? 'unattempted' : s.success ? 'pass' : s.unmet.join(','));
  console.log(r.id, state(r.before), 'to', state(r.after));
}
