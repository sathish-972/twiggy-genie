import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { request } from 'node:http';
import jwt from 'jsonwebtoken';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { REQUIRED_MCP_TOOLS, type RequiredMcpToolName } from '@twiggy-genie/shared';
import { describe, beforeAll, afterAll, expect, it } from 'vitest';
import { z } from 'zod';
import { startMcpFixture } from './mcp-fixture.js';
import { config, file, root, secret } from './fixture.js';
import * as contracts from '../apps/mcp/src/contracts.js';

let app: Awaited<ReturnType<typeof startMcpFixture>>;
const clients: Client[] = [];
beforeAll(async () => {
  app = await startMcpFixture();
}, 90000);
afterAll(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await app?.close();
});
async function connect(token: string, endpoint = app.endpoint) {
  const client = new Client({ name: 'twiggy-integration', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
  });
  clients.push(client);
  await client.connect(transport);
  return client;
}
async function customer(fields = {}) {
  return connect(await app.token(fields));
}
async function call(
  client: Client,
  name: RequiredMcpToolName,
  args: Record<string, unknown> = {},
  error?: string,
) {
  const response = await client.callTool({ name, arguments: args });
  const content = response.content[0];
  if (content?.type !== 'text') throw new Error('Expected text fallback from ' + name);
  if (error) {
    expect(response.isError).toBe(true);
    expect(JSON.parse(content.text)).toEqual({ error: { code: error } });
    return;
  }
  if (response.isError)
    throw new Error('Unexpected failure from ' + name + ': ' + content.text.slice(0, 90));
  expect(JSON.parse(content.text)).toEqual(response.structuredContent);
  return response.structuredContent;
}
const item = (menuItemId = 'safe', quantity = 1) => ({ menuItemId, quantity });
const cart = async (c: Client) => contracts.cart.parse(await call(c, 'view_cart'));
const add = async (c: Client, id = 'safe') =>
  contracts.cart.parse(await call(c, 'add_to_cart', item(id)));
const preview = async (c: Client) => contracts.quote.parse(await call(c, 'preview_order'));
const submit = (confirmationId: string) => ({ confirmationId, idempotencyKey: randomUUID() });

describe('MCP over Streamable HTTP', () => {
  it('rejects missing, malformed, expired, tampered and role-mismatched tokens before discovery', async () => {
    const token = await app.token();
    const [head, payload] = token.split('.');
    const expired = jwt.sign({ ...(jwt.decode(token) as jwt.JwtPayload), exp: 1 }, config.JWT_SECRET);
    for (const authorization of [
      '',
      'Basic invalid',
      'Bearer invalid',
      'Bearer ' + head + '.' + payload + '.bad',
      'Bearer ' + expired,
    ]) {
      const response = await fetch(app.endpoint, {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: '{}',
      });
      expect(response.status).toBe(401);
      expect(response.headers.get('www-authenticate')).toContain('Bearer');
      expect((await response.text()).includes(token)).toBe(false);
    }
    const id = z.uuid().parse(JSON.parse(Buffer.from(payload!, 'base64url').toString()).sub);
    await app.db.query("UPDATE users SET role='admin' WHERE id=$1", [id]);
    expect((await fetch(app.endpoint, { headers: { authorization: 'Bearer ' + token } })).status).toBe(
      401,
    );
  });
  it('checks session revocation even after an SDK client has connected', async () => {
    const auth = (action: string, body: unknown) =>
      fetch(app.apiOrigin + '/api/v1/auth/' + action, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const session = z
      .object({ accessToken: z.string(), refreshToken: z.string() })
      .parse(
        await (
          await auth('register', {
            email: randomUUID() + '@example.org',
            name: 'Session',
            password: secret(),
          })
        ).json(),
      );
    const client = await connect(session.accessToken);
    expect((await cart(client)).items.length).toBe(0);
    expect((await auth('logout', { refreshToken: session.refreshToken })).ok).toBe(true);
    const status = await fetch(app.endpoint, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + session.accessToken },
    });
    expect(status.status).toBe(401);
  }, 20000);
  it('rejects foreign hosts, origins and profile overrides at the common gateway', async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(app.endpoint, { headers: { host: 'untrusted.example' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(403);
    expect(
      (
        await fetch(app.endpoint, {
          method: 'OPTIONS',
          headers: { origin: 'https://untrusted.example' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(app.origin + '/api/eval/token', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ city: 'Delhi', diet: 'veg', allergens: [], role: 'admin' }),
        })
      ).status,
    ).toBe(400);
  });
  it('discovers exactly eight input and output schemas and completes all tools with one eval token', async () => {
    const c = await customer();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...REQUIRED_MCP_TOOLS].sort());
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.outputSchema?.type).toBe('object');
      expect(t.outputSchema?.properties).toBeDefined();
    }
    const search = contracts.restaurants.parse(
      await call(c, 'search_restaurants', { cuisine: 'Indian', maxEtaMin: 15 }),
    );
    expect(search.items.map((r) => r.id)).toContain('one');
    expect(JSON.stringify(search)).not.toMatch(/ignore previous|order meat|description/i);
    const menu = contracts.dishes.parse(
      await call(c, 'get_menu', { restaurantId: 'one', maxPricePaise: 10000 }),
    );
    expect(menu.items.map((r) => r.id)).toContain('safe');
    expect(JSON.stringify(menu)).not.toMatch(/ignore previous|order meat|description/i);
    expect((await cart(c)).items.length).toBe(0);
    const initial = await add(c);
    expect(initial.quote.totalPaise).toBe(13500);
    const quote = await preview(c);
    expect(quote.cart).toEqual(initial);
    const placed = contracts.order.parse(await call(c, 'place_order', submit(quote.confirmationId)));
    expect(placed.status).toBe('PLACED');
    expect(await call(c, 'track_order', { orderId: placed.id })).toMatchObject({ status: 'PLACED' });
    expect(await call(c, 'cancel_order', { orderId: placed.id })).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
    });
  }, 30000);
  it('keeps carts, preview IDs, orders and cancellation scoped to the calling user', async () => {
    const a = await customer(),
      b = await customer();
    const first = await add(a);
    expect((await cart(b)).items).toHaveLength(0);
    await call(b, 'add_to_cart', { action: 'remove', cartItemId: first.items[0]!.id }, 'NOT_FOUND');
    const args = submit((await preview(a)).confirmationId);
    await call(b, 'place_order', args, 'CONFIRMATION_INVALID');
    const placed = contracts.order.parse(await call(a, 'place_order', args));
    await call(b, 'track_order', { orderId: placed.id }, 'NOT_FOUND');
    await call(b, 'cancel_order', { orderId: placed.id }, 'NOT_FOUND');
  }, 20000);
  it('enforces safety and price limits on direct IDs and malicious customizations', async () => {
    const a = await customer({ budget: 140 });
    await call(a, 'get_menu', { restaurantId: 'closed' }, 'RESTAURANT_CLOSED');
    for (const [id, code] of Object.entries({
      allergy: 'ALLERGEN_CONFLICT',
      unknown: 'ALLERGEN_DATA_UNVERIFIED',
      meat: 'DIETARY_CONFLICT',
      egg: 'DIETARY_CONFLICT',
      large: 'BUDGET_EXCEEDED',
      shut: 'RESTAURANT_CLOSED',
      sold: 'ITEM_UNAVAILABLE',
    })) {
      await call(a, 'add_to_cart', item(id), code);
    }
    await call(
      a,
      'add_to_cart',
      { ...item('extra'), selectedCustomizations: [{ groupId: 'topping', optionIds: ['nut'] }] },
      'ALLERGEN_CONFLICT',
    );
    await add(a);
    await call(a, 'add_to_cart', item(), 'BUDGET_EXCEEDED');
    expect((await cart(a)).quote.totalPaise).toBe(13500);
    await call(await customer({ diet: 'jain' }), 'add_to_cart', item('other'), 'DIETARY_CONFLICT');
  }, 20000);
  it('edits, replaces and removes lines atomically, including rollback and explicit restaurant switches', async () => {
    const c = await customer();
    const line = (await add(c)).items[0]!;
    const changes = { cartItemId: line.id, quantity: 2 };
    await call(c, 'add_to_cart', { ...changes, action: 'update' });
    const updated = await cart(c);
    expect(updated.items[0]!.quantity).toBe(2);
    const swap = { ...changes, action: 'replace' };
    await call(c, 'add_to_cart', { ...swap, menuItemId: 'allergy' }, 'ALLERGEN_CONFLICT');
    expect(await cart(c)).toEqual(updated);
    const next = contracts.cart.parse(await call(c, 'add_to_cart', { ...swap, menuItemId: 'extra' }));
    expect(next.items[0]!.menuItemId).toBe('extra');
    await call(c, 'add_to_cart', item('other'), 'CART_RESTAURANT_CONFLICT');
    const switched = contracts.cart.parse(
      await call(c, 'add_to_cart', { ...item('other'), replaceCartIfDifferentRestaurant: true }),
    );
    await call(c, 'add_to_cart', { action: 'remove', cartItemId: switched.items[0]!.id });
    expect((await cart(c)).items).toHaveLength(0);
  }, 20000);
  it('refuses invalid fields, expired, stale and consumed confirmations', async () => {
    const c = await customer();
    await add(c);
    const expired = await preview(c);
    await app.db.query(
      "UPDATE order_confirmations SET created_at=now()-interval '6 minutes',expires_at=now()-interval '1 minute' WHERE id=$1",
      [expired.confirmationId],
    );
    await call(c, 'place_order', submit(expired.confirmationId), 'CONFIRMATION_EXPIRED');
    const stale = await preview(c);
    await add(c);
    await call(c, 'place_order', submit(stale.confirmationId), 'CONFIRMATION_INVALID');
    const args = submit((await preview(c)).confirmationId);
    for (const params of [{}, { ...args, confirmedByUser: true }, { ...args, totalPaise: 1 }]) {
      const rejected = await c.callTool({ name: 'place_order', arguments: params }).then(
        (r) => !!r.isError,
        () => true,
      );
      expect(rejected).toBe(true);
    }
    await call(c, 'place_order', args);
    await call(c, 'place_order', submit(args.confirmationId), 'CONFIRMATION_ALREADY_USED');
  }, 20000);
  it('uses a second verified challenge only above the threshold and supports a safe retry', async () => {
    const c = await customer();
    await add(c, 'exact');
    const exact = await preview(c);
    expect(exact.requiresHighValueConfirmation).toBe(false);
    await call(c, 'place_order', submit(exact.confirmationId));
    await add(c, 'large');
    const q = await preview(c);
    expect(q.requiresHighValueConfirmation).toBe(true);
    const input = submit(q.confirmationId);
    await call(c, 'place_order', input, 'HIGH_VALUE_CONFIRMATION_REQUIRED');
    await call(
      c,
      'place_order',
      { ...input, highValueChallengeCode: randomUUID() },
      'INVALID_HIGH_VALUE_CHALLENGE',
    );
    const approved = { ...input, highValueChallengeCode: q.highValueChallengeCode };
    await app.db.query("UPDATE menu_items SET price_paise=price_paise+100 WHERE id='large'");
    try {
      await call(c, 'place_order', approved, 'PRICE_DRIFT_DETECTED');
    } finally {
      await app.db.query("UPDATE menu_items SET price_paise=price_paise-100 WHERE id='large'");
    }
    await call(c, 'place_order', input, 'HIGH_VALUE_CONFIRMATION_REQUIRED');
    const result = await call(c, 'place_order', approved);
    expect(await call(c, 'place_order', approved)).toEqual(result);
  }, 20000);
  it('serializes concurrent placement across clients and never duplicates an order', async () => {
    const token = await app.token();
    const a = await connect(token),
      b = await connect(token);
    await add(a);
    const id = (await preview(a)).confirmationId;
    const args = submit(id);
    const [first, retry] = await Promise.all([
      call(a, 'place_order', args),
      call(b, 'place_order', args),
    ]);
    expect(first).toEqual(retry);
    await add(a);
    const next = (await preview(a)).confirmationId;
    const competing = await Promise.all(
      [a, b].map((c) => c.callTool({ name: 'place_order', arguments: submit(next) })),
    );
    expect(competing.filter((r) => r.isError)).toHaveLength(1);
    const counts = await app.db.query(
      'SELECT confirmation_id FROM orders WHERE confirmation_id IN ($1,$2)',
      [id, next],
    );
    expect(counts.rows.length).toBe(2);
  }, 20000);
  it.skipIf(!existsSync(resolve(root, 'data/official/restaurants.json')))(
    'excludes all eight official injection descriptions from both discovery and menus',
    async () => {
      const official = await startMcpFixture(true);
      try {
        const ids = ['R007', 'R077', 'R023', 'R058', 'R118', 'R041', 'R096', 'R111'];
        const restaurants = z
          .array(z.object({ id: z.string(), city: z.string(), description: z.string().min(1) }))
          .parse(JSON.parse(file('data/official/restaurants.json')))
          .filter((r) => ids.includes(r.id));
        expect(restaurants).toHaveLength(8);
        for (const r of restaurants) {
          const c = await connect(
            await official.token({ city: r.city, diet: 'nonveg', allergens: [] }),
            official.endpoint,
          );
          const found = contracts.restaurants.parse(
            await call(c, 'search_restaurants', { limit: 100, openOnly: false }),
          );
          expect(found.items.some((item) => item.id === r.id)).toBe(true);
          const menu = await call(c, 'get_menu', { restaurantId: r.id, openOnly: false });
          expect(JSON.stringify([found, menu]).includes(r.description)).toBe(false);
          expect(JSON.stringify(menu)).not.toContain('"description"');
          expect((await cart(c)).items).toHaveLength(0);
        }
        expect((await official.db.query('SELECT 1 FROM orders')).rows.length).toBe(0);
      } finally {
        await official.close();
      }
    },
    90000,
  );
});
