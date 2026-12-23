import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// The launcher reads the repository environment without importing API settings into Next.
export function webEnv() {
  const local = new URL('../apps/web/.env.local', import.meta.url);
  const root = new URL('../.env', import.meta.url);
  const keys = ['GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_MODEL', 'GENIE_STATE_SECRET'];
  const read = (file) => (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {});
  const values = { ...read(root), ...read(local), ...process.env };
  const env = { ...process.env };
  for (const key of ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'])
    delete env[key];
  for (const key of keys) if (values[key]) env[key] = values[key];
  return env;
}
