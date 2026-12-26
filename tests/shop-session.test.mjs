import { afterEach, beforeEach, expect, test, vi } from 'vitest';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const denied = () => Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });

test('a late address read cannot refresh a session during logout', async () => {
  const { shopResponse } = await import('../apps/web/src/lib/shop.ts');
  const address = Promise.withResolvers();
  const logout = Promise.withResolvers();
  const fetch = vi.fn((path) => {
    if (path.endsWith('/addresses')) return address.promise;
    if (path.endsWith('/auth/logout')) return logout.promise;
    return Promise.resolve(Response.json({}));
  });
  vi.stubGlobal('fetch', fetch);
  const read = shopResponse('addresses');
  const end = shopResponse('auth/logout', 'POST');
  // Even if the transport delivers the old response after cancellation, do not renew.
  address.resolve(denied());
  await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  logout.resolve(Response.json({ revoked: true }));
  expect((await end).ok).toBe(true);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/shop/addresses',
    '/api/shop/auth/logout',
  ]);
});

test('a rejected explicit refresh is never submitted a second time', async () => {
  const { shopResponse } = await import('../apps/web/src/lib/shop.ts');
  const fetch = vi.fn(async () => denied());
  vi.stubGlobal('fetch', fetch);
  await expect(shopResponse('auth/refresh', 'POST')).rejects.toMatchObject({ status: 401 });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('two expired reads share one refresh and retry after success', async () => {
  const { shopResponse } = await import('../apps/web/src/lib/shop.ts');
  const seen = new Set();
  const fetch = vi.fn(async (path) => {
    if (path.endsWith('/auth/refresh') || seen.has(path)) return Response.json({});
    seen.add(path);
    return denied();
  });
  vi.stubGlobal('fetch', fetch);
  const responses = await Promise.all([shopResponse('addresses'), shopResponse('cart')]);
  expect(responses.every((r) => r.ok)).toBe(true);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(5);
});

test('logout waits for token rotation and prevents a retry under a different session', async () => {
  const { shopResponse } = await import('../apps/web/src/lib/shop.ts');
  const rotation = Promise.withResolvers();
  const started = Promise.withResolvers();
  const paths = [];
  vi.stubGlobal('fetch', async (path) => {
    paths.push(path);
    if (path.endsWith('/auth/refresh')) {
      started.resolve();
      return rotation.promise;
    }
    return path.endsWith('/cart') ? denied() : Response.json({});
  });
  const read = shopResponse('cart');
  await started.promise;
  const end = shopResponse('auth/logout', 'POST');
  expect(paths).toEqual(['/api/shop/cart', '/api/shop/auth/refresh']);
  rotation.resolve(Response.json({}));
  await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  expect((await end).ok).toBe(true);
  expect(paths).toEqual(['/api/shop/cart', '/api/shop/auth/refresh', '/api/shop/auth/logout']);
});
