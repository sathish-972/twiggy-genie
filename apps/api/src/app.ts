import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { DEFAULT_PORTS, type HealthResponse } from '@twiggy-genie/shared';

export function createApp(): Express {
  const app = express();

  const allowedOrigins = (
    process.env.CORS_ALLOWED_ORIGINS ?? `http://localhost:${DEFAULT_PORTS.WEB}`
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(helmet());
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

  return app;
}

export function resolvePort(): number {
  const raw = process.env.PORT ?? process.env.API_PORT ?? String(DEFAULT_PORTS.API);
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PORTS.API;
}
