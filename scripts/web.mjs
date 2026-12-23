import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { webEnv } from './web-env.mjs';

const cmd = process.argv[2];
if (!['start', 'dev'].includes(cmd)) throw new Error('Invalid web command');
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, cmd, '--port', '3000', ...process.argv.slice(3)], {
  env: webEnv(),
  stdio: 'inherit',
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => child.kill());
