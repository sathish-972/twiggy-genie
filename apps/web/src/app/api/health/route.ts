import { origin } from '@/lib/genie/mcp';

export const dynamic = 'force-dynamic';
export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const api = origin.parse(process.env.API_BASE_URL);
    const mcp = origin.parse(process.env.MCP_BASE_URL);
    if (process.env.VERCEL === '1' && (api.protocol !== 'https:' || mcp.protocol !== 'https:' ||
        !process.env.GOOGLE_GENERATIVE_AI_API_KEY || !process.env.WEB_ORIGIN ||
        process.env.NEXT_PUBLIC_MCP_URL !== mcp.origin ||
        (process.env.SERVICE_PROXY_SECRET?.length ?? 0) < 32 ||
        (process.env.GENIE_STATE_SECRET?.length ?? 0) < 32))
      throw new Error('Configuration unavailable');
    await Promise.all([new URL('/ready', api), new URL('/health', mcp)].map(async (url) => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(12000), cache: 'no-store', redirect: 'error',
      });
      if (!response.ok || (await response.json()).status !== 'ok') throw new Error('Unavailable');
    }));
    return Response.json({ status: 'ok' }, { headers });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers });
  }
}
