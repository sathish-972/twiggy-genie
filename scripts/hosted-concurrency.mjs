import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import pg from 'pg';
import { config } from 'dotenv';
import { createApp } from '../apps/api/src/app.ts';
import { readConfig } from '../apps/api/src/server.ts';

config({ quiet: true });
const started = new Date().toISOString();
const clients = [],
  servers = [];
const tests = [];
let step = 'verified TLS development database';
async function prepare() {
  const db = process.env.DATABASE_URL;
  const u = new URL(db);
  assert(
    /\.supabase\.(com|co)$/.test(u.hostname) &&
      u.searchParams.get('sslmode') === 'verify-full' &&
      !u.searchParams.has('ssl'),
  );
  const secret = () => randomBytes(48).toString('base64url');
  const config = readConfig({
    DATABASE_URL: db,
    JWT_SECRET: secret(),
    JWT_REFRESH_SECRET: secret(),
    NODE_ENV: 'test',
  });
  const origins = [];
  for (let k = 0; k < 2; k++) {
    const sql = new pg.Client({
      connectionString: db,
      connectionTimeoutMillis: 15000,
      statement_timeout: 20000,
    });
    clients.push(sql);
    sql.on('error', () => {});
    await sql.connect();
    const {
      rows: [meta],
    } = await sql.query(`SELECT (select ssl from pg_stat_ssl where pid=pg_backend_pid()) tls,
    (select count(*) from schema_migrations) migrations,(select count(*) from restaurants where data_source='official') restaurants,
    (select count(*) from menu_items where data_source='official') dishes`);
    assert(
      meta.tls && +meta.migrations === 5 && +meta.restaurants === 120 && +meta.dishes === 3000,
    );
    const app = createApp({
      config,
      transaction: async (work) => {
        await sql.query('BEGIN');
        try {
          if (barrier)
            await barrier((await sql.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
          const result = await work(sql);
          await sql.query('COMMIT');
          return result;
        } catch (error) {
          await sql.query('ROLLBACK');
          throw error;
        }
      },
    });
    const server = app.listen(0, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
    origins.push('http://127.0.0.1:' + server.address().port);
  }
  return origins;
}
let barrier;
async function test(origins, same) {
  const call = async (idx, path, token, body) => {
    const response = await fetch(origins[idx] + path, {
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(45000),
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  };
  const ok = async (path, token, body) => {
    const r = await call(0, path, token, body);
    assert.equal(r.status, 200);
    return r.data;
  };
  step = 'fresh isolated account';
  const { token } = await ok('/api/eval/token', null, {
    city: 'Bengaluru',
    diet: 'veg',
    allergens: ['peanut'],
    budget: 800,
  });
  const user = await ok('/api/v1/auth/me', token);
  assert(user.isEvalAccount && user.email.endsWith('@eval.invalid'));
  assert.equal((await ok('/api/v1/orders', token)).items.length, 0);
  step = 'official item and preview';
  const menu = await ok('/api/v1/menu-items?openOnly=true&limit=10', token);
  const item = menu.items.find((i) => !i.customizations.length);
  await ok('/api/v1/cart/items', token, { menuItemId: item.id, quantity: 1 });
  const preview = await ok('/api/v1/orders/preview', token, {});
  assert(!preview.requiresHighValueConfirmation);
  const key = randomUUID();
  step = 'simultaneous independent transactions';
  let release;
  const both = new Promise((resolve) => {
    release = resolve;
  });
  const pids = new Set();
  const timer = setTimeout(() => release(), 15000);
  barrier = async (pid) => {
    pids.add(pid);
    if (pids.size === 2) release();
    await both;
    assert.equal(pids.size, 2);
  };
  const attempts = await Promise.all(
    [0, 1].map((i) =>
      call(i, '/api/v1/orders', token, {
        confirmationId: preview.confirmationId,
        idempotencyKey: i && !same ? randomUUID() : key,
      }),
    ),
  );
  clearTimeout(timer);
  barrier = undefined;
  step = 'order and confirmation verification';
  const success = attempts.filter((r) => r.status === 200);
  assert.equal(success.length, same ? 2 : 1);
  if (!same)
    assert.equal(
      attempts.find((r) => r.status === 409)?.data.error.code,
      'CONFIRMATION_ALREADY_USED',
    );
  const orders = await ok('/api/v1/orders', token);
  assert.equal(orders.items.length, 1);
  assert(success.every((r) => r.data.id === orders.items[0].id));
  assert.equal((await ok('/api/v1/cart', token)).items.length, 0);
  const {
    rows: [check],
  } = await clients[0].query(
    `SELECT count(*) n FROM orders o JOIN order_confirmations c ON c.id=o.confirmation_id
   JOIN users u ON u.id=o.user_id WHERE u.id=$1 AND u.is_eval_account AND c.user_id=$1 AND c.id=$2 AND c.status='CONSUMED'`,
    [user.id, preview.confirmationId],
  );
  assert.equal(+check.n, 1);
  tests.push({
    keys: same ? 'identical' : 'distinct',
    backendProcesses: pids.size,
    statuses: attempts.map((a) => a.status).sort(),
    orders: orders.items.length,
    consumed: +check.n,
    cartUnits: 0,
  });
}
try {
  const origins = await prepare();
  await test(origins, true);
  await test(origins, false);
  const report = {
    started,
    finished: new Date().toISOString(),
    target: 'Supabase development',
    isolatedUsers: 2,
    tests,
  };
  writeFileSync(
    'evals/results/hosted-' + started.replace(/\D/g, '') + '.json',
    JSON.stringify(report, null, 2) + '\n',
    { flag: 'wx' },
  );
  console.log(report);
} catch {
  console.error('Hosted check stopped during ' + step + '. Details suppressed.');
  process.exitCode = 1;
} finally {
  servers.forEach((s) => s.close());
  await Promise.allSettled(clients.map((c) => c.end()));
}
