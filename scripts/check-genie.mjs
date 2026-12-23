import { startMcpFixture } from '../tests/mcp-fixture.ts';
import { webEnv } from './web-env.mjs';
import { runAgent } from '../apps/web/src/lib/genie/agent.ts';
import { requestSchema, Fault } from '../apps/web/src/lib/genie/protocol.ts';

const env = webEnv();
for (const k of ['GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_MODEL', 'GENIE_STATE_SECRET'])
  if (env[k]) process.env[k] = env[k];
if (!env.GOOGLE_GENERATIVE_AI_API_KEY) throw new Error('Server-side Gemini configuration required.');
const app = await startMcpFixture(true);
let number = 0;
let started = performance.now();
let traces = [];
try {
  const token = await app.token({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 1500 });
  const user = await (
    await fetch(app.apiOrigin + '/api/v1/auth/me', { headers: { Authorization: 'Bearer ' + token } })
  ).json();
  let state = {};
  async function send(text, check, source = 'typed') {
    number++;
    started = performance.now();
    let result;
    let deltas = 0;
    traces = [];
    await runAgent(
      requestSchema.parse({ text, source, context: state.context, approval: state.approval }),
      {
        token,
        user,
        endpoint: new URL(app.origin),
        api: new URL(app.apiOrigin),
        signal: AbortSignal.timeout(45000),
      },
      (e) => {
        if (e.type === 'trace' && e.trace.ms != null) traces.push(e.trace.name);
        if (e.type === 'text') deltas++;
        if (e.type === 'done') result = e.result;
      },
    );
    if (!result) throw new Error('No turn');
    const t = result.turn;
    const passed = check(t, traces);
    console.log({
      turn: number,
      elapsedMs: Math.round(performance.now() - started),
      tools: traces,
      language: t.language,
      streamedChunks: deltas,
      options: t.picks?.length,
      quantity: t.cart?.items[0]?.quantity,
      preview: !!t.preview,
      status: t.order?.status,
      passed,
    });
    if (!passed) throw new Fault('UNEXPECTED_TURN');
    state = result;
  }
  await send(
    'Please recommend Chinese dishes under 1000 rupees in 60 minutes, vegetarian, no peanuts.',
    (t) =>
      t.picks?.length > 0 &&
      t.picks.every((d) => d.etaMin <= 60 && d.dietType === 'veg' && !d.allergens.includes('peanut')),
  );
  await send('Pehla option cart mein daal do', (t) => t.cart?.items[0]?.quantity === 1);
  await send('Make it two', (t) => t.cart?.items[0]?.quantity === 2);
  await send('मुझे ऑर्डर की समीक्षा दिखाओ', (t) => !!t.preview && !t.order);
  await send('हाँ', (t) => t.order?.status === 'PLACED', 'voice');
  await send('Where is my order?', (t, calls) => !!t.order && calls.includes('track_order'));
  await send('Cancel that order please', (t) => !!t.order?.cancelPrompt);
  await send('haan', (t) => t.order?.status === 'CANCELLED');
} catch (e) {
  console.error('Live Genie check stopped', {
    code: e instanceof Fault ? e.code : e.name,
    turn: number,
    elapsedMs: Math.round(performance.now() - started),
    tools: traces,
  });
  process.exitCode = 1;
} finally {
  await app.close();
}
