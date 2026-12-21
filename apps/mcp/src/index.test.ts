import { describe, expect, it } from 'vitest';
import { createMcpBootstrapApp, resolvePort } from './app.js';

describe('@twiggy-genie/mcp bootstrap', () => {
  it('creates an Express bootstrap app instance', () => {
    const app = createMcpBootstrapApp();
    expect(typeof app).toBe('function');
  });

  it('defaults to port 4001 when env vars are unset', () => {
    const prevPort = process.env.PORT;
    const prevMcpPort = process.env.MCP_PORT;
    delete process.env.PORT;
    delete process.env.MCP_PORT;
    try {
      expect(resolvePort()).toBe(4001);
    } finally {
      if (prevPort !== undefined) process.env.PORT = prevPort;
      if (prevMcpPort !== undefined) process.env.MCP_PORT = prevMcpPort;
    }
  });
});
