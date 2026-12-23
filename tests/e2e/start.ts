import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from '../fixture.js';
import { startMcpFixture } from '../mcp-fixture.js';

// Never connect browser tests to the hosted database or load the API's environment file.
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
      ...process.env,
      API_BASE_URL: fixture.apiOrigin,
      MCP_BASE_URL: fixture.origin,
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => server.kill());
server.on('exit', async (code) => {
  await fixture.close();
  process.exitCode = code ?? 1;
});
