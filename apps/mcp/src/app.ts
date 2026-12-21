import express, { type Express } from 'express';
import { DEFAULT_PORTS, type HealthResponse } from '@twiggy-genie/shared';

export function createMcpBootstrapApp(): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    const payload: HealthResponse = {
      status: 'ok',
      service: 'mcp',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    };
    res.json(payload);
  });

  // Streamable HTTP /mcp endpoint and tool registrations will be implemented in Phase 4
  // after verifying the installed @modelcontextprotocol/* v2 APIs.
  app.post('/mcp', (_req, res) => {
    res.status(501).json({
      error: {
        code: 'NOT_IMPLEMENTED',
        message: 'MCP Streamable HTTP endpoint is scheduled for Phase 4.',
      },
    });
  });

  return app;
}

export function resolvePort(): number {
  const raw = process.env.PORT ?? process.env.MCP_PORT ?? String(DEFAULT_PORTS.MCP);
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_PORTS.MCP;
}
