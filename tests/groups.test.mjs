import { randomUUID } from 'node:crypto';
import { expect, it, beforeAll, afterAll } from 'vitest';
import { startMcpFixture } from './mcp-fixture.ts';
let app;
beforeAll(async () => {
  app = await startMcpFixture();
}, 90000);
afterAll(async () => app?.close());
async function client(profile = {}) {
  const token = await app.token({ allergens: [], budget: 5000, ...profile });
  return async (path, body, method = body ? 'POST' : 'GET', expected = 200) => {
    const res = await fetch(app.apiOrigin + '/api/v1/' + path, {
      method,
      headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    expect(res.status, path + ' ' + (data.error?.code ?? '')).toBe(expected);
    return data;
  };
}
const create = async (owner) =>
  'groups/' + (await owner('groups', { restaurantId: 'one' }, 'POST', 201)).id;
const join = async (owner, friend, g) =>
  friend('groups/join', { token: (await owner(g + '/invite', {})).token });
const pay = (quote) => ({ confirmationId: quote.confirmationId, idempotencyKey: randomUUID() });
it('protects invitation hashes, rotation, revocation, city, expiry and private membership', async () => {
  const owner = await client(),
    peer = await client(),
    outsider = await client({ city: 'Delhi' });
  const g = await create(owner);
  await peer(g, undefined, 'GET', 404);
  await peer(g + '/events', undefined, 'GET', 404);
  const a = await owner(g + '/invite', {});
  const b = await owner(g + '/invite', {});
  const saved = (
    await app.db.query('select invite_hash from order_groups where id=$1', [g.slice(7)])
  ).rows[0];
  expect(saved.invite_hash).toHaveLength(64);
  expect(saved.invite_hash === b.token).toBe(false);
  await peer('groups/join', { token: a.token }, 'POST', 404);
  await outsider('groups/join', { token: b.token }, 'POST', 404);
  await owner(g + '/invite', {}, 'DELETE');
  await peer('groups/join', { token: b.token }, 'POST', 404);
  const c = await owner(g + '/invite', {});
  await app.db.query(
    "UPDATE order_groups SET invite_expires=now()-interval '1 minute' WHERE id=$1",
    [g.slice(7)],
  );
  await peer('groups/join', { token: c.token }, 'POST', 404);
  await join(owner, peer, g);
  await peer(g + '/invite', {}, 'POST', 403);
  await peer(g + '/preview', {}, 'POST', 403);
  await peer(g + '/place', {}, 'POST', 403);
  expect(JSON.stringify(await peer(g))).not.toMatch(
    /email|inviteHash|profileVersion|allergiesToAvoid|line1|userId/,
  );
  await peer(g, {}, 'DELETE');
  await peer(g, undefined, 'GET', 404);
  await owner(g, {}, 'DELETE');
  expect(await owner('groups')).toHaveLength(0);
});
it('isolates contributions, serializes simultaneous adds and rejects obsolete quotes', async () => {
  const a = await client(),
    b = await client(),
    g = await create(a);
  await join(a, b, g);
  const add = { menuItemId: 'safe' };
  await Promise.all([a(g + '/items', add), b(g + '/items', add), b(g + '/items', add)]);
  const group = await a(g);
  expect(group.members.map((m) => m.subtotalPaise).sort()).toEqual([10000, 20000]);
  const line = group.members.find((m) => !m.mine).items[0].id;
  await a(g + '/items/' + line, { quantity: 5 }, 'PATCH', 404);
  await a(g + '/items/' + line, {}, 'DELETE', 404);
  await b(g + '/items', { menuItemId: 'other' }, 'POST', 404);
  await b(g + '/items', { ...add, userId: randomUUID() }, 'POST', 400);
  const q = await a(g + '/preview', {});
  await a('orders', pay(q), 'POST', 409);
  await b(g + '/items/' + line, { quantity: 3 }, 'PATCH');
  expect((await a(g + '/place', pay(q), 'POST', 409)).error.code).toBe('CONFIRMATION_INVALID');
  await b(g + '/items/' + line, {}, 'DELETE');
  expect((await a(g)).quote.subtotalPaise).toBe(10000);
});
it('checks each diet and allergy separately, including subsequent profile changes', async () => {
  const a = await client({ diet: 'jain' }),
    b = await client({ allergens: ['peanut'] }),
    g = await create(a);
  await join(a, b, g);
  await a(g + '/items', { menuItemId: 'extra' }, 'POST', 409);
  await b(g + '/items', { menuItemId: 'allergy' }, 'POST', 409);
  await b(g + '/items', { menuItemId: 'extra' });
  const q = await a(g + '/preview', {});
  await b('auth/me', { dietProfile: 'jain' }, 'PATCH');
  expect((await a(g + '/place', pay(q), 'POST', 409)).error.code).toBe('DIETARY_CONFLICT');
  await a(g + '/preview', {}, 'POST', 409);
  await b('auth/me', { dietProfile: 'veg', allergiesToAvoid: [] }, 'PATCH');
  expect((await a(g + '/place', pay(q), 'POST', 409)).error.code).toBe('PROFILE_VERSION_MISMATCH');
  await b(g + '/items', { menuItemId: 'allergy' });
  const newQuote = await a(g + '/preview', {});
  await b('auth/me', { allergiesToAvoid: ['peanut'] }, 'PATCH');
  expect((await a(g + '/place', pay(newQuote), 'POST', 409)).error.code).toBe('ALLERGEN_CONFLICT');
});
it('requires a separate high-value approval, consumes one quote and preserves the personal cart', async () => {
  const a = await client(),
    b = await client(),
    g = await create(a);
  await a('cart/items', { menuItemId: 'safe', quantity: 1 });
  await join(a, b, g);
  await b(g + '/items', { menuItemId: 'large' });
  const q = await a(g + '/preview', {});
  expect(q.requiresHighValueConfirmation).toBe(true);
  const input = pay(q);
  await a(g + '/place', input, 'POST', 409);
  const approval = {
    confirmationId: q.confirmationId,
    highValueChallengeCode: q.highValueChallengeCode,
  };
  await b(g + '/approve', approval, 'POST', 403);
  await a('orders/confirm-high-value', approval, 'POST', 409);
  await a(g + '/approve', approval);
  const [one, again] = await Promise.all([a(g + '/place', input), a(g + '/place', input)]);
  expect(one.id).toBe(again.id);
  await a(g + '/place', pay(q), 'POST', 409);
  expect((await a('orders')).items).toHaveLength(1);
  expect((await a('cart')).items).toHaveLength(1);
  expect((await b(g)).closed).toBe(true);
  await b(g + '/items', { menuItemId: 'safe' }, 'POST', 409);
  expect((await b('orders')).items).toHaveLength(0);
  await app.db.query("UPDATE orders SET created_at=now()-interval '6 minutes' WHERE id=$1", [
    one.id,
  ]);
  expect((await a('orders/usual')).usual).toBeNull();
});
it('checks both budgets and rejects an expired quote, a closed restaurant and changes in price', async () => {
  const a = await client({ budget: 300 }),
    b = await client({ budget: 150 }),
    g = await create(a);
  await join(a, b, g);
  const line = { menuItemId: 'safe' };
  await b(g + '/items', { ...line, quantity: 2 }, 'POST', 409);
  await b(g + '/items', line);
  await a(g + '/items', { ...line, quantity: 2 }, 'POST', 409);
  const q = await a(g + '/preview', {});
  await app.db.query(
    "UPDATE order_confirmations SET created_at=now()-interval '6 minutes',expires_at=now()-interval '1 minute' WHERE group_id=$1",
    [g.slice(7)],
  );
  expect((await a(g + '/place', pay(q), 'POST', 409)).error.code).toBe('CONFIRMATION_EXPIRED');
  const second = await a(g + '/preview', {});
  try {
    await app.db.query("UPDATE restaurants SET is_open=false WHERE id='one'");
    expect((await a(g + '/place', pay(second), 'POST', 409)).error.code).toBe('RESTAURANT_CLOSED');
    await app.db.query("UPDATE restaurants SET is_open=true WHERE id='one'");
    await app.db.query("UPDATE menu_items SET price_paise=10100 WHERE id='safe'");
    expect((await a(g + '/place', pay(second), 'POST', 409)).error.code).toBe(
      'PRICE_DRIFT_DETECTED',
    );
  } finally {
    await app.db.query("UPDATE restaurants SET is_open=true WHERE id='one'");
    await app.db.query("UPDATE menu_items SET price_paise=10000 WHERE id='safe'");
  }
  expect((await a('orders')).items).toHaveLength(0);
});
