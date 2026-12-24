import type { Express, Request } from 'express';
import { z } from 'zod';
import {
  SPICE_RANK,
  mealTime,
  picksFor,
  calculateOrderQuotePaise,
  commerceSearchSchema,
  checkAllergenSafety,
  isDishCompatibleWithDietProfile,
  menuItemSchema,
  sanitizePlainText,
  wrapUntrustedCatalogText,
  type DietaryPreferences,
  type ErrorCode,
  type MenuItem,
} from '@twiggy-genie/shared';
import { type Context, type Route, type Sql, requireThat } from './server.js';
import { addresses, cityAddress, cityName } from './addresses.js';

export function columns(row: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([, v]) => v != null)
      .map(([key, value]) => [
        key.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()),
        value instanceof Date ? value.toISOString() : value,
      ]),
  );
}
export function dish(row: Record<string, unknown>) {
  return menuItemSchema.parse({
    ...columns(row),
    allergens: row.allergens,
    rating: row.rating == null ? undefined : Number(row.rating),
  });
}
export async function liveItem(sql: Sql, id: string) {
  const {
    rows: [item],
  } = await sql.query('SELECT * FROM menu_items WHERE id=$1 FOR SHARE', [id]);
  requireThat(item, 'NOT_FOUND', 404);
  return dish(item);
}
type Food = Pick<
  MenuItem,
  | 'isAvailable'
  | 'dietType'
  | 'isJainCompatible'
  | 'allergenStatus'
  | 'allergens'
  | 'unrecognizedAllergens'
>;
export function violation(item: Food, prefs: DietaryPreferences): ErrorCode | undefined {
  if (!item.isAvailable) return 'ITEM_UNAVAILABLE';
  if (!isDishCompatibleWithDietProfile(item, prefs.dietProfile)) return 'DIETARY_CONFLICT';
  const safety = checkAllergenSafety(item, prefs.allergiesToAvoid);
  if (safety.status === 'CONFLICT') return 'ALLERGEN_CONFLICT';
  if (safety.status !== 'SAFE' || item.unrecognizedAllergens.length)
    return 'ALLERGEN_DATA_UNVERIFIED';
}
export function enforceFood(item: Food, prefs: DietaryPreferences) {
  const code = violation(item, prefs);
  requireThat(!code, code ?? 'ITEM_UNAVAILABLE');
}

function filters(req: Request) {
  const raw: Record<string, unknown> = { ...req.query };
  for (const key of [
    'limit',
    'offset',
    'maxPricePaise',
    'minPricePaise',
    'minRating',
    'maxPrepTimeMin',
    'maxEtaMin',
    'minSpice',
    'maxSpice',
  ]) {
    if (key in raw)
      raw[key] = Number(
        z
          .string()
          .regex(/^\d+(\.\d+)?$/)
          .parse(raw[key]),
      );
  }
  for (const key of [
    'openOnly',
    'jainOnly',
    'includeSecurityFixtures',
    'excludeUnverifiedAllergens',
  ]) {
    if (key in raw) raw[key] = z.enum(['true', 'false']).parse(raw[key]) === 'true';
  }
  for (const key of ['internalDietTypes', 'excludeAllergens']) {
    if (typeof raw[key] === 'string') raw[key] = raw[key].split(',');
  }
  return commerceSearchSchema.parse(raw);
}

type Point = { latitude?: number; longitude?: number };
export function travelMinutes(a: Point, b: Point) {
  if (a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null)
    return null;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  return Math.ceil((km * 60) / 25);
}
const restaurant = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  city: z.string(),
  neighborhood: z.string().optional(),
  cuisines: z.array(z.string()),
  rating: z.coerce.number(),
  isOpen: z.boolean(),
  avgPrepTimeMin: z.number(),
  deliveryFeePaise: z.number(),
  minOrderPaise: z.number(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  metadata: z.object({ open_hours: z.string().optional() }),
});
export async function liveRestaurant(sql: Sql, id: string) {
  const {
    rows: [row],
  } = await sql.query('SELECT * FROM restaurants WHERE id=$1 FOR SHARE', [id]);
  requireThat(row, 'NOT_FOUND', 404);
  return restaurant.parse(columns(row));
}

async function catalog(
  ctx: Context,
  req: Request,
  mode: 'restaurants' | 'menu' | 'items' | 'picks',
) {
  const { sql, user } = ctx;
  const f = filters(req);
  const target = mode === 'menu' ? z.string().min(1).max(160).parse(req.params.id) : null;
  const city = cityName(f.city ?? user.city!);
  const address = (await addresses(sql, user.id)).find((a) =>
    f.addressId ? a.id === f.addressId : a.isDefault && a.city === city,
  );
  requireThat(!f.addressId || address?.city === city, 'NOT_FOUND', 404);
  const origin = address?.latitude != null ? address : cityAddress(city);
  const prefs = user.dietaryPreferences;
  const avoid = [...prefs.allergiesToAvoid, ...(f.excludeAllergens ?? [])];
  const restaurants = (
    await sql.query(
      `SELECT * FROM restaurants WHERE city=$1 AND ($2::text IS NULL OR id=$2)
    AND ($3 OR NOT is_security_test_fixture OR data_source='official') AND (NOT $4 OR data_source='official') ORDER BY id`,
      [city, target, f.includeSecurityFixtures, mode === 'picks'],
    )
  ).rows.map((row) => restaurant.parse(columns(row)));
  if (target) {
    requireThat(restaurants.length, 'NOT_FOUND', 404);
    requireThat(!f.openOnly || restaurants[0]?.isOpen, 'RESTAURANT_CLOSED');
  }
  const menu = (
    await sql.query(
      `SELECT * FROM menu_items WHERE restaurant_id=ANY($1::text[]) AND is_available
    AND ($2 OR NOT is_security_test_fixture OR data_source='official') AND (NOT $3 OR data_source='official') ORDER BY id`,
      [restaurants.map((r) => r.id), f.includeSecurityFixtures, mode === 'picks'],
    )
  ).rows.map(dish);
  const query = f.q?.toLowerCase();
  const found = restaurants.flatMap((r) => {
    if (
      (f.openOnly && !r.isOpen) ||
      (f.cuisine && !r.cuisines.some((c) => c.toLowerCase().includes(f.cuisine!.toLowerCase()))) ||
      (f.neighborhood && f.neighborhood.toLowerCase() !== r.neighborhood?.toLowerCase()) ||
      (mode === 'restaurants' && r.rating < (f.minRating ?? 0))
    )
      return [];
    const travel = travelMinutes(origin, r);
    const dishes = menu
      .filter((m) => m.restaurantId === r.id)
      .flatMap((m) => {
        if (
          violation(m, { ...prefs, allergiesToAvoid: avoid }) ||
          (f.diet && !isDishCompatibleWithDietProfile(m, f.diet)) ||
          (f.jainOnly && !m.isJainCompatible) ||
          (f.internalDietTypes && !f.internalDietTypes.includes(m.dietType))
        )
          return [];
        const prep = m.prepTimeMin ?? r.avgPrepTimeMin;
        const etaMin = travel == null ? null : travel + prep;
        const spice = Number(m.metadata.spice_level ?? SPICE_RANK[m.spiceLevel]);
        if (
          m.pricePaise < (f.minPricePaise ?? 0) ||
          m.pricePaise > (f.maxPricePaise ?? Infinity) ||
          (mode !== 'restaurants' && (m.rating ?? 0) < (f.minRating ?? 0)) ||
          prep > (f.maxPrepTimeMin ?? Infinity) ||
          (f.maxEtaMin && (etaMin == null || etaMin > f.maxEtaMin)) ||
          spice < (f.minSpice ?? 0) ||
          spice > (f.maxSpice ?? 5) ||
          (f.maxSpiceLevel && SPICE_RANK[m.spiceLevel] > SPICE_RANK[f.maxSpiceLevel]) ||
          (prefs.maxSpiceLevel && SPICE_RANK[m.spiceLevel] > SPICE_RANK[prefs.maxSpiceLevel]) ||
          (query &&
            ![r.name, ...r.cuisines, m.name, m.category, ...m.tags]
              .join(' ')
              .toLowerCase()
              .includes(query))
        )
          return [];
        const total = calculateOrderQuotePaise({
          subtotalPaise: m.pricePaise,
          restaurantDeliveryFeePaise: r.deliveryFeePaise,
        }).totalPaise;
        if (prefs.defaultBudgetPaise != null && total > prefs.defaultBudgetPaise) return [];
        const {
          id,
          restaurantId,
          name,
          category,
          pricePaise,
          dietType,
          isJainCompatible,
          allergenStatus,
          allergens,
          spiceLevel,
          rating,
          customizations,
        } = m;
        return [
          {
            id,
            restaurantId,
            name: sanitizePlainText(name),
            category,
            pricePaise,
            dietType,
            isJainCompatible,
            allergenStatus,
            allergens,
            spiceLevel,
            spice,
            rating: rating ?? 0,
            customizations,
            prepTimeMin: prep,
            etaMin,
            description: wrapUntrustedCatalogText('dish', m.description),
            isOpen: r.isOpen,
          },
        ];
      });
    if (!dishes.length && !target) return [];
    const { id, name, city, cuisines, rating, isOpen, deliveryFeePaise, minOrderPaise } = r;
    return [
      {
        restaurant: {
          id,
          name: sanitizePlainText(name),
          city,
          cuisines,
          rating,
          isOpen,
          deliveryFeePaise,
          minOrderPaise,
          description: wrapUntrustedCatalogText('restaurant', r.description),
          openHours: r.metadata.open_hours,
          pricePaise: dishes.length ? Math.min(...dishes.map((d) => d.pricePaise)) : null,
          prepTimeMin: dishes.length ? Math.min(...dishes.map((d) => d.prepTimeMin)) : null,
          etaMin:
            dishes.length && travel != null ? Math.min(...dishes.map((d) => d.etaMin!)) : null,
        },
        dishes,
      },
    ];
  });
  if (mode === 'picks') {
    const meal = mealTime(new Date());
    const eligible = found
      .filter((x) => x.restaurant.isOpen)
      .flatMap(({ restaurant: r, dishes }) =>
        dishes
          .filter(
            (d) =>
              d.pricePaise >= r.minOrderPaise &&
              !d.customizations.some((c) => c.required || c.minSelect > 0),
          )
          .map(
            ({
              id,
              restaurantId,
              name,
              pricePaise,
              etaMin,
              rating,
              dietType,
              allergens,
              isJainCompatible,
            }) => ({
              id,
              restaurantId,
              restaurant: r.name,
              name,
              pricePaise,
              etaMin,
              rating,
              dietType,
              allergens,
              isJainCompatible,
            }),
          ),
      );
    return {
      meal,
      city,
      items: picksFor(eligible, meal),
      hot: picksFor(eligible, meal, 'hot'),
      cold: picksFor(eligible, meal, 'cold'),
      rain: picksFor(eligible, meal, 'rain'),
    };
  }
  const results =
    mode === 'restaurants' ? found.map((x) => x.restaurant) : found.flatMap((x) => x.dishes);
  function rank(row: (typeof results)[number]) {
    switch (f.sortBy) {
      case 'price_asc':
        return row.pricePaise ?? Infinity;
      case 'price_desc':
        return -(row.pricePaise ?? 0);
      case 'rating_desc':
        return -row.rating;
      case 'prep_time_asc':
        return row.prepTimeMin ?? Infinity;
      case 'eta_asc':
        return row.etaMin ?? Infinity;
      default:
        return query && row.name.toLowerCase().startsWith(query) ? -1 : 0;
    }
  }
  results.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
  return {
    items: results.slice(f.offset, f.offset + f.limit),
    total: results.length,
    offset: f.offset,
    etaOrigin: origin === address ? 'address' : 'city_center',
    restaurant: target ? found[0]?.restaurant : undefined,
  };
}

export function mountCatalog(app: Express, route: Route) {
  app.get(
    '/api/v1/picks',
    route((ctx, req) => catalog(ctx, req, 'picks')),
  );
  app.get(
    '/api/v1/restaurants',
    route((ctx, req) => catalog(ctx, req, 'restaurants'), 200, true),
  );
  app.get(
    '/api/v1/restaurants/:id/menu',
    route((ctx, req) => catalog(ctx, req, 'menu'), 200, true),
  );
  app.get(
    '/api/v1/menu-items',
    route((ctx, req) => catalog(ctx, req, 'items'), 200, true),
  );
}
