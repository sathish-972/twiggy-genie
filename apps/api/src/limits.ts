import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { ApiError, type Config } from './server.js';

export function trustedProxy(req: Request, config?: Config) {
  const value = Buffer.from(req.get('x-twiggy-proxy') ?? '');
  const key = Buffer.from(config?.SERVICE_PROXY_SECRET ?? '');
  return key.length > 0 && key.length === value.length && timingSafeEqual(key, value);
}

// Never trust an arbitrary forwarded chain. Only our authenticated reverse
// proxies can attribute a request to a different end user than Railway sees.
export function clientKey(req: Request, config?: Config) {
  const visitor = trustedProxy(req, config) ? req.get('x-twiggy-visitor') : undefined;
  const edge = config?.RAILWAY_PUBLIC_DOMAIN ? req.get('x-real-ip') : undefined;
  const ip =
    visitor && isIP(visitor) ? visitor : edge && isIP(edge) ? edge : req.socket.remoteAddress;
  return ipKeyGenerator(ip ?? '127.0.0.1');
}

// The API is the single admission point across all serverless web instances.
// One API replica. Restart resets these counters, never an order or a quote.
export function genieBudget(config: Config) {
  const users = new Map<string, number>();
  let minute = 0,
    day = 0,
    burst = 0,
    daily = 0;
  return (userId: string, now = Date.now()) => {
    const current = Math.floor(now / 60000);
    if (current !== minute) {
      minute = current;
      users.clear();
      burst = 0;
    }
    const date = Math.floor(now / 86400000);
    if (date !== day) {
      day = date;
      daily = 0;
    }
    const count = users.get(userId) ?? 0;
    if (
      count >= config.GENIE_USER_TURNS_PER_MINUTE ||
      burst >= config.GENIE_TOTAL_TURNS_PER_MINUTE ||
      daily >= config.GENIE_TOTAL_TURNS_PER_DAY
    )
      throw new ApiError('RATE_LIMITED', 429);
    burst++;
    daily++;
    users.set(userId, count + 1);
  };
}
