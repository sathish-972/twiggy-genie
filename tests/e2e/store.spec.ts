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

async function expandActivity(page: Page, tool: string) {
  const group = page
    .locator('details')
    .filter({ hasText: 'View tool activity' })
    .filter({ hasText: tool })
    .first();
  const summary = group.locator('summary').filter({ hasText: 'View tool activity' });
  const row = group.locator('summary').filter({ hasText: tool }).first();
  await expect(summary).toBeVisible();
  await expect(group).toHaveJSProperty('open', false);
  await expect(row).toBeHidden();
  await summary.press('Enter');
  await expect(row).toBeVisible();
  return row;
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
  const response = page.getByText('Which option would you like?', { exact: true });
  const dish = page.locator('main a[href^="/restaurants/"]').first();
  const activity = page.locator('summary').filter({ hasText: 'View tool activity' }).first();
  await expect(response).toBeInViewport();
  await expect(dish).toBeInViewport();
  await expect(page.locator('main section').getByRole('button', { name: 'View cart', exact: true }))
    .toBeInViewport({ ratio: 1 });
  await expect(activity).toBeVisible();
  expect((await response.boundingBox())!.y).toBeLessThan((await dish.boundingBox())!.y);
  expect((await dish.boundingBox())!.y).toBeLessThan((await activity.boundingBox())!.y);
  await shot(page, 'genie-mobile-picks');
  const search = await expandActivity(page, 'search_restaurants');
  await search.click();
  await expect(page.getByText(/Time includes network/)).toBeVisible();
  await page.getByText(/Time includes network/).scrollIntoViewIfNeeded();
  await shot(page, 'genie-mobile-activity');
  await activity.click();
  await expect(search).toBeHidden();
  await fits(page);
  await dish.click();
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
  await expect(response).toBeInViewport();
  await expect(dish).toBeInViewport();
  await expect(search).toBeHidden();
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
    class Recognition {
      onresult?: (e: unknown) => void;
      onend?: () => void;
      start() {
        this.onresult?.({ results: [Object.assign([{ transcript: 'हाँ' }], { isFinal: true })] });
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
        speak(message: SpeechSynthesisUtterance) {
          document.documentElement.dataset.spoken = 'true';
          message.dispatchEvent(new Event('start'));
          message.dispatchEvent(new Event('end'));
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
  // Reload only after the acknowledged turn has been saved.
  await expect(page.getByText('Cart updated.', { exact: true })).toBeVisible();
  await expandActivity(page, 'add_to_cart');
  await page.reload();
  await expandActivity(page, 'add_to_cart');
  await button(page, 'Voice output').click();
  await button(page, 'Review with Genie').click();
  await expect(button(page, 'Yes, place order')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-spoken', 'true');
  await button(page, 'Hands-free').click();
  await button(page, 'Voice input').click();
  await expect(page.getByLabel('Message Genie')).toHaveValue('हाँ');
  await expect(page.locator('summary').filter({ hasText: 'place_order' })).toHaveCount(0);
  expect((await (await page.request.get('/api/shop/orders')).json()).items).toHaveLength(0);
  await button(page, 'Send message').click();
  await expect(page.getByText(/Order placed\. Payment/)).toBeVisible();
  await expect(page.locator('summary').filter({ hasText: 'place_order' })).toHaveCount(1);
  await expect(page.getByText(/Live · #/)).toBeVisible();
  await expandActivity(page, 'track_order');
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
test('Voice playback, stop, mute, language and hands-free sessions stay independent', async ({ page }) => {
  await page.addInitScript(() => {
    const root = () => document.documentElement.dataset;
    const bus = new EventTarget();
    // Browser-native voice setters reject the plain test voice records below.
    class Utterance {
      onstart?: () => void;
      onend?: () => void;
      onerror?: (event: Event) => void;
      dispatchEvent(event: Event) {
        if (event.type === 'start') this.onstart?.();
        if (event.type === 'end') this.onend?.();
        if (event.type === 'error') this.onerror?.(event);
      }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance });
    let spoken: SpeechSynthesisUtterance | undefined;
    let voices: { name: string; lang: string; voiceURI: string; localService: boolean }[] = [];
    const engine = Object.assign(bus, {
      paused: true,
      resume() { engine.paused = false; },
      getVoices() { return voices; },
      speak(m: SpeechSynthesisUtterance) {
        spoken = m;
        root().playCount = String(Number(root().playCount || 0) + 1);
        root().voice = m.voice?.voiceURI ?? 'default';
        root().level = String(m.volume);
        root().resumed = String(!engine.paused);
        m.dispatchEvent(new Event('start'));
      },
      cancel() {
        const old = spoken;
        spoken = undefined;
        if (old) {
          root().stops = String(Number(root().stops || 0) + 1);
          old.dispatchEvent(new Event('error'));
        }
      },
    });
    Object.defineProperty(window, 'speechSynthesis', { value: engine });
    window.addEventListener('load-voices', () => {
      voices = ['en-US', 'en-IN', 'hi-IN'].map((lang) => ({
        name: lang, lang, voiceURI: lang, localService: true,
      }));
      engine.dispatchEvent(new Event('voiceschanged'));
    });
    window.addEventListener('speech-error', () =>
      spoken?.dispatchEvent(Object.assign(new Event('error'), { error: 'not-allowed' })),
    );
    window.addEventListener('speech-end', () => spoken?.dispatchEvent(new Event('end')));
    const session: { current?: Recognition } = {};
    class Recognition {
      onresult?: (e: unknown) => void;
      onend?: () => void;
      onerror?: (e: { error: string }) => void;
      start() { session.current = this; }
      deliver(isFinal: boolean) {
        this.onresult?.({ results: [Object.assign([{ transcript: 'No' }], { isFinal })] });
      }
      abort() { this.deliver(true); this.onend?.(); }
    }
    Object.defineProperty(window, 'SpeechRecognition', { value: Recognition });
    window.addEventListener('interim', () => session.current?.deliver(false));
    window.addEventListener('final', () => session.current?.deliver(true));
    window.addEventListener('mic-error', () => session.current?.onerror?.({ error: 'no-speech' }));
    window.addEventListener('ended', () => session.current?.onend?.());
  });
  await account(page);
  await link(page, 'Genie').click();
  const html = page.locator('html');
  const event = (name: string) => page.evaluate((s) => window.dispatchEvent(new Event(s)), name);
  await expect(button(page, 'Auto-speak')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Hands-free')).toHaveAttribute('aria-pressed', 'false');
  await event('load-voices');
  await page.locator('main section').getByRole('button', { name: 'View cart', exact: true }).click();
  const play = button(page, 'Play response');
  await expect(play).toBeEnabled();
  await expect(play).toHaveText('');
  await play.focus();
  await expect(page.getByRole('tooltip')).toHaveText('Play response');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
  await play.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Play response');
  expect(await html.getAttribute('data-play-count')).toBeNull();
  await play.click();
  await expect(page.getByText('Speaking…', { exact: true })).toBeVisible();
  await expect(html).toHaveAttribute('data-voice', 'en-IN');
  await expect(html).toHaveAttribute('data-resumed', 'true');
  await expect(button(page, 'Voice input')).toBeDisabled();
  await button(page, 'Stop playback').click();
  await expect(html).toHaveAttribute('data-stops', '1');
  await button(page, 'Auto-speak').click();
  await page.getByLabel('Conversation language').selectOption('hi');
  await page.locator('main section').getByRole('button', { name: 'View cart', exact: true }).click();
  await expect(html).toHaveAttribute('data-voice', 'hi-IN');
  await expect(html).toHaveAttribute('data-play-count', '2');
  await button(page, 'Mute').click();
  await expect(html).toHaveAttribute('data-stops', '2');
  await expect(button(page, 'Voice output')).toBeDisabled();
  await page.locator('main section').getByRole('button', { name: 'View cart', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play response' })).toHaveCount(3);
  await expect(html).toHaveAttribute('data-play-count', '2');
  await button(page, 'Unmute').click();
  await button(page, 'Auto-speak').click();
  await page.getByLabel('Conversation language').selectOption('hinglish');
  await button(page, 'Voice settings').click();
  await page.getByLabel(/Playback voice/).selectOption('en-US');
  await page.getByRole('slider').press('Home');
  await button(page, 'Test voice').click();
  await expect(html).toHaveAttribute('data-voice', 'en-US');
  await expect(html).toHaveAttribute('data-level', '0.05');
  await event('speech-end');
  await expect(button(page, 'Test voice')).toBeEnabled();
  await page.keyboard.press('Escape');
  await button(page, 'Voice output').click();
  await event('speech-error');
  await expect(page.getByText(/Audio was blocked/)).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  await fits(page);
  await expect(page.locator('main section').getByRole('button', { name: 'View cart', exact: true }))
    .toBeInViewport({ ratio: 1 });
  await button(page, 'Hands-free').click();
  const sources: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/shop/genie')) sources.push(r.postDataJSON().source);
  });
  await button(page, 'Voice input').click();
  await expect(page.getByRole('status').filter({ hasText: 'Listening' })).toBeVisible();
  await event('interim');
  await button(page, 'Stop listening').click();
  await event('ended');
  await expect(page.getByLabel('Message Genie')).toHaveValue('');
  await button(page, 'Voice input').click();
  await event('final');
  await event('mic-error');
  await event('ended');
  await expect(page.getByText(/No speech detected/)).toBeVisible();
  await button(page, 'Voice input').click();
  await event('interim');
  await event('final');
  await event('final');
  expect(sources).toHaveLength(0);
  const request = page.waitForRequest((r) => r.url().endsWith('/api/shop/genie'));
  await event('ended');
  await event('ended');
  expect((await request).postDataJSON()).toMatchObject({ text: 'No', source: 'voice-auto' });
  await expect(button(page, 'Voice input')).toBeEnabled();
  expect(sources).toEqual(['voice-auto']);
  await fits(page);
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
