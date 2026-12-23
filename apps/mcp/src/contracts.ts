import { z } from 'zod';
import {
  addCartItemSchema,
  cartLineSchema,
  cartResponseSchema,
  commerceSearchSchema,
  confirmHighValueSchema,
  dietTypeSchema,
  orderResponseSchema,
  placeOrderSchema,
  previewOrderRequestSchema,
  pricePaiseSchema,
  ratingSchema,
  selectedCustomizationSchema,
  spiceLevelSchema,
} from '@twiggy-genie/shared';

// IDs are path components. Exclude separators, dot segments and encoded paths.
const catalogId = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
export const search = commerceSearchSchema.omit({ includeSecurityFixtures: true }).extend({
  excludeAllergens: z.array(z.string().trim().min(1).max(64)).max(64).optional(),
});
export const menu = search.extend({ restaurantId: catalogId });
const minutes = z.number().int().nonnegative();
const pagination = {
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  etaOrigin: z.enum(['address', 'city_center']),
};

// Allowlist tool fields. Descriptions, raw metadata, notes, user IDs and private
// address fields never enter the model's context, even in text fallback mode.
const restaurant = z.object({
  id: catalogId,
  name: z.string(),
  cuisines: z.array(z.string()),
  city: z.string(),
  rating: ratingSchema,
  isOpen: z.boolean(),
  openHours: z
    .string()
    .regex(/^\d\d:\d\d-\d\d:\d\d$/)
    .optional(),
  pricePaise: pricePaiseSchema.nullable(),
  deliveryFeePaise: pricePaiseSchema,
  minOrderPaise: pricePaiseSchema,
  prepTimeMin: minutes.nullable(),
  etaMin: minutes.nullable(),
});
const dish = z.object({
  id: catalogId,
  restaurantId: catalogId,
  name: z.string(),
  category: z.string(),
  pricePaise: pricePaiseSchema,
  rating: ratingSchema,
  dietType: dietTypeSchema,
  isJainCompatible: z.boolean(),
  allergenStatus: z.literal('verified'),
  allergens: z.array(z.string()),
  spiceLevel: spiceLevelSchema,
  spice: z.number().int().min(0).max(5),
  prepTimeMin: minutes,
  etaMin: minutes.nullable(),
  isOpen: z.boolean(),
  customizations: z.array(
    z.object({
      id: catalogId,
      name: z.string(),
      required: z.boolean(),
      minSelect: z.number().int(),
      maxSelect: z.number().int(),
      options: z.array(
        z.object({
          id: catalogId,
          name: z.string(),
          priceDeltaPaise: pricePaiseSchema,
          isAvailable: z.boolean(),
          dietType: dietTypeSchema.optional(),
          isJainCompatible: z.boolean().optional(),
          allergens: z.array(z.string()).nullable(),
          allergenStatus: z.enum(['unknown', 'verified']),
        }),
      ),
    }),
  ),
});
export const restaurants = z.object({ ...pagination, items: z.array(restaurant) });
export const dishes = z.object({
  ...pagination,
  restaurant: restaurant.optional(),
  items: z.array(dish),
});

const selections = z.array(selectedCustomizationSchema.strict()).max(50);
const line = cartLineSchema
  .omit({ notes: true })
  .extend({
    menuItemId: catalogId,
    allergens: z.array(z.string()).nullable(),
  })
  .strip();
export const cart = cartResponseSchema.extend({ items: z.array(line) });
export const order = orderResponseSchema
  .omit({ address: true, deliveryInstructions: true })
  .extend({
    items: z.array(line.extend({ menuItemId: catalogId.nullable() })),
  })
  .strip();

const quantity = addCartItemSchema.shape.quantity;
const extra = { selectedCustomizations: selections.optional(), notes: addCartItemSchema.shape.notes };
const addFields = {
  menuItemId: catalogId,
  quantity,
  ...extra,
  replaceCartIfDifferentRestaurant: z.boolean().optional(),
};
const cartItemId = z.uuid();
export const mutation = z.strictObject({
  action: z.enum(['add', 'update', 'remove', 'replace', 'clear', 'reorder']).default('add'),
  ...addFields,
  menuItemId: catalogId.optional(),
  quantity: quantity.optional(),
  cartItemId: cartItemId.optional(),
  orderId: z.uuid().optional(),
  replaceCart: z.boolean().optional(),
});
// Keep the top-level schema an object for MCP clients, then enforce each
// operation's exact fields before making any upstream request.
export const operation = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), ...addFields }),
  z.strictObject({ action: z.literal('update'), cartItemId, quantity: quantity.optional(), ...extra }),
  z.strictObject({ action: z.literal('remove'), cartItemId }),
  z.strictObject({ action: z.literal('replace'), cartItemId, ...addFields }),
  z.strictObject({ action: z.literal('clear') }),
  z.strictObject({
    action: z.literal('reorder'),
    orderId: z.uuid(),
    replaceCart: z.boolean().optional(),
  }),
]);

export const preview = previewOrderRequestSchema.extend({ addressId: z.uuid().optional() });
export const quote = z.object({
  confirmationId: confirmHighValueSchema.shape.confirmationId,
  expiresAt: z.iso.datetime(),
  cart,
  requiresHighValueConfirmation: z.boolean(),
  highValueChallengeCode: confirmHighValueSchema.shape.highValueChallengeCode.optional(),
});
export const place = placeOrderSchema.omit({ source: true }).extend({
  idempotencyKey: placeOrderSchema.shape.idempotencyKey.optional(),
});
export const withOrder = z.strictObject({ orderId: z.uuid() });
