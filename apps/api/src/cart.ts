import { createHash } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import {
  COMMERCE_DEFAULTS,
  SPICE_RANK,
  addCartItemSchema,
  applyCouponSchema,
  calculateOrderQuotePaise,
  cartResponseSchema,
  couponSchema,
  selectedCustomizationSchema,
  updateCartItemSchema,
  type AddCartItemInput,
  type DietaryPreferences,
  type MenuItem,
  type SelectedCustomization,
} from '@twiggy-genie/shared';
import { type Context, type Route, audit, empty, requireThat, uuid } from './server.js';
import { columns, dish, enforceFood, liveItem, liveRestaurant } from './catalog.js';

const selections = z.array(selectedCustomizationSchema.strict()).max(50);
const add = addCartItemSchema.extend({ selectedCustomizations: selections.default([]) }).strict();
const update = updateCartItemSchema
  .extend({
    quantity: updateCartItemSchema.shape.quantity.optional(),
    selectedCustomizations: selections.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0);

function normalized(list: SelectedCustomization[]) {
  return list
    .map((s) => ({ groupId: s.groupId, optionIds: [...s.optionIds].sort() }))
    .sort((a, b) => a.groupId.localeCompare(b.groupId));
}
function selectionKey(list: SelectedCustomization[]) {
  return createHash('sha256')
    .update(JSON.stringify(normalized(list)))
    .digest('hex');
}

// Selection IDs have no pricing authority. Re-resolve every option on each quote.
export function priceSelection(
  food: MenuItem,
  list: SelectedCustomization[],
  prefs: DietaryPreferences,
) {
  enforceFood(food, prefs);
  requireThat(
    !prefs.maxSpiceLevel || SPICE_RANK[food.spiceLevel] <= SPICE_RANK[prefs.maxSpiceLevel],
    'DIETARY_CONFLICT',
  );
  const groups = new Map(list.map((s) => [s.groupId, s.optionIds]));
  requireThat(groups.size === list.length, 'VALIDATION_ERROR', 400);
  const allergens = new Set(food.allergens);
  let delta = 0;
  let dietType = food.dietType;
  let isJainCompatible = food.isJainCompatible;
  const rank = { vegan: 0, veg: 1, egg: 2, non_veg: 3 };
  for (const group of food.customizations) {
    const ids = groups.get(group.id) ?? [];
    groups.delete(group.id);
    requireThat(
      ids.length >= Math.max(group.minSelect, group.required ? 1 : 0) &&
        ids.length <= group.maxSelect &&
        new Set(ids).size === ids.length,
      'VALIDATION_ERROR',
      400,
    );
    for (const id of ids) {
      const opt = group.options.find((o) => o.id === id);
      requireThat(opt, 'ITEM_UNAVAILABLE');
      requireThat(opt.dietType || prefs.dietProfile === 'nonveg', 'DIETARY_CONFLICT');
      enforceFood(
        {
          ...opt,
          dietType: opt.dietType ?? 'non_veg',
          isJainCompatible: opt.isJainCompatible ?? false,
        },
        prefs,
      );
      const type = opt.dietType ?? 'non_veg';
      if (rank[type] > rank[dietType]) dietType = type;
      isJainCompatible = isJainCompatible && !!opt.isJainCompatible;
      for (const token of opt.allergens ?? []) allergens.add(token);
      delta += opt.priceDeltaPaise;
    }
  }
  requireThat(groups.size === 0, 'VALIDATION_ERROR', 400);
  return { customizationDeltaPaise: delta, allergens: [...allergens], dietType, isJainCompatible };
}

export async function header({ sql, user }: Context) {
  const {
    rows: [cart],
  } = await sql.query<{
    id: string;
    restaurant_id: string | null;
    cart_version: number;
    applied_coupon_code: string | null;
  }>('SELECT * FROM carts WHERE user_id=$1 FOR UPDATE', [user.id]);
  requireThat(cart, 'NOT_FOUND', 404);
  return cart;
}
export async function priceCart(ctx: Context, checkout = false) {
  const { sql, user } = ctx;
  const cart = await header(ctx);
  const restaurant = cart.restaurant_id ? await liveRestaurant(sql, cart.restaurant_id) : null;
  if (restaurant) {
    requireThat(restaurant.isOpen, 'RESTAURANT_CLOSED');
    requireThat(restaurant.city === user.city, 'CONFLICT');
  }
  const { rows } = await sql.query(
    `SELECT m.*,i.id AS line_id,i.quantity,i.notes,i.selected_customizations
    FROM carts c JOIN cart_items i ON i.cart_id=c.id JOIN menu_items m ON i.menu_item_id=m.id
    WHERE c.user_id=$1 AND c.id=$2 ORDER BY i.id FOR SHARE OF m,i`,
    [user.id, cart.id],
  );
  requireThat(rows.length <= COMMERCE_DEFAULTS.MAX_CART_ITEMS, 'VALIDATION_ERROR', 400);
  const items = rows.map((r) => {
    const m = dish(r);
    requireThat(m.restaurantId === restaurant?.id, 'CART_RESTAURANT_CONFLICT');
    const selectedCustomizations = selections.parse(r.selected_customizations);
    const options = priceSelection(m, selectedCustomizations, user.dietaryPreferences);
    const lineTotalPaise = (m.pricePaise + options.customizationDeltaPaise) * r.quantity;
    return {
      id: r.line_id,
      menuItemId: m.id,
      name: m.name,
      quantity: r.quantity,
      notes: r.notes,
      selectedCustomizations,
      unitPricePaise: m.pricePaise,
      lineTotalPaise,
      allergenStatus: m.allergenStatus,
      ...options,
    };
  });
  const subtotalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
  requireThat(subtotalPaise <= 100_000_000, 'BUDGET_EXCEEDED');
  if (checkout) {
    requireThat(restaurant && items.length, 'CONFLICT');
    requireThat(subtotalPaise >= restaurant.minOrderPaise, 'MIN_ORDER_NOT_MET');
  }
  let coupon = null;
  if (cart.applied_coupon_code) {
    const {
      rows: [row],
    } = await sql.query(
      `SELECT * FROM coupons WHERE code=$1 AND is_active
      AND (expires_at IS NULL OR expires_at>clock_timestamp()) FOR SHARE`,
      [cart.applied_coupon_code],
    );
    requireThat(row, 'COUPON_INVALID');
    coupon = couponSchema.parse(columns(row));
  }
  const quote = calculateOrderQuotePaise({
    subtotalPaise,
    restaurantDeliveryFeePaise: restaurant?.deliveryFeePaise,
    coupon,
  });
  requireThat(quote.appliedCouponCode === cart.applied_coupon_code, 'COUPON_INVALID');
  requireThat(
    quote.totalPaise <= (user.dietaryPreferences.defaultBudgetPaise ?? 100_000_000),
    'BUDGET_EXCEEDED',
  );
  return cartResponseSchema.parse({
    id: cart.id,
    restaurantId: cart.restaurant_id,
    cartVersion: cart.cart_version,
    items,
    quote,
  });
}
export async function clearCart({ sql, user }: Context) {
  await sql.query(
    'DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id=$1)',
    [user.id],
  );
  await sql.query(
    `UPDATE carts SET restaurant_id=NULL,applied_coupon_code=NULL,cart_version=cart_version+1
    WHERE user_id=$1`,
    [user.id],
  );
}
export async function appendItem(ctx: Context, input: AddCartItemInput) {
  const { sql, user } = ctx;
  const cart = await header(ctx);
  const item = await liveItem(sql, input.menuItemId);
  const restaurant = await liveRestaurant(sql, item.restaurantId);
  requireThat(restaurant.isOpen, 'RESTAURANT_CLOSED');
  requireThat(restaurant.city === user.city, 'CONFLICT');
  priceSelection(item, input.selectedCustomizations, user.dietaryPreferences);
  if (cart.restaurant_id && cart.restaurant_id !== item.restaurantId) {
    requireThat(input.replaceCartIfDifferentRestaurant, 'CART_RESTAURANT_CONFLICT');
    await clearCart(ctx);
  }
  await sql.query('UPDATE carts SET restaurant_id=$2 WHERE user_id=$1', [
    user.id,
    item.restaurantId,
  ]);
  const result = await sql.query(
    `INSERT INTO cart_items(cart_id,menu_item_id,quantity,selected_customizations,customizations_hash,notes)
    SELECT id,$2,$3,$4::jsonb,$5,$6 FROM carts WHERE user_id=$1
    ON CONFLICT (cart_id,menu_item_id,customizations_hash) DO UPDATE
      SET quantity=cart_items.quantity+EXCLUDED.quantity,notes=COALESCE(EXCLUDED.notes,cart_items.notes)
      WHERE cart_items.quantity+EXCLUDED.quantity <= $7 RETURNING id`,
    [
      user.id,
      item.id,
      input.quantity,
      JSON.stringify(normalized(input.selectedCustomizations)),
      selectionKey(input.selectedCustomizations),
      input.notes,
      COMMERCE_DEFAULTS.MAX_ITEM_QUANTITY,
    ],
  );
  requireThat(result.rows.length, 'VALIDATION_ERROR', 400);
}
export async function changed(ctx: Context, action: string) {
  const cart = await priceCart(ctx);
  await audit(ctx, action, 'cart', cart.id);
  return cart;
}
export function mountCart(app: Express, route: Route) {
  const base = '/api/v1/cart';
  app.get(
    base,
    route((ctx) => priceCart(ctx)),
  );
  app.post(
    base + '/items',
    route(async (ctx, req) => {
      await appendItem(ctx, add.parse(req.body));
      return changed(ctx, 'cart.add');
    }),
  );
  // Removing and adding across two HTTP calls could lose the original on rejection.
  app.post(
    base + '/items/:id/replace',
    route(async (ctx, req) => {
      const input = add.parse(req.body);
      const removed = await ctx.sql.query(
        `DELETE FROM cart_items WHERE id=$2
         AND cart_id IN (SELECT id FROM carts WHERE user_id=$1) RETURNING id`,
        [ctx.user.id, uuid.parse(req.params.id)],
      );
      requireThat(removed.rows.length, 'NOT_FOUND', 404);
      await appendItem(ctx, input);
      return changed(ctx, 'cart.replace');
    }),
  );
  app.patch(
    base + '/items/:id',
    route(async (ctx, req) => {
      const input = update.parse(req.body);
      const list = input.selectedCustomizations;
      const result = await ctx.sql.query(
        `UPDATE cart_items SET quantity=COALESCE($3,quantity),
      notes=COALESCE($4,notes),selected_customizations=COALESCE($5::jsonb,selected_customizations),
      customizations_hash=COALESCE($6,customizations_hash)
      WHERE id=$2 AND cart_id IN (SELECT id FROM carts WHERE user_id=$1) RETURNING id`,
        [
          ctx.user.id,
          uuid.parse(req.params.id),
          input.quantity,
          input.notes,
          list && JSON.stringify(normalized(list)),
          list && selectionKey(list),
        ],
      );
      requireThat(result.rows.length, 'NOT_FOUND', 404);
      return changed(ctx, 'cart.edit');
    }),
  );
  app.delete(
    base + '/items/:id',
    route(async (ctx, req) => {
      empty.parse(req.body ?? {});
      const result = await ctx.sql.query(
        `DELETE FROM cart_items WHERE id=$2
      AND cart_id IN (SELECT id FROM carts WHERE user_id=$1) RETURNING id`,
        [ctx.user.id, uuid.parse(req.params.id)],
      );
      requireThat(result.rows.length, 'NOT_FOUND', 404);
      await ctx.sql.query(
        `UPDATE carts SET restaurant_id=NULL,applied_coupon_code=NULL WHERE user_id=$1
      AND NOT EXISTS (SELECT 1 FROM cart_items WHERE cart_id=carts.id)`,
        [ctx.user.id],
      );
      return changed(ctx, 'cart.remove');
    }),
  );
  app.delete(
    base,
    route(async (ctx, req) => {
      empty.parse(req.body ?? {});
      await clearCart(ctx);
      return changed(ctx, 'cart.clear');
    }),
  );
  for (const method of ['post', 'delete'] as const) {
    app[method](
      base + '/coupon',
      route(async (ctx, req) => {
        const code = method === 'post' ? applyCouponSchema.strict().parse(req.body).code : null;
        if (!code) empty.parse(req.body ?? {});
        if (code) {
          const valid = await ctx.sql.query('SELECT 1 FROM coupons WHERE code=$1 FOR SHARE', [
            code,
          ]);
          requireThat(valid.rows.length, 'COUPON_INVALID');
        }
        await ctx.sql.query(
          'UPDATE carts SET applied_coupon_code=$2,cart_version=cart_version+1 WHERE user_id=$1',
          [ctx.user.id, code],
        );
        return changed(ctx, 'cart.coupon');
      }),
    );
  }
}
