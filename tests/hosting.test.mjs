import { expect, it } from 'vitest';
import { config, memory, secret, seedFixture, serve } from './fixture.ts';
import { connectionOptions, readConfig } from '../apps/api/src/server.ts';
import { clientKey, genieBudget } from '../apps/api/src/limits.ts';
import { createMcpBootstrapApp } from '../apps/mcp/src/app.ts';

it('rejects incomplete production origins, non-verifying database settings and reused keys', () => {
  const settings = {
    NODE_ENV: 'production',
    JWT_SECRET: secret(),
    JWT_REFRESH_SECRET: secret(),
    SERVICE_PROXY_SECRET: secret(),
    CORS_ALLOWED_ORIGINS: 'https://web.example.test',
    DATABASE_URL: 'postgres://localhost/unused?sslmode=verify-full',
  };
  expect(() => readConfig({ ...settings, DATABASE_URL: config.DATABASE_URL })).toThrow();
  expect(() => readConfig({ ...settings, JWT_SECRET: settings.SERVICE_PROXY_SECRET })).toThrow();
  expect(() =>
    readConfig({ ...settings, CORS_ALLOWED_ORIGINS: 'http://localhost:3000' }),
  ).toThrow();
  const ca = Buffer.from('-----BEGIN CERTIFICATE-----').toString('base64');
  const pg = connectionOptions(readConfig({ ...settings, DATABASE_CA_BASE64: ca }));
  expect(pg.ssl?.rejectUnauthorized).toBe(true);
  expect(new URL(pg.connectionString).searchParams.has('sslmode')).toBe(false);
  expect(() => createMcpBootstrapApp({ NODE_ENV: 'production' })).toThrow();
});

it('accepts visitor attribution only from a configured edge or a verified proxy', () => {
  const key = secret();
  const headers = { 'x-real-ip': '192.0.2.2', 'x-twiggy-visitor': '192.0.2.3' };
  const req = { get: (k) => headers[k], socket: { remoteAddress: '192.0.2.1' } };
  expect(clientKey(req)).toBe('192.0.2.1');
  const trusted = { SERVICE_PROXY_SECRET: key, RAILWAY_PUBLIC_DOMAIN: 'api.example.test' };
  expect(clientKey(req, trusted)).toBe('192.0.2.2');
  headers['x-twiggy-proxy'] = key;
  expect(clientKey(req, trusted)).toBe('192.0.2.3');
  headers['x-twiggy-visitor'] = 'invalid';
  expect(clientKey(req, trusted)).toBe('192.0.2.2');
});

it('bounds chat per user and across the app and resets windows independently', () => {
  const admit = genieBudget({
    ...config,
    GENIE_USER_TURNS_PER_MINUTE: 1,
    GENIE_TOTAL_TURNS_PER_MINUTE: 2,
    GENIE_TOTAL_TURNS_PER_DAY: 3,
  });
  admit('a', 1);
  expect(() => admit('a', 2)).toThrow('RATE_LIMITED');
  admit('b', 3);
  expect(() => admit('c', 4)).toThrow('RATE_LIMITED');
  admit('c', 60001);
  expect(() => admit('d', 60002)).toThrow('RATE_LIMITED');
  admit('a', 86400001);
});

it('requires a live user and proxy for Genie and leaves normal commerce available at quota', async () => {
  const db = memory();
  await seedFixture(db);
  const key = secret();
  const app = await serve(db, {
    ...config,
    SERVICE_PROXY_SECRET: key,
    GENIE_USER_TURNS_PER_MINUTE: 1,
  });
  try {
    const request = (path, headers = {}) => fetch(app.origin + path, { headers });
    const result = await fetch(app.origin + '/api/eval/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: [] }),
    });
    const authorization = 'Bearer ' + (await result.json()).token;
    const path = '/api/v1/auth/genie';
    const proxy = { 'x-twiggy-proxy': key };
    expect((await request(path, { authorization })).status).toBe(403);
    expect((await request(path, proxy)).status).toBe(401);
    expect((await request(path, { authorization, ...proxy })).status).toBe(200);
    expect((await request(path, { authorization, ...proxy })).status).toBe(429);
    expect((await request('/api/v1/cart', { authorization })).status).toBe(200);
    expect((await request('/health')).status).toBe(200);
    expect((await request('/ready')).status).toBe(503);
  } finally {
    app.listener.close();
    await db.close();
  }
}, 45000);
