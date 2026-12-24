import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Express, RequestHandler } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import {
  REQUIRED_API_ENDPOINTS,
  evalProfileToPreferences,
  evalTokenRequestSchema,
  evalTokenResponseSchema,
  loginSchema,
  refreshTokenRequestSchema,
  registerSchema,
  tokenPayloadSchema,
  updateProfileSchema,
  userPublicSchema,
  type DietaryPreferences,
  type UserPublic,
} from '@twiggy-genie/shared';
import {
  ApiError,
  type Config,
  type Route,
  type Services,
  type Sql,
  empty,
  requireThat,
  uuid,
} from './server.js';
import { cityAddress, cityName, saveAddress } from './addresses.js';

async function loadUser(sql: Sql, id: string, lock = false) {
  const {
    rows: [r],
  } = await sql.query(
    `SELECT id,email,name,role,city,public_diet_profile,max_spice_level,
    allergies_to_avoid,default_budget_paise,profile_version,is_eval_account,created_at
    FROM users WHERE id=$1` + (lock ? ' FOR UPDATE' : ''),
    [id],
  );
  requireThat(r, 'UNAUTHORIZED', 401);
  return userPublicSchema.parse({
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    city: r.city,
    profileVersion: r.profile_version,
    isEvalAccount: r.is_eval_account,
    createdAt: r.created_at.toISOString(),
    dietaryPreferences: {
      dietProfile: r.public_diet_profile,
      maxSpiceLevel: r.max_spice_level ?? undefined,
      allergiesToAvoid: r.allergies_to_avoid,
      defaultBudgetPaise: r.default_budget_paise ?? undefined,
    },
  });
}
async function createUser(
  sql: Sql,
  info: { name: string; email: string; city: string } & DietaryPreferences,
  hash?: string,
) {
  const {
    rows: [user],
  } = await sql.query(
    `INSERT INTO users(name,email,password_hash,city,
    public_diet_profile,allergies_to_avoid,default_budget_paise,max_spice_level,is_eval_account)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      info.name,
      info.email,
      hash ?? '!disabled',
      cityName(info.city),
      info.dietProfile,
      info.allergiesToAvoid,
      info.defaultBudgetPaise,
      info.maxSpiceLevel,
      !hash,
    ],
  );
  await sql.query('INSERT INTO carts(user_id) VALUES($1)', [user.id]);
  if (!hash) await saveAddress(sql, user.id, cityAddress(info.city));
  return loadUser(sql, user.id);
}
function accessToken(c: Config, user: UserPublic, sessionId: string) {
  return jwt.sign({ email: user.email, role: user.role }, c.JWT_SECRET, {
    algorithm: 'HS256',
    subject: user.id,
    issuer: c.AUTH_ISSUER,
    audience: c.AUTH_AUDIENCE,
    expiresIn: c.JWT_EXPIRES_IN,
    jwtid: sessionId,
  });
}
const claims = tokenPayloadSchema.extend({
  sub: uuid,
  jti: uuid,
  exp: z.number().int().positive(),
});
function authenticate(c: Config, header?: string) {
  const bearer = /^Bearer ([^\s]+)$/i.exec(header ?? '')?.[1];
  requireThat(bearer, 'UNAUTHORIZED', 401);
  try {
    return claims.parse(
      jwt.verify(bearer, c.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: c.AUTH_ISSUER,
        audience: c.AUTH_AUDIENCE,
      }),
    );
  } catch {
    throw new ApiError('UNAUTHORIZED', 401);
  }
}
function hashRefresh(c: Config, token: string) {
  return createHmac('sha256', c.JWT_REFRESH_SECRET).update(token).digest('hex');
}
async function session(sql: Sql, c: Config, user: UserPublic) {
  const refreshToken = randomBytes(48).toString('base64url');
  const {
    rows: [row],
  } = await sql.query(
    `INSERT INTO refresh_tokens(user_id,token_hash,expires_at)
    VALUES($1,$2,clock_timestamp()+$3*interval '1 second') RETURNING id`,
    [user.id, hashRefresh(c, refreshToken), c.JWT_REFRESH_EXPIRES_IN],
  );
  return { user, accessToken: accessToken(c, user, row.id), refreshToken };
}

// Hold the user's row lock until commit. This serializes competing requests across API instances.
export function authenticated({ transaction, config }: Services): Route {
  return (handler, status = 200, hasQuery = false, stream = false) =>
    async (req, res) => {
      if (!hasQuery) empty.parse(req.query);
      if (req.method === 'GET') empty.parse(req.body ?? {});
      const read = () => {
        const token = authenticate(config, req.headers.authorization);
        return transaction(async (sql) => {
          const user = await loadUser(sql, token.sub, !stream);
          requireThat(token.role === user.role && token.email === user.email, 'UNAUTHORIZED', 401);
          requireThat(user.role === 'customer', 'FORBIDDEN', 403);
          if (!user.isEvalAccount) {
            const active = await sql.query(
              `SELECT 1 FROM refresh_tokens WHERE id=$1 AND user_id=$2
          AND revoked_at IS NULL AND expires_at>clock_timestamp()`,
              [token.jti, user.id],
            );
            requireThat(active.rows.length, 'UNAUTHORIZED', 401);
          }
          return handler({ sql, user, requestId: res.locals.requestId }, req);
        });
      };
      const payload = await read();
      if (!stream) {
        res.status(status).json(payload);
        return;
      }
      // Never hold a transaction or an account lock open between events. Re-check
      // the session and group membership before each snapshot across API replicas.
      const abort = new AbortController();
      res.once('close', () => abort.abort());
      res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
      res.write('data: ' + JSON.stringify(payload) + '\n\n');
      try {
        for (let i = 0; i < 9 && !res.destroyed; i++) {
          await delay(2500, undefined, { signal: abort.signal });
          const current = await read();
          if (res.destroyed || !res.write('data: ' + JSON.stringify(current) + '\n\n')) break;
        }
      } catch {
        /* Reconnect through ordinary authenticated HTTP on expiry or disconnect. */
      }
      res.end();
    };
}

export function mountAuth(
  app: Express, services: Services, route: Route, limit: RequestHandler, evaluate = limit,
) {
  const { config: c, transaction } = services;
  const base = '/api/v1/auth';
  const onlyBody: RequestHandler = (req, _res, next) => {
    empty.parse(req.query);
    next();
  };
  app.post(REQUIRED_API_ENDPOINTS.EVAL_TOKEN, evaluate, onlyBody, async (req, res) => {
    const input = evalTokenRequestSchema.parse(req.body);
    const user = await transaction((sql) =>
      createUser(sql, {
        ...evalProfileToPreferences(input),
        name: 'Evaluation',
        email: randomUUID() + '@eval.invalid',
        city: cityName(input.city),
      }),
    );
    res.json(evalTokenResponseSchema.parse({ token: accessToken(c, user, randomUUID()) }));
  });
  app.post(base + '/register', limit, onlyBody, async (req, res) => {
    const input = registerSchema.parse(req.body);
    requireThat(Buffer.byteLength(input.password) <= 72, 'VALIDATION_ERROR', 400);
    const hash = await bcrypt.hash(input.password, c.BCRYPT_SALT_ROUNDS);
    res
      .status(201)
      .json(await transaction(async (sql) => session(sql, c, await createUser(sql, input, hash))));
  });
  const dummy = bcrypt.hash(randomBytes(32).toString('hex'), c.BCRYPT_SALT_ROUNDS);
  app.post(base + '/login', limit, onlyBody, async (req, res) => {
    const input = loginSchema.parse(req.body);
    requireThat(Buffer.byteLength(input.password) <= 72, 'VALIDATION_ERROR', 400);
    const {
      rows: [row],
    } = await transaction((sql) =>
      sql.query('SELECT id,password_hash FROM users WHERE email=$1 AND NOT is_eval_account', [
        input.email,
      ]),
    );
    const valid = await bcrypt.compare(input.password, row?.password_hash ?? (await dummy));
    requireThat(valid && row, 'UNAUTHORIZED', 401);
    res.json(await transaction(async (sql) => session(sql, c, await loadUser(sql, row.id))));
  });
  for (const action of ['refresh', 'logout']) {
    app.post(base + '/' + action, limit, onlyBody, async (req, res) => {
      const { refreshToken } = refreshTokenRequestSchema.parse(req.body);
      res.json(
        await transaction(async (sql) => {
          const {
            rows: [row],
          } = await sql.query(
            `UPDATE refresh_tokens SET revoked_at=clock_timestamp()
          WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp() RETURNING user_id`,
            [hashRefresh(c, refreshToken)],
          );
          requireThat(row, 'UNAUTHORIZED', 401);
          if (action === 'logout') return { revoked: true };
          return session(sql, c, await loadUser(sql, row.user_id));
        }),
      );
    });
  }
  app.get(
    base + '/me',
    route(async ({ user }) => user),
  );
  app.patch(
    base + '/me',
    route(async ({ sql, user }, req) => {
      const input = updateProfileSchema.parse(req.body);
      const prefs = user.dietaryPreferences;
      await sql.query(
        `UPDATE users SET name=$2,city=$3,public_diet_profile=$4,max_spice_level=$5,
      allergies_to_avoid=$6,default_budget_paise=$7,profile_version=profile_version+1 WHERE id=$1`,
        [
          user.id,
          input.name ?? user.name,
          input.city ? cityName(input.city) : user.city,
          input.dietProfile ?? prefs.dietProfile,
          input.maxSpiceLevel === undefined ? prefs.maxSpiceLevel : input.maxSpiceLevel,
          input.allergiesToAvoid ?? prefs.allergiesToAvoid,
          input.defaultBudgetPaise === undefined
            ? prefs.defaultBudgetPaise
            : input.defaultBudgetPaise,
        ],
      );
      return loadUser(sql, user.id);
    }),
  );
}
