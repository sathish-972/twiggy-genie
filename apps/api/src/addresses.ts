import type { Express } from 'express';
import { addressSchema, createAddressSchema, type CreateAddressInput } from '@twiggy-genie/shared';
import { type Context, type Route, type Sql, requireThat, uuid, empty } from './server.js';

// Used only for evaluation addresses and distance estimates without exact coordinates.
const centers: Record<string, [string, string, number, number]> = {
  Bengaluru: ['Karnataka', '560001', 12.9716, 77.5946],
  Mumbai: ['Maharashtra', '400001', 18.9388, 72.8354],
  Delhi: ['Delhi', '110001', 28.6315, 77.2167],
  Hyderabad: ['Telangana', '500001', 17.385, 78.4867],
  Pune: ['Maharashtra', '411001', 18.5204, 73.8567],
  Chennai: ['Tamil Nadu', '600001', 13.0827, 80.2707],
};
export function cityName(input: string) {
  const city = Object.keys(centers).find((s) => s.toLowerCase() === input.toLowerCase());
  if (/^bangalore$/i.test(input)) return 'Bengaluru';
  requireThat(city, 'VALIDATION_ERROR', 400);
  return city;
}
export function cityAddress(city: string): CreateAddressInput {
  const [state, postalCode, latitude, longitude] = centers[cityName(city)]!;
  return {
    label: 'Evaluation',
    line1: 'City centre',
    city,
    state,
    postalCode,
    latitude,
    longitude,
    isDefault: true,
  };
}
export async function addresses(sql: Sql, userId: string) {
  const { rows } = await sql.query(
    `SELECT id,user_id AS "userId",label,line1,line2,neighborhood,city,state,
    postal_code AS "postalCode",latitude,longitude,is_default AS "isDefault",created_at AS "createdAt"
    FROM addresses WHERE user_id=$1 ORDER BY is_default DESC, created_at, id`,
    [userId],
  );
  return rows.map((r) =>
    addressSchema.parse({
      ...r,
      createdAt: r.createdAt.toISOString(),
      line2: r.line2 ?? undefined,
      neighborhood: r.neighborhood ?? undefined,
      latitude: r.latitude ?? undefined,
      longitude: r.longitude ?? undefined,
    }),
  );
}
export async function saveAddress(sql: Sql, userId: string, a: CreateAddressInput, id?: string) {
  requireThat((a.latitude == null) === (a.longitude == null), 'VALIDATION_ERROR', 400);
  const all = await addresses(sql, userId);
  const current = all.find((v) => v.id === id);
  requireThat(!id || current, 'NOT_FOUND', 404);
  const isDefault = a.isDefault || !all.length || !!current?.isDefault;
  if (isDefault)
    await sql.query(
      'UPDATE addresses SET is_default=false WHERE user_id=$1 AND is_default AND id IS DISTINCT FROM $2',
      [userId, id],
    );
  const args = [
    userId,
    a.label,
    a.line1,
    a.line2,
    a.neighborhood,
    cityName(a.city),
    a.state,
    a.postalCode,
    a.latitude,
    a.longitude,
    isDefault,
  ];
  if (id) {
    await sql.query(
      `UPDATE addresses SET label=$2,line1=$3,line2=$4,neighborhood=$5,city=$6,state=$7,
      postal_code=$8,latitude=$9,longitude=$10,is_default=$11 WHERE user_id=$1 AND id=$12`,
      [...args, id],
    );
  } else {
    const result = await sql.query(
      `INSERT INTO addresses(user_id,label,line1,line2,neighborhood,city,state,
      postal_code,latitude,longitude,is_default) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      args,
    );
    id = result.rows[0].id;
  }
  return (await addresses(sql, userId)).find((v) => v.id === id);
}
export async function destination({ sql, user }: Context, addressId?: string) {
  const list = await addresses(sql, user.id);
  const a = list.find((v) => (addressId ? v.id === addressId : v.isDefault && v.city === user.city));
  requireThat(a, 'NOT_FOUND', 404);
  requireThat(a.city === user.city, 'CONFLICT');
  return a;
}

export function mountAddresses(app: Express, route: Route) {
  const path = '/api/v1/addresses';
  app.get(
    path,
    route(async ({ sql, user }) => addresses(sql, user.id)),
  );
  app.post(
    path,
    route(
      async ({ sql, user }, req) =>
        saveAddress(sql, user.id, createAddressSchema.strict().parse(req.body)),
      201,
    ),
  );
  app.patch(
    path + '/:id',
    route(async ({ sql, user }, req) => {
      const id = uuid.parse(req.params.id);
      const old = (await addresses(sql, user.id)).find((a) => a.id === id);
      requireThat(old, 'NOT_FOUND', 404);
      const changes = createAddressSchema.strict().partial().parse(req.body);
      return saveAddress(sql, user.id, createAddressSchema.parse({ ...old, ...changes }), id);
    }),
  );
  app.delete(
    path + '/:id',
    route(async ({ sql, user }, req) => {
      empty.parse(req.body ?? {});
      const id = uuid.parse(req.params.id);
      const referenced = await sql.query(
        'SELECT 1 FROM order_confirmations WHERE user_id=$1 AND address_id=$2 LIMIT 1',
        [user.id, id],
      );
      requireThat(!referenced.rows.length, 'CONFLICT');
      const deleted = await sql.query(
        'DELETE FROM addresses WHERE user_id=$1 AND id=$2 RETURNING is_default',
        [user.id, id],
      );
      requireThat(deleted.rows.length, 'NOT_FOUND', 404);
      if (deleted.rows[0].is_default)
        await sql.query(
          `UPDATE addresses SET is_default=true WHERE user_id=$1 AND
      id=(SELECT id FROM addresses WHERE user_id=$1 ORDER BY created_at,id LIMIT 1)`,
          [user.id],
        );
      return { deleted: true };
    }),
  );
}
