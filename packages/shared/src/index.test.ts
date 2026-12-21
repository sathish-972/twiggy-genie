import { describe, expect, it } from 'vitest';
import { DEFAULT_PORTS, healthResponseSchema } from './index.js';

describe('@twiggy-genie/shared bootstrap', () => {
  it('defines expected local development ports', () => {
    expect(DEFAULT_PORTS.WEB).toBe(3000);
    expect(DEFAULT_PORTS.API).toBe(4000);
    expect(DEFAULT_PORTS.MCP).toBe(4001);
  });

  it('validates health response payloads', () => {
    const parsed = healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    });
    expect(parsed.status).toBe('ok');
  });
});
