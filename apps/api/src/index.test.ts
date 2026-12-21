import { describe, expect, it } from 'vitest';
import { createApp, resolvePort } from './app.js';

describe('@twiggy-genie/api bootstrap', () => {
  it('creates an Express app instance', () => {
    const app = createApp();
    expect(typeof app).toBe('function');
  });

  it('defaults to port 4000 when env vars are unset', () => {
    const prevPort = process.env.PORT;
    const prevApiPort = process.env.API_PORT;
    delete process.env.PORT;
    delete process.env.API_PORT;
    try {
      expect(resolvePort()).toBe(4000);
    } finally {
      if (prevPort !== undefined) process.env.PORT = prevPort;
      if (prevApiPort !== undefined) process.env.API_PORT = prevApiPort;
    }
  });
});
