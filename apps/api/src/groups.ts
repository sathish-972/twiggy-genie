import { createHash, randomBytes } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import {
  COMMERCE_DEFAULTS,
  calculateOrderQuotePaise,
  cartResponseSchema,
  confirmHighValueSchema,
  dietaryPreferencesSchema,
  placeOrderSchema,
  sanitizePlainText,
} from '@twiggy-genie/shared';
import { type Context, type Route, requireThat, empty, uuid, audit } from './server.js';
import { dish, liveRestaurant } from './catalog.js';
import { priceSelection } from './cart.js';
import { confirmHighValue, place, preview } from './checkout.js';

const key = z.string().trim().min(1).max(160);
const quantity = z.number().int().min(1).max(COMMERCE_DEFAULTS.MAX_ITEM_QUANTITY);
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
type Group = {
  id: string;
  owner_id: string;
  restaurant_id: string;
  version: number;
  closed_at: Date | null;
  order_id: string | null;
  invite_expires: Date | null;
};
async function member({ sql, user }: Context, id: string, owner = false, allowClosed = false) {
  const {
    rows: [g],
  } = await sql.query<Group>(
    `SELECT g.* FROM order_groups g JOIN group_members m ON m.group_id=g.id
    WHERE g.id=$1 AND m.user_id=$2 FOR NO KEY UPDATE OF g`,
    [id, user.id],
  );
  requireThat(g, 'NOT_FOUND', 404);
  requireThat(!owner || g.owner_id === user.id, 'FORBIDDEN', 403);
  requireThat(allowClosed || !g.closed_at, 'CONFLICT');
  return g;
}

// The authenticated caller holds the group lock. Do not wait for a member who
// already holds their user lock while waiting to edit this group.
async function basket(ctx: Context, g: Group, mode: 'read' | 'edit' | 'checkout') {
  const { user, sql } = ctx;
  const r = await liveRestaurant(sql, g.restaurant_id);
  const checkout = mode === 'checkout';
  const members = await sql.query(
    `SELECT u.id,u.name,u.city,u.public_diet_profile,u.max_spice_level,
    u.allergies_to_avoid,u.default_budget_paise,u.profile_version FROM group_members m
    JOIN users u ON u.id=m.user_id WHERE m.group_id=$1 ORDER BY m.joined_at,u.id` +
      (checkout ? ' FOR SHARE OF u NOWAIT' : ''),
    [g.id],
  );
  const { rows } = await sql.query(
    `SELECT d.*,i.id AS line_id,i.user_id,i.quantity FROM group_items i
    JOIN menu_items d ON d.id=i.menu_item_id WHERE i.group_id=$1 ORDER BY i.id FOR SHARE OF d`,
    [g.id],
  );
  if (mode !== 'read') requireThat(r.isOpen, 'RESTAURANT_CLOSED');
  const profiles: Record<string, number> = {};
  const contributors = members.rows.map((m) => {
    const prefs = dietaryPreferencesSchema.parse({
      dietProfile: m.public_diet_profile,
      maxSpiceLevel: m.max_spice_level ?? undefined,
      allergiesToAvoid: m.allergies_to_avoid,
      defaultBudgetPaise: m.default_budget_paise ?? undefined,
    });
    const validate = checkout || (mode === 'edit' && m.id === user.id);
    if (validate) requireThat(m.city === r.city, 'CONFLICT');
    profiles[m.id] = m.profile_version;
    const items = rows
      .filter((i) => i.user_id === m.id)
      .map((i) => {
        const food = dish(i);
        requireThat(food.restaurantId === r.id, 'CART_RESTAURANT_CONFLICT');
        if (validate) priceSelection(food, [], prefs);
        return {
          id: i.line_id,
          menuItemId: food.id,
          name: sanitizePlainText(food.name),
          quantity: i.quantity,
          selectedCustomizations: [],
          notes: null,
          unitPricePaise: food.pricePaise,
          customizationDeltaPaise: 0,
          lineTotalPaise: i.quantity * food.pricePaise,
          allergenStatus: food.allergenStatus,
          allergens: food.allergens,
          dietType: food.dietType,
          isJainCompatible: food.isJainCompatible,
        };
      });
    const subtotalPaise = items.reduce((s, i) => s + i.lineTotalPaise, 0);
    if (validate)
      requireThat(subtotalPaise <= (prefs.defaultBudgetPaise ?? 100000000), 'BUDGET_EXCEEDED');
    return {
      name: m.name,
      mine: m.id === user.id,
      owner: m.id === g.owner_id,
      items,
      subtotalPaise,
    };
  });
  const items = contributors.flatMap((m) => m.items);
  const subtotalPaise = contributors.reduce((s, m) => s + m.subtotalPaise, 0);
  const quote = calculateOrderQuotePaise({
    subtotalPaise,
    restaurantDeliveryFeePaise: r.deliveryFeePaise,
  });
  if (mode !== 'read') {
    requireThat(items.length <= COMMERCE_DEFAULTS.MAX_CART_ITEMS, 'VALIDATION_ERROR', 400);
    const owner = members.rows.find((m) => m.id === g.owner_id);
    requireThat(quote.totalPaise <= (owner?.default_budget_paise ?? 100000000), 'BUDGET_EXCEEDED');
  }
  if (checkout) {
    requireThat(items.length, 'CONFLICT');
    requireThat(subtotalPaise >= r.minOrderPaise, 'MIN_ORDER_NOT_MET');
  }
  const cart = cartResponseSchema.parse({
    id: g.id,
    restaurantId: r.id,
    cartVersion: g.version,
    quote,
    items,
  });
  const own = g.owner_id === user.id;
  return {
    cart,
    profiles,
    view: {
      id: g.id,
      version: g.version,
      restaurantId: r.id,
      restaurant: sanitizePlainText(r.name),
      open: r.isOpen,
      city: r.city,
      owner: own,
      closed: !!g.closed_at,
      orderId: own ? g.order_id : undefined,
      inviteExpires: own ? g.invite_expires : undefined,
      members: contributors,
      quote,
    },
  };
}

export function mountGroups(app: Express, route: Route) {
  const root = '/api/v1/groups',
    path = root + '/:id';
  app.get(
    root,
    route(
      async ({ sql, user }) =>
        (
          await sql.query(
            `SELECT g.id,r.name AS restaurant,g.owner_id=$1 AS owner
  FROM order_groups g JOIN group_members m ON m.group_id=g.id JOIN restaurants r ON r.id=g.restaurant_id
  WHERE m.user_id=$1 AND g.closed_at IS NULL ORDER BY g.created_at DESC`,
            [user.id],
          )
        ).rows,
    ),
  );
  app.post(
    root,
    route(async (ctx, req) => {
      const { restaurantId } = z.strictObject({ restaurantId: key }).parse(req.body);
      const r = await liveRestaurant(ctx.sql, restaurantId);
      requireThat(r.isOpen, 'RESTAURANT_CLOSED');
      requireThat(r.city === ctx.user.city, 'CONFLICT');
      const {
        rows: [g],
      } = await ctx.sql.query(
        'INSERT INTO order_groups(owner_id,restaurant_id) VALUES ($1,$2) RETURNING id',
        [ctx.user.id, r.id],
      );
      await ctx.sql.query('INSERT INTO group_members(group_id,user_id) VALUES ($1,$2)', [
        g.id,
        ctx.user.id,
      ]);
      await audit(ctx, 'group.create', 'group', g.id);
      return { id: g.id };
    }, 201),
  );
  app.post(
    root + '/join',
    route(async (ctx, req) => {
      const { token } = z
        .strictObject({ token: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) })
        .parse(req.body);
      const {
        rows: [g],
      } = await ctx.sql.query(
        `SELECT g.id FROM order_groups g JOIN restaurants r ON r.id=g.restaurant_id
     WHERE invite_hash=$1 AND closed_at IS NULL AND invite_expires>clock_timestamp() AND r.city=$2
     FOR NO KEY UPDATE OF g`,
        [digest(token), ctx.user.city],
      );
      requireThat(g, 'NOT_FOUND', 404);
      const added = await ctx.sql.query(
        `INSERT INTO group_members(group_id,user_id)
    SELECT id,$2 FROM order_groups WHERE id=$1 AND invite_expires>clock_timestamp()
    AND (SELECT count(*) FROM group_members WHERE group_id=$1)<12
    ON CONFLICT DO NOTHING RETURNING group_id`,
        [g.id, ctx.user.id],
      );
      if (!added.rows.length) await member(ctx, g.id);
      await audit(ctx, 'group.join', 'group', g.id);
      return { id: g.id };
    }),
  );
  for (const stream of [false, true])
    app.get(
      path + (stream ? '/events' : ''),
      route(
        async (ctx, req) => {
          const g = await member(ctx, uuid.parse(req.params.id), false, true);
          return (await basket(ctx, g, 'read')).view;
        },
        200,
        false,
        stream,
      ),
    );

  for (const method of ['post', 'delete'] as const)
    app[method](
      path + '/invite',
      route(async (ctx, req) => {
        empty.parse(req.body ?? {});
        const g = await member(ctx, uuid.parse(req.params.id), true);
        const token = method === 'post' ? randomBytes(32).toString('base64url') : null;
        const {
          rows: [r],
        } = await ctx.sql.query(
          `UPDATE order_groups SET invite_hash=$3,
    invite_expires=CASE WHEN $3::text IS NOT NULL THEN clock_timestamp()+interval '30 minutes' END,
    version=version+1 WHERE id=$1 AND owner_id=$2 RETURNING invite_expires`,
          [g.id, ctx.user.id, token ? digest(token) : null],
        );
        await audit(ctx, token ? 'group.invite' : 'group.revoke', 'group', g.id);
        return { token, expires: r.invite_expires };
      }),
    );
  app.delete(
    path,
    route(async (ctx, req) => {
      empty.parse(req.body ?? {});
      const g = await member(ctx, uuid.parse(req.params.id));
      if (g.owner_id === ctx.user.id) {
        await ctx.sql.query(
          `UPDATE order_groups SET closed_at=clock_timestamp(),invite_hash=NULL,invite_expires=NULL,version=version+1
      WHERE id=$1 AND owner_id=$2`,
          [g.id, ctx.user.id],
        );
        await ctx.sql.query(
          `UPDATE order_confirmations SET status='INVALIDATED',invalidated_reason='USER_CANCELLED'
      WHERE group_id=$1 AND user_id=$2 AND status='PENDING'`,
          [g.id, ctx.user.id],
        );
      } else
        await ctx.sql.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
          g.id,
          ctx.user.id,
        ]);
      return { left: true };
    }),
  );

  for (const method of ['post', 'patch', 'delete'] as const)
    app[method](
      path + '/items' + (method === 'post' ? '' : '/:line'),
      route(async (ctx, req) => {
        const g = await member(ctx, uuid.parse(req.params.id));
        const args = [g.id, ctx.user.id];
        if (method === 'post') {
          const input = z
            .strictObject({ menuItemId: key, quantity: quantity.default(1) })
            .parse(req.body);
          const result = await ctx.sql.query(
            `INSERT INTO group_items(group_id,user_id,menu_item_id,quantity)
       SELECT $1,$2,id,$4 FROM menu_items WHERE id=$3 AND restaurant_id=$5
       ON CONFLICT(group_id,user_id,menu_item_id) DO UPDATE SET quantity=group_items.quantity+excluded.quantity RETURNING id`,
            [...args, input.menuItemId, input.quantity, g.restaurant_id],
          );
          requireThat(result.rows.length, 'NOT_FOUND', 404);
        } else {
          const line = uuid.parse(req.params.line);
          if (method === 'delete') empty.parse(req.body ?? {});
          const result =
            method === 'delete'
              ? await ctx.sql.query(
                  'DELETE FROM group_items WHERE group_id=$1 AND user_id=$2 AND id=$3 RETURNING id',
                  [...args, line],
                )
              : await ctx.sql.query(
                  'UPDATE group_items SET quantity=$4 WHERE group_id=$1 AND user_id=$2 AND id=$3 RETURNING id',
                  [...args, line, z.strictObject({ quantity }).parse(req.body).quantity],
                );
          requireThat(result.rows.length, 'NOT_FOUND', 404);
        }
        const current = await member(ctx, g.id);
        return (await basket(ctx, current, method === 'delete' ? 'read' : 'edit')).view;
      }),
    );
  app.post(
    path + '/preview',
    route(async (ctx, req) => {
      empty.parse(req.body ?? {});
      const g = await member(ctx, uuid.parse(req.params.id), true);
      const priced = await basket(ctx, g, 'checkout');
      return { ...(await preview(ctx, {}, priced)), group: priced.view };
    }),
  );
  app.post(
    path + '/approve',
    route(async (ctx, req) => {
      const g = await member(ctx, uuid.parse(req.params.id), true);
      return confirmHighValue(ctx, confirmHighValueSchema.parse(req.body), g.id);
    }),
  );
  app.post(
    path + '/place',
    route(async (ctx, req) => {
      const g = await member(ctx, uuid.parse(req.params.id), true, true);
      const input = placeOrderSchema.parse(req.body);
      return place(ctx, input, {
        id: g.id,
        reprice: async () => {
          requireThat(!g.closed_at, 'CONFLICT');
          return basket(ctx, g, 'checkout');
        },
      });
    }),
  );
}
