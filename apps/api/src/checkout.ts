import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Express } from 'express';
import {
  COMMERCE_DEFAULTS,
  cartResponseSchema,
  confirmHighValueSchema,
  createAddressSchema,
  evaluateConfirmationValidity,
  orderConfirmationSchema,
  placeOrderSchema,
  previewOrderRequestSchema,
  requiresHighValueConfirmation,
  type PlaceOrderInput,
} from '@twiggy-genie/shared';
import { type Context, type Route, audit, requireThat, uuid } from './server.js';
import { destination } from './addresses.js';
import { clearCart, priceCart } from './cart.js';
import { orderDetail, recordEvent } from './orders.js';

const randomId = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest();
const previewInput = previewOrderRequestSchema.extend({ addressId: uuid.optional() });

async function preview(ctx: Context, input: ReturnType<typeof previewInput.parse>) {
  const { sql, user } = ctx;
  const cart = await priceCart(ctx, true);
  const address = await destination(ctx, input.addressId);
  const confirmationId = randomId();
  const q = cart.quote;
  const high = requiresHighValueConfirmation(q.totalPaise);
  const challenge = high ? randomId() : undefined;
  await sql.query(
    `UPDATE order_confirmations SET status='INVALIDATED',invalidated_reason='USER_CANCELLED'
    WHERE user_id=$1 AND cart_id=$2 AND status='PENDING'`,
    [user.id, cart.id],
  );
  const {
    rows: [row],
  } = await sql.query(
    `INSERT INTO order_confirmations(id,user_id,cart_id,restaurant_id,address_id,
    cart_version,profile_version,quoted_subtotal_paise,quoted_discount_paise,quoted_tax_paise,quoted_delivery_fee_paise,
    quoted_total_paise,applied_coupon_code,quote_snapshot_json,requires_high_value_confirmation,high_value_challenge_hash,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,clock_timestamp()+$17*interval '1 second')
    RETURNING expires_at`,
    [
      confirmationId,
      user.id,
      cart.id,
      cart.restaurantId,
      address.id,
      cart.cartVersion,
      user.profileVersion,
      q.subtotalPaise,
      q.discountPaise,
      q.taxPaise,
      q.deliveryFeePaise,
      q.totalPaise,
      q.appliedCouponCode,
      JSON.stringify({ cart, deliveryInstructions: input.deliveryInstructions ?? null }),
      high,
      challenge ? digest(challenge).toString('hex') : null,
      COMMERCE_DEFAULTS.CONFIRMATION_TTL_SECONDS,
    ],
  );
  await audit(ctx, 'order.preview', 'cart', cart.id);
  return {
    confirmationId,
    cart,
    address,
    deliveryInstructions: input.deliveryInstructions,
    expiresAt: row.expires_at.toISOString(),
    requiresHighValueConfirmation: high,
    highValueChallengeCode: challenge,
  };
}

async function confirmHighValue(ctx: Context, input: ReturnType<typeof confirmHighValueSchema.parse>) {
  const { sql, user } = ctx;
  const args = [user.id, input.confirmationId];
  const {
    rows: [row],
  } = await sql.query(
    `SELECT high_value_challenge_hash,cart_id FROM order_confirmations
    WHERE user_id=$1 AND id=$2 AND status='PENDING' AND requires_high_value_confirmation
    AND high_value_confirmed_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE`,
    args,
  );
  requireThat(row?.high_value_challenge_hash, 'CONFIRMATION_INVALID');
  requireThat(
    timingSafeEqual(
      digest(input.highValueChallengeCode),
      Buffer.from(row.high_value_challenge_hash, 'hex'),
    ),
    'INVALID_HIGH_VALUE_CHALLENGE',
    403,
  );
  const result = await sql.query(
    `UPDATE order_confirmations SET high_value_confirmed_at=clock_timestamp(),
    high_value_challenge_hash=NULL WHERE user_id=$1 AND id=$2 AND expires_at>clock_timestamp() RETURNING id`,
    args,
  );
  requireThat(result.rows.length, 'CONFIRMATION_EXPIRED');
  await audit(ctx, 'order.high_value_confirmed', 'cart', row.cart_id);
  return { confirmed: true };
}

async function place(ctx: Context, input: PlaceOrderInput) {
  const { sql, user } = ctx;
  const {
    rows: [prior],
  } = await sql.query(
    `SELECT id,confirmation_id,payment_method,delivery_instructions FROM orders
    WHERE user_id=$1 AND idempotency_key=$2`,
    [user.id, input.idempotencyKey],
  );
  if (prior) {
    requireThat(
      prior.confirmation_id === input.confirmationId &&
        prior.payment_method === input.paymentMethod &&
        (input.deliveryInstructions === undefined ||
          input.deliveryInstructions === prior.delivery_instructions),
      'CONFLICT',
    );
    return orderDetail(ctx, prior.id);
  }
  const args = [user.id, input.confirmationId];
  // An MCP client can submit the separate challenge with placement. Verify it
  // in this transaction after the retry check so failed orders cannot burn it.
  if (input.highValueChallengeCode) {
    await confirmHighValue(ctx, {
      confirmationId: input.confirmationId,
      highValueChallengeCode: input.highValueChallengeCode,
    });
  }
  const {
    rows: [c],
  } = await sql.query(
    `SELECT *,clock_timestamp() AS checked_at FROM order_confirmations
    WHERE user_id=$1 AND id=$2 FOR UPDATE`,
    args,
  );
  requireThat(c, 'CONFIRMATION_INVALID');
  requireThat(c.status !== 'CONSUMED', 'CONFIRMATION_ALREADY_USED');
  requireThat(c.status === 'PENDING', 'CONFIRMATION_INVALID');
  requireThat(c.expires_at > c.checked_at, 'CONFIRMATION_EXPIRED');
  const cart = await priceCart(ctx, true);
  const address = await destination(ctx, c.address_id);
  const snapshot = cartResponseSchema.parse(c.quote_snapshot_json.cart);
  const instructions = c.quote_snapshot_json.deliveryInstructions;
  requireThat(
    input.deliveryInstructions === undefined || input.deliveryInstructions === instructions,
    'CONFIRMATION_INVALID',
  );
  const confirmation = orderConfirmationSchema.parse({
    confirmationId: c.id,
    userId: user.id,
    cartId: c.cart_id,
    cartVersion: c.cart_version,
    profileVersion: c.profile_version,
    restaurantId: c.restaurant_id,
    addressId: c.address_id,
    quote: snapshot.quote,
    quotedTotalPaise: c.quoted_total_paise,
    requiresHighValueConfirmation: c.requires_high_value_confirmation,
    highValueConfirmed: !!c.high_value_confirmed_at,
    status: c.status,
    expiresAt: c.expires_at.toISOString(),
    createdAt: c.created_at.toISOString(),
  });
  const q = cart.quote;
  const check = evaluateConfirmationValidity(confirmation, {
    authenticatedUserId: user.id,
    currentCartId: cart.id,
    currentCartVersion: cart.cartVersion,
    currentProfileVersion: user.profileVersion,
    liveTotalPaise: q.totalPaise,
    now: c.checked_at,
  });
  requireThat(check.valid, check.code ?? 'CONFIRMATION_INVALID');
  requireThat(
    cart.restaurantId === confirmation.restaurantId && isDeepStrictEqual(snapshot, cart),
    'PRICE_DRIFT_DETECTED',
  );

  const consumed = await sql.query(
    `UPDATE order_confirmations SET status='CONSUMED',consumed_at=clock_timestamp()
    WHERE user_id=$1 AND id=$2 AND status='PENDING' AND expires_at>clock_timestamp()
    AND (NOT requires_high_value_confirmation OR high_value_confirmed_at IS NOT NULL) RETURNING id`,
    args,
  );
  requireThat(consumed.rows.length === 1, 'CONFIRMATION_EXPIRED');
  const {
    rows: [order],
  } = await sql.query(
    `INSERT INTO orders(user_id,confirmation_id,restaurant_id,address_snapshot_json,
    payment_method,payment_status,subtotal_paise,discount_paise,tax_paise,delivery_fee_paise,total_paise,
    applied_coupon_code,idempotency_key,delivery_instructions,created_at)
    VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,clock_timestamp()) RETURNING id,created_at`,
    [
      ...args,
      cart.restaurantId,
      JSON.stringify(createAddressSchema.parse(address)),
      input.paymentMethod,
      input.paymentMethod === 'COD' ? 'COD_DUE' : 'SIMULATED_PAID',
      q.subtotalPaise,
      q.discountPaise,
      q.taxPaise,
      q.deliveryFeePaise,
      q.totalPaise,
      q.appliedCouponCode,
      input.idempotencyKey,
      instructions,
    ],
  );
  for (const i of cart.items) {
    await sql.query(
      `INSERT INTO order_items(order_id,menu_item_id,name_snapshot,diet_type_snapshot,is_jain_snapshot,
      allergen_status_snapshot,allergens_snapshot,unit_price_paise,customization_delta_paise,quantity,
      customizations_json,line_total_paise) SELECT id,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13
      FROM orders WHERE id=$1 AND user_id=$2`,
      [
        order.id,
        user.id,
        i.menuItemId,
        i.name,
        i.dietType,
        i.isJainCompatible,
        i.allergenStatus,
        i.allergens,
        i.unitPricePaise,
        i.customizationDeltaPaise,
        i.quantity,
        JSON.stringify({ selections: i.selectedCustomizations, notes: i.notes }),
        i.lineTotalPaise,
      ],
    );
  }
  await recordEvent(ctx, order.id, null, 'PLACED', order.created_at);
  await audit(ctx, 'order.place', 'order', order.id);
  await clearCart(ctx);
  return orderDetail(ctx, order.id);
}

export function mountCheckout(app: Express, route: Route) {
  const path = '/api/v1/orders';
  app.post(
    path + '/preview',
    route((ctx, req) => preview(ctx, previewInput.parse(req.body ?? {}))),
  );
  app.post(
    path + '/confirm-high-value',
    route((ctx, req) => confirmHighValue(ctx, confirmHighValueSchema.parse(req.body))),
  );
  app.post(
    path,
    route((ctx, req) => place(ctx, placeOrderSchema.parse(req.body))),
  );
}
