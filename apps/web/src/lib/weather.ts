import { cityCenters, type Picks, type WeatherKind, type LocalDish } from '@twiggy-genie/shared';
import { z } from 'zod';

type Weather = Picks['weather'];
const current = z.object({
  current: z.object({
    time: z.number().int(),
    temperature_2m: z.number().min(-80).max(65),
    weather_code: z.number().int(),
  }),
});
function describe(code: number) {
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if ([45, 48].includes(code)) return 'Fog';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Drizzle';
  if ([61, 63, 65, 66, 67].includes(code)) return 'Rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Snow';
  if ([80, 81, 82].includes(code)) return 'Rain showers';
  if ([95, 96, 99].includes(code)) return 'Thunderstorm';
  return null;
}
export function decodeWeather(body: unknown, now = Date.now()): Weather {
  const data = current.safeParse(body);
  if (!data.success) return null;
  const { weather_code: code, time, temperature_2m: temperature } = data.data.current;
  const condition = describe(code);
  const age = now - time * 1000;
  if (!condition || age > 30 * 60000 || age < -60000) return null;
  const kind: WeatherKind | undefined = [
    'Rain',
    'Rain showers',
    'Drizzle',
    'Thunderstorm',
  ].includes(condition)
    ? 'rain'
    : temperature >= 30
      ? 'hot'
      : temperature <= 18
        ? 'cold'
        : undefined;
  return { time, temperature, condition, kind };
}
// Server-only cache, shared across customers by city. Never cache personal results.
export function createWeather(read: typeof fetch) {
  const cache = new Map<string, { until: number; value: Promise<Weather> }>();
  return async (city: string) => {
    if (!Object.hasOwn(cityCenters, city)) return null;
    const cached = cache.get(city);
    if (cached && cached.until > Date.now()) return cached.value;
    const [, , lat, lon] = cityCenters[city]!;
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      current: 'temperature_2m,weather_code',
      timeformat: 'unixtime',
    }).toString();
    const load = async () => {
      try {
        const res = await read(url, {
          signal: AbortSignal.timeout(3000),
          cache: 'no-store',
          redirect: 'error',
        });
        return res.ok ? decodeWeather(await res.json()) : null;
      } catch {
        return null;
      }
    };
    const value = load();
    const entry = { until: Date.now() + 30000, value };
    cache.set(city, entry);
    const result = await value;
    if (result) entry.until = Math.min(Date.now() + 10 * 60000, result.time * 1000 + 30 * 60000);
    return result;
  };
}
const weatherFor = createWeather((url, init) => fetch(url, init));
export async function localPicks(
  input: Pick<Picks, 'items' | 'city' | 'meal'> & Record<WeatherKind, LocalDish[]>,
): Promise<Picks> {
  const { items, city, meal } = input;
  const weather = process.env.TWIGGY_DISABLE_WEATHER === '1' ? null : await weatherFor(city);
  return { items, city, meal, weather, weatherItems: weather?.kind ? input[weather.kind] : [] };
}
