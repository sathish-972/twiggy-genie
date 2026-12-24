import type { Express } from 'express';
import { z } from 'zod';
import {
  ORDER_STATUS_SEQUENCE,
  canTransitionOrderStatus,
  orderResponseSchema,
  orderStatusSchema,
  type OrderStatus,
} from '@twiggy-genie/shared';
import { type Context, type Route, audit, empty, requireThat, uuid } from './server.js';
import { appendItem, changed, clearCart, header } from './cart.js';

export async function recordEvent(
  { sql, user }: Context,
  id: string,
  from: OrderStatus | null,
  to: OrderStatus,
  at: Date,
) {
  await sql.query(
    `INSERT INTO order_status_events(order_id,from_status,to_status,actor_user_id,created_at)
    SELECT id,$3,$4,$5,$6 FROM orders WHERE user_id=$1 AND id=$2`,
    [user.id, id, from, to, from === null || to === 'CANCELLED' ? user.id : null, at],
  );
}

async function transition(ctx: Context, id: string, from: OrderStatus, to: OrderStatus, at: Date) {
  requireThat(canTransitionOrderStatus(from, to), 'INVALID_ORDER_TRANSITION');
  const result = await ctx.sql.query(
    `UPDATE orders SET status=$4,payment_status=CASE
    WHEN $4='CANCELLED' AND payment_status='SIMULATED_PAID' THEN 'REFUNDED'
    WHEN $4='CANCELLED' AND payment_status='COD_DUE' THEN 'PENDING'
    WHEN $4='DELIVERED' AND payment_status='COD_DUE' THEN 'SIMULATED_PAID' ELSE payment_status END
    WHERE user_id=$1 AND id=$2 AND status=$3 RETURNING id`,
    [ctx.user.id, id, from, to],
  );
  requireThat(result.rows.length, 'INVALID_ORDER_TRANSITION');
  await recordEvent(ctx, id, from, to, at);
}

// Catch up from the database clock on access, including all intermediate events after a restart.
const stepMs = 60_000;
async function advance(ctx: Context, id: string, cancel = false) {
  const {
    rows: [row],
  } = await ctx.sql.query(
    `SELECT status,created_at,clock_timestamp() AS current_time_db
    FROM orders WHERE user_id=$1 AND id=$2 FOR UPDATE`,
    [ctx.user.id, id],
  );
  requireThat(row, 'NOT_FOUND', 404);
  let status = orderStatusSchema.parse(row.status);
  const created = row.created_at.getTime();
  for (let step = 1; step < ORDER_STATUS_SEQUENCE.length; step++) {
    const at = new Date(created + step * stepMs);
    if (at > row.current_time_db || status === 'CANCELLED') break;
    if (status !== ORDER_STATUS_SEQUENCE[step - 1]) continue;
    const next = ORDER_STATUS_SEQUENCE[step]!;
    await transition(ctx, id, status, next, at);
    status = next;
  }
  if (cancel) {
    await transition(ctx, id, status, 'CANCELLED', row.current_time_db);
    await audit(ctx, 'order.cancel', 'order', id);
  }
}

export async function orderDetail(ctx: Context, id: string, cancel = false) {
  await advance(ctx, id, cancel);
  const { sql, user } = ctx;
  const params = [user.id, id];
  const {
    rows: [r],
  } = await sql.query('SELECT * FROM orders WHERE user_id=$1 AND id=$2', params);
  const items = await sql.query(
    `SELECT i.* FROM order_items i JOIN orders o ON o.id=i.order_id
    WHERE o.user_id=$1 AND o.id=$2 ORDER BY i.id`,
    params,
  );
  const events = await sql.query(
    `SELECT e.to_status,e.created_at FROM order_status_events e JOIN orders o ON o.id=e.order_id
    WHERE o.user_id=$1 AND o.id=$2 ORDER BY e.created_at,e.id`,
    params,
  );
  return orderResponseSchema.parse({
    id,
    restaurantId: r.restaurant_id,
    status: r.status,
    paymentMethod: r.payment_method,
    paymentStatus: r.payment_status,
    createdAt: r.created_at.toISOString(),
    address: r.address_snapshot_json,
    deliveryInstructions: r.delivery_instructions,
    quote: {
      currency: 'INR',
      subtotalPaise: r.subtotal_paise,
      discountPaise: r.discount_paise,
      taxPaise: r.tax_paise,
      deliveryFeePaise: r.delivery_fee_paise,
      totalPaise: r.total_paise,
      appliedCouponCode: r.applied_coupon_code,
    },
    items: items.rows.map((i) => ({
      id: i.id,
      menuItemId: i.menu_item_id,
      name: i.name_snapshot,
      quantity: i.quantity,
      unitPricePaise: i.unit_price_paise,
      customizationDeltaPaise: i.customization_delta_paise,
      lineTotalPaise: i.line_total_paise,
      dietType: i.diet_type_snapshot,
      isJainCompatible: i.is_jain_snapshot,
      allergenStatus: i.allergen_status_snapshot,
      allergens: i.allergens_snapshot,
      selectedCustomizations: i.customizations_json.selections,
      notes: i.customizations_json.notes,
    })),
    timeline: events.rows.map((e) => ({ status: e.to_status, at: e.created_at.toISOString() })),
  });
}
const page = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).default(20),
  offset: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative()).default(0),
});
export function mountOrders(app: Express, route: Route) {
  const base = '/api/v1/orders';
  // Rank complete, identical baskets. Never expose a customer's notes, address or payment history to Genie.
  app.get(
    base + '/usual',
    route(async (ctx) => {
      const { sql, user } = ctx;
      const recent = await sql.query(
        "SELECT id FROM orders WHERE user_id=$1 AND status NOT IN ('CANCELLED','DELIVERED') ORDER BY created_at DESC,id LIMIT 50",
        [user.id],
      );
      for (const row of recent.rows) await advance(ctx, row.id);
      const { rows } = await sql.query(
        `WITH baskets AS (
           SELECT o.id,o.created_at,o.restaurant_id,
            jsonb_agg(jsonb_build_array(i.menu_item_id,i.quantity,i.customizations_json->'selections')
              ORDER BY i.menu_item_id,i.quantity,i.customizations_json->'selections') AS items
           FROM orders o JOIN order_items i ON i.order_id=o.id
           WHERE o.user_id=$1 AND o.status='DELIVERED'
             AND NOT EXISTS (SELECT 1 FROM order_groups g WHERE g.order_id=o.id)
           GROUP BY o.id,o.created_at,o.restaurant_id
         )
         SELECT id AS "orderId",count(*) OVER (PARTITION BY restaurant_id,items)::int AS frequency
         FROM baskets ORDER BY frequency DESC,created_at DESC,id LIMIT 1`,
        [user.id],
      );
      return { usual: rows[0] ?? null };
    }),
  );
  app.get(
    base,
    route(
      async (ctx, req) => {
        const { limit, offset } = page.parse(req.query);
        const { rows } = await ctx.sql.query(
          `SELECT id FROM orders WHERE user_id=$1
      ORDER BY created_at DESC,id LIMIT $2 OFFSET $3`,
          [ctx.user.id, limit, offset],
        );
        const items = [];
        for (const row of rows) {
          await advance(ctx, row.id);
          items.push(row.id);
        }
        const list = await ctx.sql.query(
          `SELECT id,restaurant_id AS "restaurantId",status,total_paise AS "totalPaise",
      payment_status AS "paymentStatus",created_at AS "createdAt" FROM orders WHERE user_id=$1 AND id=ANY($2::uuid[])
      ORDER BY created_at DESC,id`,
          [ctx.user.id, items],
        );
        return { items: list.rows, offset };
      },
      200,
      true,
    ),
  );
  app.get(
    [base + '/:id', base + '/:id/track'],
    route((ctx, req) => orderDetail(ctx, uuid.parse(req.params.id))),
  );
  app.post(
    base + '/:id/cancel',
    route(async (ctx, req) => {
      empty.parse(req.body ?? {});
      return orderDetail(ctx, uuid.parse(req.params.id), true);
    }),
  );
  app.post(
    base + '/:id/reorder',
    route(async (ctx, req) => {
      const input = z.strictObject({ replaceCart: z.boolean().default(false) }).parse(req.body ?? {});
      const order = await orderDetail(ctx, uuid.parse(req.params.id));
      const cart = await header(ctx);
      requireThat(!cart.restaurant_id || input.replaceCart, 'CART_RESTAURANT_CONFLICT');
      if (cart.restaurant_id) await clearCart(ctx);
      for (const item of order.items) {
        requireThat(item.menuItemId, 'ITEM_UNAVAILABLE');
        await appendItem(ctx, {
          menuItemId: item.menuItemId,
          selectedCustomizations: item.selectedCustomizations,
          quantity: item.quantity,
          notes: item.notes ?? undefined,
          replaceCartIfDifferentRestaurant: false,
        });
      }
      return changed(ctx, 'cart.reorder');
    }),
  );
}
