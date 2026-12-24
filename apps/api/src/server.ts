import { type Request, type RequestHandler } from 'express';
import { Pool, type PoolClient } from 'pg';
import { z } from 'zod';
import { type ErrorCode, type UserPublic } from '@twiggy-genie/shared';

const secret = z
  .string()
  .min(32)
  .refine((v) => !/replace|placeholder|change[-_]?me/i.test(v));
const duration = z
  .string()
  .regex(/^[1-9]\d{0,5}[smhd]$/)
  .transform((v) => {
    const units: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
    return Number(v.slice(0, -1)) * units[v.slice(-1)]!;
  });
const origin = z.url({ protocol: /^https?$/ }).refine((v) => new URL(v).origin === v);
const settings = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).refine((v) => {
      const url = new URL(v);
      return (
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        (url.searchParams.get('sslmode') === 'verify-full' && !url.searchParams.has('ssl'))
      );
    }),
    JWT_SECRET: secret,
    JWT_REFRESH_SECRET: secret,
    SERVICE_PROXY_SECRET: secret.optional(),
    DATABASE_CA_BASE64: z.base64().optional(),
    RAILWAY_PUBLIC_DOMAIN: z
      .string()
      .regex(/^[a-z0-9.-]+$/)
      .optional(),
    GENIE_USER_TURNS_PER_MINUTE: z.coerce.number().int().positive().default(8),
    GENIE_TOTAL_TURNS_PER_MINUTE: z.coerce.number().int().positive().default(24),
    GENIE_TOTAL_TURNS_PER_DAY: z.coerce.number().int().positive().default(500),
    JWT_EXPIRES_IN: duration.default(900).pipe(z.number().max(86400)),
    JWT_REFRESH_EXPIRES_IN: duration.default(604800).pipe(z.number().max(90 * 86400)),
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
    AUTH_ISSUER: z.string().min(1).default('twiggy-genie-api'),
    AUTH_AUDIENCE: z.string().min(1).default('twiggy-genie-clients'),
    CORS_ALLOWED_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((v) => v.split(',').map((s) => s.trim()))
      .pipe(z.array(origin).min(1)),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().max(86400000).default(60000),
    RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(120),
    AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(10),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    PORT: z.coerce.number().int().min(1).max(65535).optional(),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  })
  .refine((v) => new Set([v.JWT_SECRET, v.JWT_REFRESH_SECRET, v.SERVICE_PROXY_SECRET]).size === 3)
  .refine((v) => {
    if (v.NODE_ENV !== 'production') return true;
    const u = new URL(v.DATABASE_URL);
    return Boolean(
      v.SERVICE_PROXY_SECRET &&
        v.CORS_ALLOWED_ORIGINS.every((x) => x.startsWith('https://')) &&
        u.searchParams.get('sslmode') === 'verify-full' &&
        [...u.searchParams.keys()].every((key) => ['sslmode', 'sslrootcert'].includes(key)) &&
        u.searchParams.getAll('sslmode').length === 1,
    );
  });
export type Config = z.infer<typeof settings>;

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = settings.safeParse(env);
  if (!result.success)
    throw new Error('Invalid API configuration. Check database TLS, keys and settings.');
  return result.data;
}

export type Sql = Pick<PoolClient, 'query'>;
export interface Services {
  config: Config;
  transaction<T>(work: (sql: Sql) => Promise<T>): Promise<T>;
}
export function connectionOptions(config: Config) {
  if (!config.DATABASE_CA_BASE64) return { connectionString: config.DATABASE_URL };
  const url = new URL(config.DATABASE_URL);
  // pg replaces its ssl object when TLS query parameters are present.
  if (url.searchParams.get('sslmode') !== 'verify-full') throw new Error('Verified TLS required');
  url.searchParams.delete('sslmode');
  url.searchParams.delete('sslrootcert');
  const ca = Buffer.from(config.DATABASE_CA_BASE64, 'base64').toString('utf8');
  if (!ca.includes('-----BEGIN CERTIFICATE-----')) throw new Error('Invalid database CA');
  return { connectionString: url.href, ssl: { ca, rejectUnauthorized: true } };
}
export function openDatabase(config: Config) {
  const pool = new Pool({
    ...connectionOptions(config),
    max: 8,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 30000,
  });
  pool.on('error', () => console.error('Database connection interrupted.'));
  return {
    config,
    close: () => pool.end(),
    async transaction<T>(work: (sql: Sql) => Promise<T>) {
      const client = await pool.connect();
      let discard = false;
      try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          discard = true;
        }
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };
}

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status = 409,
  ) {
    super(code);
  }
}
export function requireThat(condition: unknown, code: ErrorCode, status = 409): asserts condition {
  if (!condition) throw new ApiError(code, status);
}
export const uuid = z.uuid();
export const empty = z.strictObject({});
export type Context = { sql: Sql; user: UserPublic; requestId: string };
export type Route = (
  handler: (ctx: Context, req: Request) => Promise<unknown>,
  status?: number,
  hasQuery?: boolean,
  stream?: boolean,
) => RequestHandler;

export async function audit(
  { sql, user, requestId }: Context,
  action: string,
  entity: string,
  id: string,
) {
  await sql.query(
    `INSERT INTO audit_logs(actor_user_id,source,action,entity_type,entity_id,request_id)
    VALUES ($1,'web',$2,$3,$4,$5)`,
    [user.id, action, entity, id, requestId],
  );
}
