import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { webEnv } from '../../scripts/web-env.mjs';
import { root, secret } from '../fixture.js';
import { startMcpFixture } from '../mcp-fixture.js';

// The optional live case passes Gemini settings only to Next. The API always uses PGlite.
if (!existsSync(resolve(root, 'data/official/dishes.json')))
  throw new Error('Install the official dataset first. See docs/DATA_IMPORT.md.');
const fixture = await startMcpFixture(true);
const server = spawn(
  process.execPath,
  [
    resolve(root, 'node_modules/next/dist/bin/next'),
    'start',
    'apps/web',
    '-H',
    '127.0.0.1',
    '-p',
    '3210',
  ],
  {
    stdio: 'inherit',
    env: {
      ...(process.env.TWIGGY_TEST_LIVE === '1' ? webEnv() : process.env),
      GENIE_DISABLE_MODEL: process.env.TWIGGY_TEST_LIVE === '1' ? '0' : '1',
      GENIE_STATE_SECRET: secret(),
      API_BASE_URL: fixture.apiOrigin,
      MCP_BASE_URL: fixture.origin,
      NEXT_TELEMETRY_DISABLED: '1',
      TWIGGY_DISABLE_WEATHER: process.env.TWIGGY_TEST_WEATHER === '1' ? '0' : '1',
    },
  },
);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => server.kill());
server.on('exit', async (code) => {
  await fixture.close();
  process.exitCode = code ?? 1;
});
