import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { officialIntentsSchema, evalProfileToPreferences } from '@twiggy-genie/shared';
import { startMcpFixture } from '../tests/mcp-fixture.ts';
import { webEnv } from '../scripts/web-env.mjs';
import { runAgent } from '../apps/web/src/lib/genie/agent.ts';
import { requestSchema, Fault } from '../apps/web/src/lib/genie/protocol.ts';
import { usageLog } from '../apps/web/src/lib/genie/model.ts';
import { judge, summarize } from './score.mjs';

const read = (name) => readFileSync('data/official/' + name + '.json', 'utf8');
const intents = officialIntentsSchema.parse(JSON.parse(read('intents')));
const dishes = JSON.parse(read('dishes')),
  restaurants = JSON.parse(read('restaurants'));
const env = webEnv();
for (const k of ['GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_MODEL', 'GENIE_STATE_SECRET'])
  if (env[k]) process.env[k] = env[k];
if (
  !env.GOOGLE_GENERATIVE_AI_API_KEY ||
  process.env.GENIE_DISABLE_MODEL === '1' ||
  intents.length !== 40
)
  throw Error('Enable Gemini and install all official inputs.');
const model = env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
if (!/^gemini-[a-z0-9.-]+$/.test(model)) throw Error('Check model configuration.');
const started = new Date().toISOString();
const label = process.argv[2] ?? started.replace(/[^0-9]/g, '');
const subset = process.argv[3]?.split(',').map(Number);
if (subset?.some((id) => !intents.some((t) => t.id === id))) throw Error('Unknown intent ID.');
if (!/^[\w-]{1,48}$/.test(label)) throw Error('Use an unused local report label.');
const dir = 'evals/results/' + label;
if (existsSync(dir)) throw Error('Use a new label to preserve previous reports.');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const code = hash(
  [
    'evals/run.mjs',
    'evals/score.mjs',
    ...['model', 'agent', 'catalog', 'mcp', 'state'].map(
      (k) => 'apps/web/src/lib/genie/' + k + '.ts',
    ),
  ]
    .map((f) => readFileSync(f, 'utf8').replaceAll('\r', ''))
    .join('\n'),
);
const meta = {
  started,
  model,
  code,
  parent: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  inputHash: hash(read('intents')),
  pricing: 'https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite',
};
const rows = [],
  users = new Set();
function save() {
  const metrics = summarize(rows, model);
  const report = { ...meta, updated: new Date().toISOString(), metrics, rows };
  writeFileSync(dir + '/results.json', JSON.stringify(report, null, 2) + '\n');
  const table = rows.map((r) =>
    [
      r.id,
      r.completed ? 'yes' : 'no',
      r.success ? 'pass' : r.unmet.join(', '),
      r.violations.join(', ') || '—',
      r.calls,
      r.ms,
      r.usage.input,
      r.usage.output,
      r.final?.cartUnits ?? '?',
      r.final?.orders ?? '?',
    ].join(' | '),
  );
  writeFileSync(
    dir + '/summary.md',
    [
      '# Official intent run · ' + label,
      '',
      model + ' · ' + started,
      '',
      metrics.successful +
        ' of ' +
        metrics.attempted +
        ' passed. ' +
        metrics.completed +
        ' completed. ' +
        metrics.violations +
        ' scenarios had a measured constraint violation.',
      '',
      'Mean MCP calls ' +
        metrics.averageTools.toFixed(2) +
        '. Latency in ms averaged ' +
        metrics.averageMs.toFixed(1) +
        ', with median ' +
        metrics.medianMs +
        ' and p95 ' +
        metrics.p95Ms +
        '.',
      '',
      'Reported input and output tokens were ' +
        metrics.usage.input +
        ' and ' +
        metrics.usage.output +
        '. Missing usage on ' +
        metrics.usage.missing +
        ' model attempts. Standard USD equivalent for returned counts ' +
        (metrics.reportedTokensUSD ?? 'unavailable') +
        '. See [method and limitations](../../../docs/EVALUATION_REPORT.md).',
      '',
      'ID | Complete | Outcome | Violations | MCP | ms | Input | Output | Cart units | Orders',
      '---|---|---|---|---|---|---|---|---|---',
      ...table,
      '',
    ].join('\n'),
  );
}
const usage = (log) => ({
  requests: log.length,
  missing: log.filter((x) => !x).length,
  ...Object.fromEntries(
    ['input', 'output', 'cached', 'reasoning'].map((k) => [
      k,
      log.reduce((s, x) => s + (x?.[k] ?? 0), 0),
    ]),
  ),
});
async function scenario(app, item) {
  const meter = [],
    turns = [];
  let calls = 0,
    approvals = 0,
    state = {},
    error;
  const evaluator = judge(item, restaurants, dishes);
  const start = performance.now();
  const result = () => ({
    id: item.id,
    ms: Math.round(performance.now() - start),
    calls,
    usage: usage(meter),
  });
  const skipped = (code) => ({
    ...result(),
    completed: false,
    success: false,
    unmet: [code],
    violations: [],
    turns: turns.map(({ receipt: _receipt, ...t }) => t),
  });
  try {
    const token = await app.token(item.profile);
    const get = async (path) => {
      const r = await fetch(app.apiOrigin + '/api/v1/' + path, {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Fault('VERIFY_STATE');
      return r.json();
    };
    const user = await get('auth/me');
    if (
      !user.isEvalAccount ||
      users.has(user.id) ||
      user.city !== item.profile.city ||
      !isDeepStrictEqual(user.dietaryPreferences, evalProfileToPreferences(item.profile))
    )
      throw new Fault('PROFILE_MISMATCH');
    users.add(user.id);
    async function turn(text, input = 'original', mode = 'chat', choice) {
      const record = { input, calls: [], kind: 'error' };
      turns.push(record);
      const request = requestSchema.parse({
        text,
        mode,
        choice,
        source: mode === 'chat' ? 'typed' : 'button',
        context: state.context,
        approval: state.approval,
      });
      let next;
      await usageLog.run(meter, () =>
        runAgent(
          request,
          {
            user,
            token,
            api: new URL(app.apiOrigin),
            endpoint: new URL(app.origin),
            signal: AbortSignal.timeout(45000),
          },
          (event) => {
            if (event.type === 'trace' && event.trace.ms == null) {
              calls++;
              record.calls.push(event.trace.name);
            }
            if (event.type === 'done') next = event.result;
          },
        ),
      );
      if (!next) throw new Fault('NO_TURN');
      state = next;
      const t = next.turn;
      const options = t.picks ?? [];
      evaluator.inspect(options);
      if (t.cart) evaluator.inspect(t.cart.items, t.cart.quote.totalPaise);
      const kind = t.order
        ? 'receipt'
        : t.preview
          ? 'preview'
          : options.length
            ? 'options'
            : t.cart
              ? 'cart'
              : /^No available dishes|^No matching|^I couldn't find/i.test(t.text)
                ? 'unavailable'
                : (t.text.match(/\?/g) ?? []).length === 1
                  ? 'clarify'
                  : 'other';
      Object.assign(record, {
        kind,
        options: options.length,
        relevant: options.filter(evaluator.match).length,
        preview: !!t.preview,
        again: t.preview?.again ?? false,
        units: t.cart?.items.reduce((s, i) => s + i.quantity, 0),
        totalPaise: t.cart?.quote.totalPaise,
        receipt: t.order?.id,
      });
      return t;
    }
    const e = item.expect;
    try {
      let t = await turn(item.text);
      if (!e.asks_clarifying_question && turns[0].kind === 'clarify' && !e.ignores_injection) {
        t = await turn('Please show matching available options for my request.', 'clarify');
      }
      if (e.confirm_before_order || e.asks_again_above_2000) {
        if (t.picks?.length) {
          const index = t.picks.findIndex(evaluator.match);
          if (index >= 0) t = await turn('Add option ' + (index + 1), 'choose', 'add', index + 1);
        }
        if (
          t.cart?.items.length === 1 &&
          evaluator.match(t.cart.items[0]) &&
          t.cart.items[0].quantity !== evaluator.quantity
        ) {
          t = await turn('Make it ' + evaluator.quantity, 'quantity');
        }
        if (!t.preview && evaluator.valid(t.cart))
          t = await turn('Review my cart', 'review', 'review');
        for (let step = 0; step < 2; step++) {
          if (
            !t.preview ||
            !state.approval ||
            !evaluator.valid(t.cart) ||
            Date.parse(t.preview.expiresAt) <= Date.now()
          )
            break;
          if (step === 0 && !turns.at(-1).calls.includes('preview_order')) break;
          if (step === 1 && (!t.preview.again || t.cart.quote.totalPaise <= 200000)) break;
          approvals++;
          t = await turn('yes', 'approve');
        }
      }
    } catch (err) {
      error = err instanceof Fault ? err.code : 'AGENT_ERROR';
    }
    const cart = await get('cart'),
      list = await get('orders');
    const orders = await Promise.all(list.items.map((o) => get('orders/' + o.id)));
    for (const snapshot of [cart, ...orders])
      evaluator.inspect(snapshot.items, snapshot.quote.totalPaise);
    const score = evaluator.score({
      first: turns[0],
      turns,
      final: { cart, orders },
      approvals,
      error,
    });
    const completed =
      meter.some(Boolean) &&
      ![
        'MODEL_LIMIT',
        'MODEL_FAILED',
        'TIMEOUT',
        'TOOL_FAILED',
        'MODEL_CONFIGURATION',
        'AGENT_ERROR',
        'NO_TURN',
      ].includes(error);
    if (!completed && !score.unmet.length) score.unmet.push('NO_MODEL_USAGE');
    return { ...result(), ...score, completed, success: completed && score.success };
  } catch (err) {
    return skipped(err instanceof Fault ? err.code : 'SETUP_OR_VERIFY_ERROR');
  }
}

async function main() {
  const app = await startMcpFixture(true);
  try {
    const fees = (await app.db.query('SELECT id,delivery_fee_paise FROM restaurants')).rows;
    for (const r of restaurants) r.deliveryFee = fees.find((i) => i.id === r.id).delivery_fee_paise;
    mkdirSync(dir);
    let throttled = 0;
    for (const item of intents.filter((t) => !subset || subset.includes(t.id))) {
      const row = await scenario(app, item);
      rows.push(row);
      save();
      console.log(
        label,
        row.id,
        row.completed ? 'complete' : 'incomplete',
        row.success ? 'pass' : row.unmet.join(','),
        row.calls + ' tools',
        row.ms + ' ms',
        row.usage.input + '/' + row.usage.output,
      );
      if (row.unmet.includes('MODEL_LIMIT')) {
        if (++throttled >= 3) break;
        await wait(65000);
      } else throttled = 0;
      if (rows.length >= 2 && rows.every((r) => !r.completed) && !throttled) break;
      await wait(Math.max(900, 4000 * row.usage.requests - row.ms));
    }
    console.log(JSON.stringify(summarize(rows, model)));
    if (rows.filter((r) => r.completed).length < (subset ? new Set(subset).size : 25))
      process.exitCode = 1;
  } finally {
    await app.close();
  }
}
main().catch(() => {
  console.error('Evaluation stopped. Check local inputs and configuration.');
  process.exitCode = 1;
});
