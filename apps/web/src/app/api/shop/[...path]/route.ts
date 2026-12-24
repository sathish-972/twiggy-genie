import { type NextRequest, NextResponse } from 'next/server';
import { chat } from '@/lib/genie/http';
import { origin as base } from '@/lib/genie/mcp';
import { userPublicSchema } from '@twiggy-genie/shared';
import { z } from 'zod';
import { localPicks } from '@/lib/weather';
import { requestSchema } from '@/lib/genie/protocol';
import { isIP } from 'node:net';

export const runtime = 'nodejs';
export const maxDuration = 75;

const session = z.object({
  user: userPublicSchema,
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});
const routes: Record<string, RegExp> = {
  GET: /^(picks|groups(\/[\da-f-]+(\/events)?)?|auth\/me|addresses|cart|restaurants(\/[\w-]+\/menu)?|menu-items|orders(\/[\da-f-]+\/track)?)$/,
  POST: /^(groups(\/join|\/[\da-f-]+\/(invite|items|preview|approve|place))?|auth\/(register|login|refresh|logout)|addresses|cart\/(items(\/[\da-f-]+\/replace)?|coupon)|orders(\/preview|\/[\da-f-]+\/(cancel|reorder))?|genie)$/,
  PATCH:
    /^(groups\/[\da-f-]+\/items\/[\da-f-]+|auth\/me|addresses\/[\da-f-]+|cart\/items\/[\da-f-]+)$/,
  DELETE:
    /^(groups\/[\da-f-]+(\/items\/[\da-f-]+|\/invite)?|addresses\/[\da-f-]+|cart(\/coupon|\/items\/[\da-f-]+)?)$/,
};
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const error = (code: string, status: number) => json({ error: { code } }, status);
const access = 'twiggy-access',
  refresh = 'twiggy-refresh';
function revoke(res: NextResponse) {
  for (const key of [access, refresh])
    res.cookies.set(key, '', {
      path: '/api/shop',
      maxAge: 0,
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.VERCEL === '1',
    });
  return res;
}
async function readBody(req: NextRequest, max: number) {
  const reader = req.body?.getReader();
  if (!reader) throw new SyntaxError();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > max) {
      await reader.cancel();
      throw new RangeError();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const requested = (await params).path.join('/');
  const method = req.method;
  // Bootstrap is public only for detecting an absent session. Profile data
  // always comes from the authenticated API and refresh stays a same-origin POST.
  const bootstrap = method === 'GET' && requested === 'auth/session';
  const path = bootstrap ? 'auth/me' : requested;
  if (!routes[method]?.test(path)) return error('NOT_FOUND', 404);
  const origin = req.headers.get('origin');
  const hosted = process.env.VERCEL === '1';
  const clientOrigin = hosted
    ? process.env.WEB_ORIGIN
    : new URL(req.url).protocol + '//' + req.headers.get('host');
  if (
    hosted &&
    (!clientOrigin?.startsWith('https://') ||
      'https://' + req.headers.get('host') !== clientOrigin ||
      !process.env.API_BASE_URL?.startsWith('https://') ||
      !process.env.MCP_BASE_URL?.startsWith('https://') ||
      (process.env.GENIE_STATE_SECRET?.length ?? 0) < 32 ||
      (process.env.SERVICE_PROXY_SECRET?.length ?? 0) < 32)
  )
    return error('UNAVAILABLE', 503);
  if (
    method !== 'GET' &&
    (!origin ||
      clientOrigin !== origin ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json')
  )
    return error('FORBIDDEN', 403);
  const logout = path === 'auth/logout';
  const rotate = path === 'auth/refresh';
  const signin = ['auth/register', 'auth/login'].includes(path);
  const token = req.cookies.get(access)?.value;
  const renewal = req.cookies.get(refresh)?.value;
  try {
    if (bootstrap && !token) return json(renewal ? { renew: true } : null);
    if (!signin && !rotate && !logout && !token) return error('UNAUTHORIZED', 401);
    if ((logout || rotate) && !renewal)
      return logout ? revoke(json({ revoked: false })) : error('UNAUTHORIZED', 401);
    const max = path === 'genie' ? 110000 : 32768;
    if (Number(req.headers.get('content-length')) > max) return error('VALIDATION_ERROR', 413);
    const body =
      method === 'GET'
        ? undefined
        : logout || rotate
          ? { refreshToken: renewal }
          : await readBody(req, max);
    const host = base.parse(process.env.API_BASE_URL ?? 'http://127.0.0.1:4000');
    const tool = path === 'genie';
    const events = path.endsWith('/events');
    const proxy = hosted && process.env.SERVICE_PROXY_SECRET;
    const ip = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
    const charge = tool && proxy && requestSchema.parse(body).mode === 'chat';
    const url = new URL('/api/v1/' + (tool ? (charge ? 'auth/genie' : 'auth/me') : path), host);
    if (!tool && method === 'GET') url.search = req.nextUrl.search;
    const response = await fetch(url, {
      method: tool ? 'GET' : method,
      cache: 'no-store',
      redirect: 'error',
      signal: events
        ? AbortSignal.any([req.signal, AbortSignal.timeout(35000)])
        : AbortSignal.timeout(15000),
      headers: {
        ...(proxy && { 'x-twiggy-proxy': proxy }),
        ...(proxy && ip && isIP(ip) && { 'x-twiggy-visitor': ip }),
        'content-type': 'application/json',
        ...(!signin && !rotate && !logout ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: tool ? undefined : JSON.stringify(body),
    });
    if (events && response.ok)
      return new Response(response.body, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'private, no-store, no-transform',
          'X-Accel-Buffering': 'no',
        },
      });
    const data = await response.json();
    if (bootstrap && response.status === 401) return json(renewal ? { renew: true } : null);
    if (logout) return revoke(json({ revoked: response.ok }));
    if (!response.ok) return error(data?.error?.code ?? 'INTERNAL_ERROR', response.status);
    if (tool) return chat(req, body, data, token!, host);
    if (path === 'picks') return json(await localPicks(data));
    if (signin || rotate) {
      const auth = session.parse(data);
      const res = json(auth.user);
      const options = {
        httpOnly: true,
        secure:
          origin?.startsWith('https:') ||
          !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? ''),
        sameSite: 'strict' as const,
        path: '/api/shop',
      };
      res.cookies.set(access, auth.accessToken, { ...options, maxAge: 900 });
      res.cookies.set(refresh, auth.refreshToken, { ...options, maxAge: 604800 });
      return res;
    }
    return json(data, response.status);
  } catch (e) {
    if (logout) return revoke(json({ revoked: false }));
    if (e instanceof RangeError) return error('VALIDATION_ERROR', 413);
    return e instanceof SyntaxError || e instanceof z.ZodError
      ? error('VALIDATION_ERROR', 400)
      : error('UNAVAILABLE', 502);
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
