import { type NextRequest, NextResponse } from 'next/server';
import { chat } from '@/lib/genie/http';
import { origin as base } from '@/lib/genie/mcp';
import { userPublicSchema } from '@twiggy-genie/shared';
import { z } from 'zod';
import { localPicks } from '@/lib/weather';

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
    res.cookies.set(key, '', { path: '/api/shop', maxAge: 0, httpOnly: true, sameSite: 'strict' });
  return res;
}

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join('/');
  const method = req.method;
  if (!routes[method]?.test(path)) return error('NOT_FOUND', 404);
  const origin = req.headers.get('origin');
  if (
    method !== 'GET' &&
    (!origin ||
      new URL(req.url).protocol + '//' + req.headers.get('host') !== origin ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json')
  )
    return error('FORBIDDEN', 403);
  const logout = path === 'auth/logout';
  const rotate = path === 'auth/refresh';
  const signin = ['auth/register', 'auth/login'].includes(path);
  const token = req.cookies.get(access)?.value;
  const renewal = req.cookies.get(refresh)?.value;
  try {
    if (!signin && !rotate && !logout && !token) return error('UNAUTHORIZED', 401);
    if ((logout || rotate) && !renewal)
      return logout ? revoke(json({ revoked: false })) : error('UNAUTHORIZED', 401);
    if (Number(req.headers.get('content-length')) > (path === 'genie' ? 110000 : 32768))
      return error('VALIDATION_ERROR', 413);
    const body =
      method === 'GET'
        ? undefined
        : logout || rotate
          ? { refreshToken: renewal }
          : await req.json();
    const host = base.parse(process.env.API_BASE_URL ?? 'http://127.0.0.1:4000');
    const tool = path === 'genie';
    const events = path.endsWith('/events');
    const url = new URL('/api/v1/' + (tool ? 'auth/me' : path), host);
    if (!tool && method === 'GET') url.search = req.nextUrl.search;
    const response = await fetch(url, {
      method: tool ? 'GET' : method,
      cache: 'no-store',
      redirect: 'error',
      signal: events
        ? AbortSignal.any([req.signal, AbortSignal.timeout(35000)])
        : AbortSignal.timeout(15000),
      headers: {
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
    return e instanceof SyntaxError || e instanceof z.ZodError
      ? error('VALIDATION_ERROR', 400)
      : error('UNAVAILABLE', 502);
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
