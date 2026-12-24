import express, { type Express, type ErrorRequestHandler } from 'express';
import { isIP } from 'node:net';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  DEFAULT_PORTS,
  REQUIRED_API_ENDPOINTS,
  REQUIRED_MCP_ENDPOINT,
  evalTokenRequestSchema,
  evalTokenResponseSchema,
  type HealthResponse,
} from '@twiggy-genie/shared';
import { Commerce, CommerceError } from './commerce.js';
import { toolServer } from './tools.js';

const loopback = ['localhost', '127.0.0.1', '[::1]'];
const origin = z.url().refine((value) => {
  const u = new URL(value);
  return (
    value === u.origin &&
    (u.protocol === 'https:' || (u.protocol === 'http:' && loopback.includes(u.hostname)))
  );
});
const settings = z.object({
  API_BASE_URL: origin.default('http://127.0.0.1:4000'),
  MCP_BASE_URL: origin.optional(),
  SERVICE_PROXY_SECRET: z.string().min(32).optional(),
  RAILWAY_PUBLIC_DOMAIN: z
    .string()
    .regex(/^[a-z0-9.-]+$/)
    .optional(),
  MCP_ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((v) => v.split(',').map((s) => s.trim()))
    .pipe(z.array(origin)),
});
const identity = z.object({ id: z.uuid() });
const bearer = /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i;

export function createMcpBootstrapApp(env: NodeJS.ProcessEnv = process.env): Express {
  const parsed = settings.safeParse(env);
  if (!parsed.success) throw new Error('Invalid MCP service origins.');
  const config = parsed.data;
  const external = config.MCP_BASE_URL && new URL(config.MCP_BASE_URL);
  if (
    env.NODE_ENV === 'production' &&
    (!external ||
      external.protocol !== 'https:' ||
      !config.API_BASE_URL.startsWith('https://') ||
      !config.SERVICE_PROXY_SECRET ||
      config.MCP_ALLOWED_ORIGINS.some((value) => !value.startsWith('https://')) ||
      (config.RAILWAY_PUBLIC_DOMAIN && external.host !== config.RAILWAY_PUBLIC_DOMAIN))
  )
    throw new Error('Invalid production gateway configuration.');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.get('/health', (_req, res) => {
    const payload: HealthResponse = {
      status: 'ok',
      service: 'mcp',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    };
    res.set('Cache-Control', 'no-store').json(payload);
  });
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store').set('X-Content-Type-Options', 'nosniff');
    const host = req.headers.host?.toLowerCase();
    const local =
      env.NODE_ENV !== 'production' &&
      loopback.some((name) => host === name + ':' + req.socket.localPort);
    const from = req.headers.origin;
    if (
      (config.RAILWAY_PUBLIC_DOMAIN && req.get('x-forwarded-proto') !== 'https') ||
      (!local && (!external || host !== external.host)) ||
      (from && from !== config.MCP_BASE_URL && !config.MCP_ALLOWED_ORIGINS.includes(from))
    ) {
      throw new CommerceError('FORBIDDEN', 403);
    }
    if (from) {
      res.vary('Origin');
      res.set('Access-Control-Allow-Origin', from);
      res.set(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id, MCP-Method, MCP-Name, Last-Event-ID',
      );
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Expose-Headers', 'WWW-Authenticate, MCP-Protocol-Version');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  function commerce(ip?: string, header?: string) {
    const key = config.SERVICE_PROXY_SECRET;
    const visitor = config.RAILWAY_PUBLIC_DOMAIN && key && ip && isIP(ip) ? { key, ip } : undefined;
    return new Commerce(config.API_BASE_URL, header, visitor);
  }

  app.post(REQUIRED_API_ENDPOINTS.EVAL_TOKEN, async (req, res) => {
    z.strictObject({}).parse(req.query);
    const profile = evalTokenRequestSchema.parse(req.body);
    const api = commerce(req.get('x-real-ip'));
    res.json(
      await api.request(
        REQUIRED_API_ENDPOINTS.EVAL_TOKEN,
        evalTokenResponseSchema,
        'POST',
        profile,
      ),
    );
  });

  app.all(REQUIRED_MCP_ENDPOINT, async (req, res) => {
    const header = req.headers.authorization;
    if (!header || !bearer.test(header)) throw new CommerceError('UNAUTHORIZED', 401);
    z.strictObject({}).parse(req.query);
    const api = commerce(req.get('x-real-ip'), header);
    // Validate even initialization, discovery and notifications. The API also
    // authenticates each commerce operation and checks live session revocation.
    await api.request('/api/v1/auth/me', identity);
    if (req.method !== 'POST') {
      res.set('Allow', 'POST, OPTIONS').sendStatus(405);
      return;
    }
    if (!req.is('application/json')) throw new CommerceError('JSON_REQUIRED', 415);
    const handler = createMcpHandler(() => toolServer(api), { legacy: 'stateless' });
    try {
      await toNodeHandler(handler)(req, res, req.body);
    } finally {
      await handler.close();
    }
  });
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    const failure =
      error instanceof CommerceError
        ? error
        : error?.type === 'entity.too.large'
          ? new CommerceError('VALIDATION_ERROR', 413)
          : error instanceof z.ZodError || error instanceof SyntaxError
            ? new CommerceError('VALIDATION_ERROR', 400)
            : new CommerceError('INTERNAL_ERROR', 500);
    if (failure.status === 401) res.set('WWW-Authenticate', 'Bearer realm="twiggy-genie"');
    res.status(failure.status).json({ error: { code: failure.code } });
  };
  app.use(errors);
  return app;
}

export function resolvePort(): number {
  const raw = process.env.PORT ?? process.env.MCP_PORT ?? String(DEFAULT_PORTS.MCP);
  return z.coerce.number().int().min(1).max(65535).parse(raw);
}
