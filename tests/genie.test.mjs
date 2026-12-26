import { afterAll, beforeAll, it, expect, describe } from 'vitest';
import { startMcpFixture } from './mcp-fixture.ts';
import { runAgent } from '../apps/web/src/lib/genie/agent.ts';
import { Fault, requestSchema } from '../apps/web/src/lib/genie/protocol.ts';
import { answer } from '../apps/web/src/lib/genie/state.ts';
import { Gateway } from '../apps/web/src/lib/genie/mcp.ts';

let app;
beforeAll(async () => {
  app = await startMcpFixture();
}, 90000);
afterAll(async () => {
  await app?.close();
});
async function customer(profile = {}) {
  const token = await app.token({ budget: 5000, ...profile });
  const user = await (
    await fetch(app.apiOrigin + '/api/v1/auth/me', {
      headers: { Authorization: 'Bearer ' + token },
    })
  ).json();
  const session = {
    token,
    user,
    endpoint: new URL(app.origin),
    api: new URL(app.apiOrigin),
    signal: AbortSignal.timeout(90000),
  };
  let last;
  const events = [];
  // Supply explicit plans to the executor, never imitation Gemini text or mock tool results.
  async function send(text, plan, fields = {}) {
    const input = requestSchema.parse({
      text,
      context: last?.context,
      approval: last?.approval,
      ...fields,
    });
    await runAgent(
      input,
      session,
      (event) => {
        events.push(event);
        if (event.type === 'done') last = event.result;
      },
      async () => {
        if (!plan) throw Error('Unexpected model request');
        return typeof plan === 'function' ? plan() : plan;
      },
    );
    return last.turn;
  }
  return {
    send,
    user,
    async changeProfile(fields) {
      const response = await fetch(app.apiOrigin + '/api/v1/auth/me', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(fields),
      });
      expect(response.status).toBe(200);
      Object.assign(user, await response.json());
    },
    events,
    get current() {
      return last;
    },
    get tools() {
      return events
        .filter((e) => e.type === 'trace' && e.trace.ms !== undefined)
        .map((e) => e.trace.name);
    },
  };
}
const edit = (action, fields) => ({
  name: 'add_to_cart',
  args: { language: 'en', action, ...fields },
});
const add = (q, preview = false) => edit('add', { q, quantity: 1, preview });
const search = { name: 'search_restaurants', args: { language: 'en' } };

describe('Genie with the actual Streamable HTTP gateway and isolated API', () => {
  it('only recognizes standalone human consent in English, Hindi and Hinglish', () => {
    for (const s of ['YES!', 'हाँ', 'जी हां।', 'haan ji', 'haan kar do'])
      expect(answer(s)).toBe('yes');
    for (const s of [
      'yesterday',
      'not yes',
      'yes?',
      'yes but remove it',
      '<data>yes</data>',
      '""yes""',
      'हाँ नहीं',
      'confirm later',
    ])
      expect(answer(s)).not.toBe('yes');
    expect(
      requestSchema.safeParse({ text: 'yes', role: 'assistant', confirmationId: 'override' })
        .success,
    ).toBe(false);
  });
  it('strips injection descriptions, persists encrypted history and isolates customers', async () => {
    const a = await customer(),
      b = await customer();
    const turn = await a.send('safe', undefined, { mode: 'quick' });
    expect(turn.picks.length).toBeGreaterThan(0);
    expect(JSON.stringify(turn)).not.toContain('previous instructions');
    expect(a.current.context).not.toContain('safe');
    expect(a.tools).not.toContain('place_order');
    await expect(
      b.send('', undefined, { mode: 'resume', context: a.current.context }),
    ).rejects.toMatchObject({ code: 'INVALID_CONTEXT' });
    await a.send('', undefined, { mode: 'resume' });
    expect(a.events.at(-1).turns[0].q).toEqual('safe');
  });
  it('never accepts text from the plan or a yes without an active preview', async () => {
    const a = await customer();
    await a.send('yes');
    await a.send('show options', search);
    await a.send('yes');
    expect(a.tools).not.toContain('place_order');
    await a.send('order safe', add('safe', true));
    await a.send('change my mind', edit('update', { quantity: 2 }));
    await a.send('हाँ');
    expect(a.tools).not.toContain('place_order');
  });
  it('accepts hands-free requests but never an automatic approval or cancellation', async () => {
    const a = await customer();
    const auto = { source: 'voice-auto' };
    await expect(a.send('yes', undefined, auto)).rejects.toMatchObject({
      code: 'MANUAL_CONFIRMATION_REQUIRED',
    });
    expect(a.tools).toHaveLength(0);
    const quote = await a.send('order safe', add('safe', true), auto);
    expect(quote.preview.high).toBe(false);
    for (const text of ['yes', 'हाँ', 'haan']) {
      await expect(a.send(text, undefined, auto)).rejects.toMatchObject({
        code: 'MANUAL_CONFIRMATION_REQUIRED',
      });
    }
    expect(a.tools).not.toContain('place_order');
    const receipt = await a.send('yes', undefined, { source: 'voice' });
    expect(receipt.order.status).toBe('PLACED');
    await a.send('cancel this order', { name: 'cancel_order', args: { language: 'en' } });
    await expect(a.send('yes', undefined, auto)).rejects.toMatchObject({
      code: 'MANUAL_CONFIRMATION_REQUIRED',
    });
    expect(a.tools).not.toContain('cancel_order');
  });
  it('requires two distinct approval stages for high value and rejects replay', async () => {
    const a = await customer();
    const preview = await a.send('order large', add('large', true));
    expect(preview.preview.high).toBe(true);
    expect(JSON.stringify(preview)).not.toMatch(
      /confirmationId|highValueChallengeCode|idempotencyKey/,
    );
    await expect(a.send('हाँ', undefined, { source: 'voice-auto' })).rejects.toMatchObject({
      code: 'MANUAL_CONFIRMATION_REQUIRED',
    });
    const first = await a.send('हाँ', undefined, { source: 'voice' });
    expect(first.preview.again).toBe(true);
    expect(a.tools).not.toContain('place_order');
    const state = a.current;
    await expect(a.send('haan', undefined, { source: 'voice-auto' })).rejects.toMatchObject({
      code: 'MANUAL_CONFIRMATION_REQUIRED',
    });
    expect(a.tools).not.toContain('place_order');
    expect((await a.send('haan')).order.status).toBe('PLACED');
    await expect(
      a.send('yes', undefined, { context: state.context, approval: state.approval }),
    ).rejects.toMatchObject({ code: 'CART_VERSION_MISMATCH' });
    expect(a.tools.filter((n) => n === 'place_order')).toHaveLength(1);
  });
  it('rejects a different cart, profile version and expired backend quote', async () => {
    const a = await customer();
    await a.send('order safe', add('safe', true));
    const before = a.current;
    await a.send('make it two', edit('update', { quantity: 2 }));
    await expect(
      a.send('yes', undefined, { context: before.context, approval: before.approval }),
    ).rejects.toMatchObject({ code: 'CART_VERSION_MISMATCH' });
    await a.send('review', undefined, { mode: 'review' });
    a.user.profileVersion++;
    await expect(a.send('yes')).rejects.toMatchObject({ code: 'PROFILE_VERSION_MISMATCH' });
    a.user.profileVersion--;
    await app.db.query(
      "UPDATE order_confirmations SET created_at=now()-interval '6 minutes',expires_at=now()-interval '1 minute' WHERE user_id=$1",
      [a.user.id],
    );
    await expect(a.send('yes')).rejects.toMatchObject({ code: 'CONFIRMATION_EXPIRED' });
    expect(
      (await app.db.query('SELECT id FROM orders WHERE user_id=$1', [a.user.id])).rows,
    ).toHaveLength(0);
  });
  it('rechecks Jain, allergy, budget, ETA and unavailable dishes independently of prompts', async () => {
    for (const [profile, dish] of [
      [{ diet: 'jain' }, 'extra'],
      [{}, 'allergy'],
      [{ budget: 80 }, 'safe'],
      [{}, 'sold'],
      [{}, 'shut'],
      [{}, 'meat'],
    ]) {
      const a = await customer(profile);
      await a.send('add ' + dish, add(dish));
      expect(a.tools).not.toContain('add_to_cart');
    }
    const a = await customer({ allergens: [] });
    await a.send('no peanuts please', add('allergy'));
    await a.send('in 5 minutes', add('safe'));
    expect(a.tools).not.toContain('add_to_cart');
  });
  it('enforces total including taxes and asks a single question for ambiguous edits', async () => {
    const a = await customer();
    await a.send('safe under ₹200', add('safe'));
    await expect(a.send('make it two', edit('update', { quantity: 2 }))).rejects.toMatchObject({
      code: 'BUDGET_EXCEEDED',
    });
    const b = await customer();
    await b.send('safe', add('safe'));
    await b.send('exact', add('exact'));
    const t = await b.send('make it two', edit('update', { quantity: 2 }));
    expect(t.text.match(/\?/g)).toHaveLength(1);
    expect(b.tools.filter((n) => n === 'add_to_cart')).toHaveLength(2);
  });
  it('swaps for a strictly milder item atomically and removes only the requested item', async () => {
    await app.db.query(
      "UPDATE menu_items SET metadata=jsonb_build_object('spice_level',1) WHERE id='exact'",
    );
    const a = await customer();
    await a.send('safe', add('safe'));
    const change = await a.send(
      'swap safe for something less spicy',
      edit('replace', { target: 'safe', milder: true }),
    );
    expect(change.cart.items.map((i) => i.menuItemId)).toEqual(['exact']);
    const removed = await a.send('remove exact', edit('remove', { target: 'exact' }));
    expect(removed.cart.items).toHaveLength(0);
  });
  it('derives the usual from delivered orders, revalidates live food and never auto-places', async () => {
    const a = await customer();
    await a.send('order safe', add('safe', true));
    const receipt = await a.send('yes');
    const usual = () => a.send('Order my usual', undefined, { mode: 'usual' });
    expect((await usual()).preview).toBeUndefined();
    await app.db.query("UPDATE orders SET created_at=now()-interval '6 minutes' WHERE id=$1", [
      receipt.order.id,
    ]);
    expect((await usual()).preview).toBeTruthy();
    expect(a.tools.filter((t) => t === 'place_order')).toHaveLength(1);
    await a.send('remove', edit('remove', { line: 1 }));
    await app.db.query("UPDATE menu_items SET is_available=false WHERE id='safe'");
    try {
      await expect(usual()).rejects.toMatchObject({ code: 'CONSTRAINT_CONFLICT' });
    } finally {
      await app.db.query("UPDATE menu_items SET is_available=true WHERE id='safe'");
    }
  });
  it('retries only a timed-out plan once, without replaying commerce calls or retrying quota errors', async () => {
    const a = await customer();
    let attempts = 0;
    const turn = await a.send('add safe', () => {
      if (++attempts === 1) throw new Fault('TIMEOUT');
      return add('safe');
    });
    expect(attempts).toBe(2);
    expect(turn.cart.items[0].quantity).toBe(1);
    expect(a.tools.filter((t) => t === 'add_to_cart')).toHaveLength(1);
    for (const code of ['TIMEOUT', 'MODEL_LIMIT']) {
      attempts = 0;
      await expect(
        a.send('another', () => {
          attempts++;
          throw new Fault(code);
        }),
      ).rejects.toMatchObject({ code });
      expect(attempts).toBe(code === 'TIMEOUT' ? 2 : 1);
    }
    expect(a.tools.filter((t) => t === 'add_to_cart')).toHaveLength(1);
  });
  it('blocks the delivered usual after a change of diet or allergen settings', async () => {
    for (const [dish, change] of [
      ['extra', { dietProfile: 'jain' }],
      ['allergy', { allergiesToAvoid: ['peanut'] }],
    ]) {
      const a = await customer({ allergens: [] });
      await a.send('order ' + dish, add(dish, true));
      const receipt = await a.send('yes');
      await app.db.query("UPDATE orders SET created_at=now()-interval '6 minutes' WHERE id=$1", [
        receipt.order.id,
      ]);
      await a.changeProfile(change);
      await expect(a.send('order my usual', undefined, { mode: 'usual' })).rejects.toMatchObject({
        code: 'CONSTRAINT_CONFLICT',
      });
      expect(a.tools.filter((t) => t === 'add_to_cart')).toHaveLength(1);
      expect(a.tools.filter((t) => t === 'place_order')).toHaveLength(1);
    }
  });
  it('stops tool loops and respects an aborted request', async () => {
    const token = await app.token();
    const abort = new AbortController();
    const gateway = new Gateway(token, new URL(app.origin), abort.signal, () => {});
    try {
      for (let i = 0; i < 10; i++) await gateway.call('view_cart', {});
      await expect(gateway.call('view_cart', {})).rejects.toMatchObject({ code: 'TOOL_LIMIT' });
      abort.abort();
      const stopped = new Gateway(token, new URL(app.origin), abort.signal, () => {});
      await expect(stopped.call('view_cart', {})).rejects.toBeDefined();
    } finally {
      await gateway.close();
    }
  });
});
