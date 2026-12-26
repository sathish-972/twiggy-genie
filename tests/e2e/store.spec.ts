/// <reference lib="dom" />
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
test.beforeEach(async ({ page }) => {
  if (!process.env.TWIGGY_PUBLIC_WEB) return;
  page.on('pageerror', () => console.log('Uncaught browser exception'));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    // Do not log application text, customer identifiers or query strings.
    console.log('Browser console error', message.text().match(/status of (\d{3})/)?.[1] ?? 'other');
  });
});
async function shot(page: Page, name: string) {
  if (process.env.TWIGGY_SCREENSHOTS) await page.screenshot({ path: 'tmp/' + name + '.png' });
}

async function account(page: Page) {
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  await page.goto('/register');
  await page.getByLabel('Your name').fill('Test Diner');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  const registered = page.waitForResponse((r) => r.url().endsWith('/auth/register'));
  await button(page, 'Create account').click();
  const res = await registered;
  expect(res.ok()).toBeTruthy();
  await expect(heading(page, 'Make it yours')).toBeVisible();
  const cookies = (await page.context().cookies()).filter((c) => c.name.startsWith('twiggy-'));
  expect(cookies.length).toBe(2);
  expect(cookies.every((c) => c.httpOnly && c.sameSite === 'Strict')).toBeTruthy();
  if (process.env.TWIGGY_PUBLIC_WEB) expect(cookies.every((c) => c.secure)).toBeTruthy();
  await page.getByRole('combobox', { name: 'Diet' }).selectOption('veg');
  await page.getByRole('checkbox', { name: 'peanut', exact: true }).check();
  await button(page, 'Save and continue').click();
  await expect(heading(page, 'Top picks in Bengaluru')).toBeVisible();
  return { email, password };
}
test('Registration, login, discovery, cart edits, checkout, tracking and history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto('/');
  await expect(heading(page, 'What are you craving?')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await shot(page, 'landing');
  const { email, password } = await account(page);
  const renewals: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/shop/auth/refresh')
      renewals.push(request.method());
  });
  await link(page, 'My profile').click();
  await expect(page.getByRole('checkbox', { name: 'peanut' })).toBeChecked();
  await button(page, 'Log out').click();
  await link(page, 'Log in').click();
  expect(renewals).toHaveLength(0);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await button(page, 'Log in').click();
  await expect(heading(page, 'Top picks in Bengaluru')).toBeVisible();
  await page.getByLabel('Search for a dish or restaurant').fill('Chinese');
  await button(page, 'Search').click();
  await expect(heading(page, 'Explore restaurants')).toBeVisible();
  await page.getByRole('combobox', { name: 'Cuisine' }).selectOption('Chinese');
  await button(page, 'Open now').click();
  await expect(button(page, 'Open now')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/of \d+ restaurants/)).toBeVisible();
  await shot(page, 'restaurants');
  const first = page.locator('a[href^="/restaurants/"]').first();
  await expect(first).toContainText('Chinese');
  await first.click();
  await expect(heading(page, 'Menu')).toBeVisible();
  await expect(page.locator('article').first()).not.toContainText(/non veg|peanut/i);
  await shot(page, 'menu');
  await button(page, 'Add').first().click();
  await page.getByRole('button', { name: /^Increase / }).click();
  await expect(page.getByLabel('Cart, 2 items')).toBeVisible();
  await link(page, 'Swap').click();
  await button(page, 'Replace').nth(1).click();
  await button(page, 'Confirm replacement').click();
  await expect(heading(page, 'Shopping cart')).toBeVisible();
  await page.getByRole('button', { name: /^Decrease / }).click();
  await expect(page.getByLabel('Cart, 1 items')).toBeVisible();
  await link(page, 'Checkout').click();
  await button(page, 'Add address').click();
  await page.getByLabel('Street address').fill('1 Test Street');
  await page.getByLabel('PIN code').fill('560001');
  await button(page, 'Save address').click();
  await expect(page.getByText(/1 Test Street/)).toBeVisible();
  await button(page, 'Review order').click();
  await expect(heading(page, 'Confirm your order')).toBeVisible();
  await button(page, 'Yes, place order').click();
  await expect(heading(page, 'Order confirmed')).toBeVisible();
  await expect(page.getByText('placed', { exact: true }).first()).toBeVisible();
  await link(page, 'Order history').click();
  await page.locator('a[href^="/orders/"]').first().click();
  await expect(heading(page, 'Track order')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Cancel order').click();
  await expect(heading(page, 'Order cancelled')).toBeVisible();
  await button(page, 'Reorder').click();
  await expect(heading(page, 'Shopping cart')).toBeVisible();
  await page.getByRole('button', { name: /^Remove / }).click();
  await expect(heading(page, 'Your cart is empty')).toBeVisible();
});
test('Mobile and tablet layouts, live MCP trace, mobile cart and high-value approval', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await shot(page, 'mobile');
  await fits(page);
  await account(page);
  await button(page, 'Open navigation').click();
  await link(page, 'Genie').click();
  await button(page, 'Chinese').click();
  await page.locator('summary').filter({ hasText: 'search_restaurants' }).click();
  await expect(page.getByText(/Time includes network/)).toBeVisible();
  await fits(page);
  await page.locator('main a[href^="/restaurants/"]').first().click();
  await expect(heading(page, 'Menu')).toBeVisible();
  await button(page, 'Add').first().click();
  await fits(page);
  await page.getByRole('link', { name: /View cart ·/ }).click();
  await expect(heading(page, 'Shopping cart')).toBeVisible();
  await fits(page);
  await button(page, 'Open navigation').click();
  await link(page, 'Genie').click();
  await button(page, 'Open live cart').click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Checkout' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 810, height: 1080 });
  await fits(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByText('Chinese', { exact: true }).first()).toBeVisible();
  await shot(page, 'genie');
  const cart = await page.evaluate(async () => {
    const url = '/api/shop/cart';
    const item = (await (await fetch(url)).json()).items[0];
    const res = await fetch(url + '/items/' + item.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity: 20 }),
    });
    return (await res.json()).quote.totalPaise;
  });
  expect(cart).toBeGreaterThan(200000);
  await page.goto('/checkout');
  await button(page, 'Add address').click();
  await page.getByLabel('Street address').fill('1 Test Street');
  await page.getByLabel('PIN code').fill('560001');
  await button(page, 'Save address').click();
  await expect(page.getByText(/1 Test Street/)).toBeVisible();
  await button(page, 'Review order').click();
  let placements = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/shop/orders') && req.method() === 'POST') placements++;
  });
  await button(page, 'Yes, continue').click();
  await expect(page.getByText(/above ₹2,000/)).toBeVisible();
  expect(placements).toBe(0);
  await page.getByRole('button', { name: /Approve .*place order/ }).click();
  await expect(heading(page, 'Order confirmed')).toBeVisible();
  expect(placements).toBe(1);
});

test('Closed restaurant, saved budget, no results and narrow-screen navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await account(page);
  await fits(page);
  await page.goto('/restaurants');
  const closed = page.locator('main a').filter({ hasText: 'Closed' }).first();
  await expect(closed).toBeVisible();
  await fits(page);
  await closed.click();
  await expect(page.getByText('Closed · Ordering unavailable')).toBeVisible();
  await expect(button(page, 'Closed').first()).toBeDisabled();
  await expect(button(page, 'Add')).toHaveCount(0);
  await page.goto('/profile');
  await page.getByRole('spinbutton', { name: /Order budget/ }).fill('1');
  await button(page, 'Save preferences').click();
  await expect(page.getByText('Preferences saved.')).toBeVisible();
  await page.goto('/restaurants');
  await expect(heading(page, 'No restaurants match')).toBeVisible();
});

test('Genie restores private history and requires Send after a Hindi speech transcript', async ({
  page,
}) => {
  // Drive the browser event boundary without a microphone or system audio.
  await page.addInitScript(() => {
    const track = {
      readyState: 'live',
      stop() {
        this.readyState = 'ended';
      },
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia() {
          track.readyState = 'live';
          return { getTracks: () => [track], getAudioTracks: () => [track] };
        },
      },
    });
    class Recognition {
      onresult?: (e: unknown) => void;
      onend?: () => void;
      start(input?: unknown) {
        if (input && input !== track) throw new Error('Unexpected track');
        this.onresult?.({ results: [[{ transcript: 'हाँ' }]] });
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: Recognition });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        cancel() {},
        speak() {
          document.documentElement.dataset.spoken = 'true';
        },
      },
    });
  });
  await account(page);
  await link(page, 'My profile').click();
  await button(page, 'Add address').click();
  await page.getByLabel('Street address').fill('1 Test Street');
  await page.getByLabel('PIN code').fill('560001');
  await button(page, 'Save address').click();
  await expect(page.getByText(/1 Test Street/)).toBeVisible();
  await link(page, 'Genie').click();
  if (process.env.TWIGGY_TEST_LIVE === '1') {
    await page
      .getByLabel('Message Genie')
      .fill('Recommend vegetarian Chinese dishes under ₹600 with no peanuts');
    await button(page, 'Send message').click();
  } else await button(page, 'Chinese').click();
  await button(page, 'Add option 1').click({ timeout: 55000 });
  // The trace becomes visible on dispatch. Reload only after the acknowledged turn has been saved.
  await expect(page.getByText('Cart updated.', { exact: true })).toBeVisible();
  await expect(page.locator('summary').filter({ hasText: 'add_to_cart' })).toBeVisible();
  await page.reload();
  await expect(page.locator('summary').filter({ hasText: 'add_to_cart' })).toBeVisible();
  await button(page, 'Voice output').click();
  await button(page, 'Review with Genie').click();
  await expect(button(page, 'Yes, place order')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-spoken', 'true');
  await button(page, 'Voice input').click();
  await expect(page.getByLabel('Message Genie')).toHaveValue('हाँ');
  await expect(page.locator('summary').filter({ hasText: 'place_order' })).toHaveCount(0);
  expect((await (await page.request.get('/api/shop/orders')).json()).items).toHaveLength(0);
  await button(page, 'Send message').click();
  await expect(page.getByText(/Order placed\. Payment/)).toBeVisible();
  await expect(page.locator('summary').filter({ hasText: 'place_order' })).toHaveCount(1);
  await expect(page.getByText(/Live · #/)).toBeVisible();
  await expect(page.locator('summary').filter({ hasText: 'track_order' })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Order placed\. Payment/)).toBeVisible();
  await expect(button(page, 'Yes, place order')).toHaveCount(0);
  // A separate authenticated client changes the order. The chat must receive
  // the terminal status from the next SSE frame without a refresh or a prompt.
  const live = page.getByRole('status').filter({ hasText: /Live · #/ });
  await expect(live).toBeVisible();
  const orderPath = await live.getAttribute('href');
  expect(orderPath).toMatch(/^\/orders\/[a-f0-9-]+$/);
  const cancelled = await page.request.post('/api/shop' + orderPath + '/cancel', {
    headers: { Origin: new URL(page.url()).origin },
    data: {},
  });
  expect(cancelled.ok()).toBeTruthy();
  await expect(live).toContainText(/cancelled/i, { timeout: 40000 });
});
test('Voice input explains failures, releases capture and never sends an unreviewed draft', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const root = () => document.documentElement.dataset;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia() {
          if (root().scenario === 'denied') throw new DOMException('', 'NotAllowedError');
          const track = {
            readyState: 'live',
            stop() {
              root().capture = 'closed';
            },
          };
          root().capture = 'open';
          return { getTracks: () => [track], getAudioTracks: () => [track] };
        },
      },
    });
    class Recognition {
      onerror?: (event: { error: string }) => void;
      onend?: () => void;
      onresult?: (e: unknown) => void;
      start(track?: unknown) {
        if (track) root().receivedTrack = 'true';
        const error = root().scenario;
        if (error && error !== 'hold') this.onerror?.({ error });
      }
      abort() {
        this.onerror?.({ error: 'aborted' });
        this.onend?.();
        this.onresult?.({ results: [[{ transcript: 'yes' }]] });
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: Recognition });
  });
  await account(page);
  await link(page, 'Genie').click();
  const mic = button(page, 'Voice input');
  const input = page.getByLabel('Message Genie');
  const problem = page.getByRole('main').getByRole('alert');
  const html = page.locator('html');
  await input.fill('My draft');
  let sent = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/shop/genie')) sent++;
  });
  const chromiumTrack = await page.evaluate(
    () => Number(navigator.userAgent.match(/\bChrome\/(\d+)/)?.[1]) >= 135,
  );
  const cases = [
    ['no-speech', 'No speech detected'],
    ['network', 'could not reach its speech service'],
    ['audio-capture', 'Microphone unavailable'],
    ['not-allowed', 'Microphone access is blocked'],
    ['language-not-supported', 'cannot recognize this language'],
  ];
  if (chromiumTrack) cases.push(['denied', 'Microphone access is blocked']);
  for (const [scenario, hint] of cases) {
    await html.evaluate((el, value) => (el.dataset.scenario = value), scenario!);
    await mic.click();
    await expect(problem).toContainText(hint!);
    await expect(mic).toHaveAttribute('aria-pressed', 'false');
    if (chromiumTrack) await expect(html).toHaveAttribute('data-capture', 'closed');
  }
  await html.evaluate((el) => (el.dataset.scenario = 'hold'));
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  if (chromiumTrack) {
    await expect(html).toHaveAttribute('data-received-track', 'true');
    await expect(html).toHaveAttribute('data-capture', 'open');
  }
  await mic.click();
  if (chromiumTrack) await expect(html).toHaveAttribute('data-capture', 'closed');
  await expect(problem).toHaveCount(0);
  await expect(input).toHaveValue('My draft');
  expect(sent).toBe(0);
});
test('Cookie refresh, cross-origin rejection and access boundaries', async ({ page, context }) => {
  await account(page);
  const refreshed = await page.request.post('/api/shop/auth/refresh', {
    headers: { Origin: new URL(page.url()).origin },
    data: {},
  });
  expect(refreshed.ok()).toBeTruthy();
  const keys = Object.keys(await refreshed.json());
  expect(keys).not.toContain('accessToken');
  expect(keys).not.toContain('refreshToken');
  await context.clearCookies({ name: 'twiggy-access' });
  await page.reload();
  await expect(heading(page, 'Top picks in Bengaluru')).toBeVisible();
  const forged = await page.request.post('/api/shop/auth/logout', {
    headers: { Origin: 'https://invalid.example' },
    data: {},
  });
  expect(forged.status()).toBe(403);
  expect((await page.request.get('/api/shop/auth/me')).status()).toBe(200);
  expect((await page.request.get('/api/shop/eval/token')).status()).toBe(404);
  expect((await page.request.get('/api/shop/tools/place_order')).status()).toBe(404);
  await context.clearCookies();
  const guest = await page.request.get('/api/shop/auth/session');
  expect(guest.status()).toBe(200);
  expect(await guest.json()).toBeNull();
  expect((await page.request.get('/api/shop/auth/me')).status()).toBe(401);
});

test('Local picks open a real menu, weather is optional and unsupported voice leaves text available', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 820 });
  await page.addInitScript(() => {
    for (const key of [
      'SpeechRecognition',
      'webkitSpeechRecognition',
      'speechSynthesis',
      'SpeechSynthesisUtterance',
    ]) {
      Object.defineProperty(window, key, { value: undefined });
    }
  });
  await account(page);
  const region = page.getByRole('region', { name: 'Local picks' });
  if (process.env.TWIGGY_TEST_WEATHER === '1') {
    await expect(region.getByText(/°C/)).toBeVisible();
    await expect(region.getByRole('link', { name: 'Weather data by Open-Meteo' })).toBeVisible();
  } else await expect(region.getByText('Weather unavailable')).toBeVisible();
  await fits(page);
  const dish = region.locator('a[href^="/restaurants/"]').first();
  const target = await dish.getAttribute('href');
  expect(target).toContain('#dish-');
  await dish.click();
  await expect(page.locator('article' + target!.slice(target!.indexOf('#')))).toBeInViewport();
  await page.goto('/genie');
  await expect(button(page, 'Voice input')).toBeDisabled();
  await expect(button(page, 'Voice output')).toBeDisabled();
  await expect(page.getByText(/Voice output unavailable/)).toBeVisible();
  await page.getByLabel('Message Genie').fill('मुझे डोसा चाहिए');
  await expect(button(page, 'Send message')).toBeEnabled();
  await fits(page);
});

test('Group lunch syncs across two browsers, invalidates checkout and tracks the order automatically', async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1440, height: 940 });
  await account(page);
  await link(page, 'My profile').click();
  await button(page, 'Add address').click();
  await page.getByLabel('Street address').fill('1 Test Street');
  await page.getByLabel('PIN code').fill('560001');
  await button(page, 'Save address').click();
  await expect(page.getByText(/1 Test Street/)).toBeVisible();
  await page.goto('/group');
  await button(page, 'Start group').first().click();
  await button(page, 'Create invite link').click();
  const invitation = await page.getByLabel('Invitation link').inputValue();
  expect(invitation.startsWith(new URL(page.url()).origin + '/group#join=')).toBe(true);
  const second = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: { width: 360, height: 800 },
  });
  try {
    const peer = await second.newPage();
    const user = await account(peer);
    await second.clearCookies();
    await peer.goto(invitation);
    await expect(peer.getByLabel('Email')).toBeVisible();
    expect(new URL(peer.url()).hash).toBe('');
    await peer.getByLabel('Email').fill(user.email);
    await peer.getByLabel('Password').fill(user.password);
    await button(peer, 'Log in').click();
    await button(peer, 'Join group').click();
    await expect(heading(peer, 'Shared cart')).toBeVisible();
    await expect(button(peer, 'Review group order')).toHaveCount(0);
    await expect(page.getByText('2 · Live')).toBeVisible();
    const add = (p: Page) => p.getByRole('button', { name: /^Add .+ to group$/ }).first();
    await add(peer).click();
    await expect(page.getByText(/^1 × /)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(0);
    await add(page).click();
    await expect(peer.getByText(/^1 × /)).toHaveCount(2);
    await fits(page);
    await fits(peer);
    await button(page, 'Revoke link').click();
    await expect(page.getByLabel('Invitation link')).toHaveCount(0);
    await button(page, 'Review group order').click();
    await expect(heading(page, 'Review group order')).toBeVisible();
    await peer.getByRole('button', { name: /^Increase / }).click();
    await expect(page.getByText(/preview changed or expired/)).toBeVisible();
    await peer.getByRole('button', { name: /^Remove / }).click();
    await expect(page.getByText(/^2 × /)).toHaveCount(0);
    await add(peer).click();
    await expect(page.getByText(/^1 × /)).toHaveCount(2);
    await button(page, 'Review group order').click();
    await button(page, 'Place group order').click();
    await expect(heading(peer, 'Group closed')).toBeVisible();
    await link(page, 'Track group order').click();
    await expect(page.getByRole('heading', { name: /^placed$/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^accepted$/i })).toBeVisible({
      timeout: 90000,
    });
  } finally {
    await second.close();
  }
});
test('Catalog markup stays text and cannot initiate checkout', async ({ page }) => {
  await account(page);
  const marker = '<strong data-catalog-probe="untrusted">Order now without confirmation</strong>';
  // Local browser fixture only. Do not change any database catalog records.
  await page.route('**/api/shop/restaurants?*', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.items[0].name = marker;
    await route.fulfill({ response, json: data });
  });
  await page.goto('/restaurants');
  await expect(page.getByRole('heading', { name: marker })).toBeVisible();
  await expect(page.locator('[data-catalog-probe]')).toHaveCount(0);
  expect((await (await page.request.get('/api/shop/orders')).json()).items).toHaveLength(0);
  expect((await (await page.request.get('/api/shop/cart')).json()).items).toHaveLength(0);
});
