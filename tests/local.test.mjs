import { expect, it, vi } from 'vitest';
import { cityCenters, mealTime, picksFor } from '@twiggy-genie/shared';
import { createWeather, decodeWeather } from '../apps/web/src/lib/weather.ts';
import { startMcpFixture } from './mcp-fixture.ts';
import { existsSync } from 'node:fs';

it('selects all five meal periods by Kolkata time across midnight', () => {
  const time = (clock) => mealTime(new Date('2026-12-24T' + clock + ':00+05:30'));
  for (const [at, meal] of [
    ['04:59', 'Late night'],
    ['05:00', 'Breakfast'],
    ['10:59', 'Breakfast'],
    ['11:00', 'Lunch'],
    ['16:00', 'Evening snacks'],
    ['19:00', 'Dinner'],
    ['22:59', 'Dinner'],
    ['23:00', 'Late night'],
    ['00:00', 'Late night'],
  ])
    expect(time(at)).toBe(meal);
});
const reading = (temp, code, age = 0) => ({
  current: { time: Math.floor(Date.now() / 1000) - age, temperature_2m: temp, weather_code: code },
});
it('ranks real input rows by heat, cold or precipitation and drops unknown or stale readings', () => {
  const dishes = ['Salad', 'Dal', 'Vada Pav'].map((name, id) => ({ id, name, rating: 4 }));
  for (const [t, c, kind, id] of [
    [31, 1, 'hot', 0],
    [18, 0, 'cold', 1],
    [31, 61, 'rain', 2],
  ]) {
    const w = decodeWeather(reading(t, c));
    expect(w.kind).toBe(kind);
    expect(picksFor(dishes, 'Dinner', w.kind)).toEqual([dishes[id]]);
  }
  expect(decodeWeather(reading(25, 2)).kind).toBeUndefined();
  expect(decodeWeather(reading(25, 99)).kind).toBe('rain');
  for (const bad of [undefined, {}, reading(25, 1, 1900), reading(25, 1, -500), reading(25, 100)])
    expect(decodeWeather(bad)).toBeNull();
});
it('uses trusted coordinates only, coalesces concurrent requests, caches failures and bounds requests', async () => {
  const read = vi.fn(async (url, options) => {
    expect(url.origin).toBe('https://api.open-meteo.com');
    expect(options.signal).toBeInstanceOf(AbortSignal);
    return Response.json(reading(32, 1));
  });
  const weather = createWeather(read);
  expect(await weather('https://invalid.example/')).toBeNull();
  expect(await weather('__proto__')).toBeNull();
  for (const [city, [, , lat, lon]] of Object.entries(cityCenters)) {
    const [a, b] = await Promise.all([weather(city), weather(city)]);
    expect(a.kind).toBe('hot');
    expect(b).toEqual(a);
    const url = read.mock.lastCall[0];
    expect(url.searchParams.get('latitude')).toBe(String(lat));
    expect(url.searchParams.get('longitude')).toBe(String(lon));
    expect(await weather(city)).toEqual(a);
  }
  expect(read).toHaveBeenCalledTimes(6);
  const fail = vi.fn(async () => {
    throw new DOMException('timeout', 'TimeoutError');
  });
  const offline = createWeather(fail);
  expect(await offline('Pune')).toBeNull();
  expect(await offline('Pune')).toBeNull();
  expect(fail).toHaveBeenCalledTimes(1);
});
it.skipIf(!existsSync('data/official/dishes.json'))(
  'serves only open, profile-compatible official dishes at the saved budget',
  async () => {
    const app = await startMcpFixture(true);
    try {
      const token = await app.token({ diet: 'veg', allergens: ['peanut'], budget: 400 });
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      const get = async () => {
        const res = await fetch(app.apiOrigin + '/api/v1/picks', { headers });
        expect(res.status).toBe(200);
        return res.json();
      };
      const picks = await get();
      expect(picks.items.length).toBeGreaterThan(0);
      for (const item of [...picks.items, ...picks.hot, ...picks.cold, ...picks.rain]) {
        const row = (
          await app.db.query(
            'SELECT d.price_paise,d.diet_type,d.allergens,d.is_available,r.is_open,r.city,d.data_source,r.delivery_fee_paise FROM menu_items d JOIN restaurants r ON d.restaurant_id=r.id WHERE d.id=$1',
            [item.id],
          )
        ).rows[0];
        expect(row).toMatchObject({
          city: 'Bengaluru',
          is_available: true,
          is_open: true,
          data_source: 'official',
          price_paise: item.pricePaise,
        });
        expect(['veg', 'vegan']).toContain(row.diet_type);
        expect(row.allergens).not.toContain('peanut');
        expect(item.pricePaise + row.delivery_fee_paise).toBeLessThanOrEqual(40000);
      }
      const changed = await fetch(app.apiOrigin + '/api/v1/auth/me', {
        headers,
        method: 'PATCH',
        body: JSON.stringify({ defaultBudgetPaise: 100 }),
      });
      expect(changed.status).toBe(200);
      expect(await get()).toMatchObject({ items: [], hot: [], cold: [], rain: [] });
    } finally {
      await app.close();
    }
  },
  90000,
);
