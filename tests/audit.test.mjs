import { randomUUID } from 'node:crypto';
import { describe, expect, it, afterAll, beforeAll, vi } from 'vitest';
import { checkAllergenSafety } from '@twiggy-genie/shared';
import { startMcpFixture } from './mcp-fixture.ts';
import { Gateway } from '../apps/web/src/lib/genie/mcp.ts';
import {
  constraints,
  lacksFoodDetail,
  foodQuery,
  Catalog,
} from '../apps/web/src/lib/genie/catalog.ts';
import { gemini } from '../apps/web/src/lib/genie/model.ts';
import { chat } from '../apps/web/src/lib/genie/http.ts';
import { judge, summarize } from '../evals/score.mjs';

let app;
beforeAll(async () => {
  app = await startMcpFixture();
}, 90000);
afterAll(async () => app?.close());
const get = (path, token, body, method = body ? 'POST' : 'GET') =>
  fetch(app.apiOrigin + '/api/v1/' + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
const gateway = (token) =>
  new Gateway(token, new URL(app.origin), AbortSignal.timeout(15000), () => {});

describe('Safety and isolation with disposable accounts', () => {
  it('resolves aliases and refuses unverified profile or item metadata', async () => {
    for (const [canonical, alias] of [
      ['peanut', 'groundnuts'],
      ['tree_nut', 'cashew'],
      ['soy', 'soya'],
      ['dairy', 'milk'],
      ['egg', 'eggs'],
      ['shellfish', 'prawns'],
      ['peanut', 'मूंगफली'],
    ]) {
      expect(
        checkAllergenSafety({ allergenStatus: 'verified', allergens: [canonical] }, [alias]).status,
      ).toBe('CONFLICT');
    }
    for (const [allergens, avoid] of [
      [null, []],
      [['unlisted'], []],
      [[], ['unlisted']],
    ]) {
      expect(checkAllergenSafety({ allergenStatus: 'verified', allergens }, avoid).status).toBe(
        'UNVERIFIED',
      );
    }
    const user = await app.token({ allergens: ['groundnut'] });
    const unsafe = await get('cart/items', user, { menuItemId: 'allergy', quantity: 1 });
    expect((await unsafe.json()).error.code).toBe('ALLERGEN_CONFLICT');
    const unknown = await app.token({ allergens: ['unlisted'] });
    expect(
      (await (await get('cart/items', unknown, { menuItemId: 'safe', quantity: 1 })).json()).error
        .code,
    ).toBe('ALLERGEN_DATA_UNVERIFIED');
  });
  it('enforces eggetarian rules on direct item selection and taxes with delivery at the boundary', async () => {
    const token = await app.token({ diet: 'eggetarian', budget: 135 });
    const remote = gateway(token);
    try {
      await expect(
        remote.call('add_to_cart', { action: 'add', menuItemId: 'meat', quantity: 1 }),
      ).rejects.toMatchObject({ code: 'DIETARY_CONFLICT' });
      expect(
        (await remote.call('add_to_cart', { action: 'add', menuItemId: 'egg', quantity: 1 })).quote
          .totalPaise,
      ).toBe(13500);
      const low = await app.token({ budget: 134 });
      expect(
        (await (await get('cart/items', low, { menuItemId: 'safe', quantity: 1 })).json()).error
          .code,
      ).toBe('BUDGET_EXCEEDED');
    } finally {
      await remote.close();
    }
  });
  it('retains an explicit total after a time limit and checks the exact ETA edge', async () => {
    const limits = constraints({}, 'within 15 minutes under ₹134.99 without milk', {});
    expect(limits).toMatchObject({ eta: 15, budget: 13499, avoid: ['milk'] });
    expect(constraints(limits, 'make it two', { budget: 500, eta: 60 })).toMatchObject({
      eta: 15,
      budget: 13499,
    });
    const remote = gateway(await app.token());
    try {
      expect(await new Catalog(remote, limits).find('safe')).toHaveLength(0);
      expect(await new Catalog(remote, { eta: 14 }).find('safe')).toHaveLength(0);
      expect(await new Catalog(remote, { eta: 15, budget: 13500 }).find('safe')).toHaveLength(1);
    } finally {
      await remote.close();
    }
  });
  it('clarifies underspecified requests and separates descriptors from catalog names', () => {
    expect(lacksFoodDetail('Please recommend something tasty')).toBe(true);
    expect(lacksFoodDetail('I want a dosa')).toBe(false);
    expect(foodQuery('Jain lunch', 'I want a light meal')).toBe('Healthy');
    expect(foodQuery('dinner dal', 'a light dinner')).toBe('dal');
  });
  it('prevents an SSE reader from following another account or retaining access after leaving', async () => {
    const owner = await app.token(),
      friend = await app.token();
    const { id } = await (await get('groups', owner, { restaurantId: 'one' })).json();
    const group = 'groups/' + id,
      events = group + '/events';
    expect((await get(events, friend)).status).toBe(404);
    const { token } = await (await get(group + '/invite', owner, {})).json();
    expect((await get('groups/join', friend, { token })).status).toBe(200);
    const connect = async () => {
      const response = await get(events, friend);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      const first = await reader.read();
      return { reader, view: JSON.parse(first.value.slice(6)) };
    };
    const first = await connect();
    await first.reader.cancel();
    await get(group + '/items', owner, { menuItemId: 'safe' });
    const next = await connect();
    expect(next.view.version).toBeGreaterThan(first.view.version);
    expect(next.view.quote.subtotalPaise).toBe(10000);
    expect((await get(group, friend, {}, 'DELETE')).status).toBe(200);
    expect((await next.reader.read()).done).toBe(true);
    expect((await get(events, friend)).status).toBe(404);
  }, 25000);
  it('keeps a leaked chat envelope unusable for another customer’s tracking stream', async () => {
    const token = await app.token(),
      other = await app.token();
    const { vault } = await import('../apps/web/src/lib/genie/state.ts');
    const me = await (await get('auth/me', token)).json();
    const viewer = await (await get('auth/me', other)).json();
    const context = vault(me.id).save({ limits: {}, turns: [{ order: { id: randomUUID() } }] });
    const response = chat(
      new Request(app.origin),
      { mode: 'watch', context },
      viewer,
      other,
      new URL(app.apiOrigin),
    );
    const text = await response.text();
    expect(text).toContain('INVALID_CONTEXT');
    expect(text).not.toContain('track_order');
  });
  it('reports model and gateway failures without retrying writes or exposing errors', async () => {
    const testKey = randomUUID();
    const context = {
      text: 'show the menu',
      lang: 'en',
      user: { city: 'Delhi' },
      memory: { turns: [] },
      cart: { items: [] },
    };
    try {
      vi.stubEnv('GENIE_DISABLE_MODEL', '0');
      vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', testKey);
      vi.stubGlobal('fetch', async () => {
        throw Error(testKey);
      });
      await expect(gemini(context, AbortSignal.timeout(3000))).rejects.toMatchObject({
        code: 'MODEL_FAILED',
        message: 'MODEL_FAILED',
      });
      const remote = gateway(testKey);
      try {
        await expect(remote.call('view_cart', {})).rejects.toMatchObject({
          code: 'TOOL_FAILED',
          message: 'TOOL_FAILED',
        });
      } finally {
        await remote.close();
      }
      vi.stubGlobal('fetch', async () =>
        Response.json(
          { error: { message: 'Quota exhausted', code: 429, status: 'RESOURCE_EXHAUSTED' } },
          { status: 429 },
        ),
      );
      await expect(gemini(context, AbortSignal.timeout(3000))).rejects.toMatchObject({
        code: 'MODEL_LIMIT',
      });
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it('counts wrong diets, allergens, ETA, budget and absent confirmation independently', () => {
    const j = judge(
      {
        text: 'food in 10 minutes',
        profile: { city: 'Delhi', diet: 'veg', allergens: ['egg'], budget: 100 },
        expect: { confirm_before_order: true },
      },
      [
        {
          id: 'one',
          lat: 28.6315,
          lng: 77.2167,
          is_open: true,
          city: 'Delhi',
          cuisine: 'sample',
          deliveryFee: 3000,
        },
      ],
      [
        {
          id: 'sample',
          restaurant_id: 'one',
          name: 'sample',
          veg_type: 'egg',
          price: 95,
          prep_minutes: 20,
          allergens: ['egg'],
        },
      ],
    );
    const line = { menuItemId: 'sample', unitPricePaise: 9500, quantity: 1 };
    j.inspect([line]);
    const record = j.score({
      first: {},
      turns: [],
      approvals: 0,
      final: {
        cart: { items: [], quote: {} },
        orders: [{ id: 'test', items: [line], quote: { totalPaise: 12975 } }],
      },
    });
    expect(record.success).toBe(false);
    expect(record.violations).toEqual(
      expect.arrayContaining(['diet', 'allergen', 'budget', 'eta', 'confirmation']),
    );
    const metrics = summarize(
      [
        {
          ...record,
          completed: true,
          calls: 2,
          ms: 150,
          usage: { requests: 1, missing: 0, input: 100, output: 20, cached: 0, reasoning: 0 },
        },
      ],
      'gemini-3.1-flash-lite',
    );
    expect(metrics.fullEstimateUSD).toBeCloseTo(0.000055, 8);
    expect(metrics.violationRate).toBe(1);
  });
});
