import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import { ApiError, type Services } from './server.js';
import { authenticated, mountAuth } from './auth.js';
import { mountAddresses } from './addresses.js';
import { mountCatalog } from './catalog.js';
import { mountCart } from './cart.js';
import { mountCheckout } from './checkout.js';
import { mountOrders } from './orders.js';
import { mountGroups } from './groups.js';
import helmet from 'helmet';
import cors from 'cors';
import { DEFAULT_PORTS, type HealthResponse } from '@twiggy-genie/shared';

export function createApp(services?: Services): Express {
  const app = express();

  const allowedOrigins = services?.config.CORS_ALLOWED_ORIGINS ?? [
    `http://localhost:${DEFAULT_PORTS.WEB}`,
  ];
  app.disable('x-powered-by');
  app.set('json escape', true);
  app.use((req, res, next) => {
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.set('X-Request-ID', requestId).set('Cache-Control', 'no-store');
    const start = Date.now();
    if (services && services.config.NODE_ENV !== 'test')
      res.on('finish', () => {
        console.info(
          JSON.stringify({
            requestId,
            method: req.method,
            status: res.statusCode,
            durationMs: Date.now() - start,
          }),
        );
      });
    next();
  });
  const limiter = (limit: number) =>
    rateLimit({
      windowMs: services?.config.RATE_LIMIT_WINDOW_MS ?? 60000,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (_req, _res, next) => next(new ApiError('RATE_LIMITED', 429)),
    });

  app.use(helmet());
  app.use(limiter(services?.config.RATE_LIMIT_MAX_REQUESTS ?? 120));
  app.use((req, _res, next) => {
    const origin = req.headers.origin;
    next(origin && !allowedOrigins.includes(origin) ? new ApiError('FORBIDDEN', 403) : undefined);
  });
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    const payload: HealthResponse = {
      status: 'ok',
      service: 'api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    };
    res.json(payload);
  });

  if (services) {
    const route = authenticated(services);
    mountAuth(app, services, route, limiter(services.config.AUTH_RATE_LIMIT_MAX_REQUESTS));
    mountAddresses(app, route);
    mountCatalog(app, route);
    mountCart(app, route);
    mountCheckout(app, route);
    mountOrders(app, route);
    mountGroups(app, route);
  }
  app.use((_req, _res, next) => next(new ApiError('NOT_FOUND', 404)));
  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    let failure = new ApiError('INTERNAL_ERROR', 500);
    if (err instanceof ApiError) failure = err;
    else if (
      err instanceof ZodError ||
      err?.type === 'entity.parse.failed' ||
      err instanceof URIError
    )
      failure = new ApiError('VALIDATION_ERROR', 400);
    else if (err?.type === 'entity.too.large') failure = new ApiError('VALIDATION_ERROR', 413);
    else if (['23001', '23503', '23505', '55P03'].includes(err?.code))
      failure = new ApiError('CONFLICT');
    else if (['22021', '22P05', '23514'].includes(err?.code))
      failure = new ApiError('VALIDATION_ERROR', 400);
    res.status(failure.status).json({
      error: {
        code: failure.code,
        message: failure.code.toLowerCase().replaceAll('_', ' '),
        requestId: res.locals.requestId,
      },
    });
  };
  app.use(errors);
  return app;
}

export function resolvePort(): number {
  const raw = process.env.PORT ?? process.env.API_PORT ?? String(DEFAULT_PORTS.API);
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PORTS.API;
}
