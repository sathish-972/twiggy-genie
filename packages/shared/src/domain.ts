import { z } from 'zod';
import {
  ALLERGEN_STATUSES,
  COMMERCE_DEFAULTS,
  COMMON_ALLERGENS,
  CONFIRMATION_INVALIDATION_REASONS,
  CONFIRMATION_STATUSES,
  CURRENCY_CODE,
  DATASET_SOURCES,
  DIET_TYPES,
  PUBLIC_DIET_TYPES,
  SPICE_LEVELS,
} from './constants.js';

// ---------------------------------------------------------------------------
// Common & Health / Error Envelopes
// ---------------------------------------------------------------------------

export const datasetSourceSchema = z.enum(DATASET_SOURCES);
export type DatasetSource = z.infer<typeof datasetSourceSchema>;

/**
 * Exact public evaluation API diet values (user dietary profile / API filter).
 */
export const publicDietTypeSchema = z.enum(PUBLIC_DIET_TYPES);
export type PublicDietType = z.infer<typeof publicDietTypeSchema>;

/**
 * Internal catalogue dish diet classification (distinct from user profile).
 */
export const dietTypeSchema = z.enum(DIET_TYPES);
export type DietType = z.infer<typeof dietTypeSchema>;

export const spiceLevelSchema = z.enum(SPICE_LEVELS);
export type SpiceLevel = z.infer<typeof spiceLevelSchema>;

export const allergenStatusSchema = z.enum(ALLERGEN_STATUSES);
export type AllergenStatus = z.infer<typeof allergenStatusSchema>;

/**
 * Canonical allergen token schema. Unknown allergen tokens are preserved
 * separately inside `unrecognizedAllergens` rather than silently treated as safe.
 */
export const allergenSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(64)
  .transform((value) => value.replace(/\s+/g, '_'));
export type Allergen = z.infer<typeof allergenSchema>;

const KNOWN_ALLERGEN_SET = new Set<string>(COMMON_ALLERGENS);

// Keep the organizer's labels in the catalog. Match both spellings against
// existing saved preferences and synthetic fixtures when checking a dish.
function allergenMatchKey(token: string): string {
  const normalized = token.trim().toLowerCase().replace(/[\s-]+/g, '_');
  switch (normalized) {
    case 'groundnut':
    case 'groundnuts':
    case 'moongphali':
    case 'मूंगफली':
    case 'मूँगफली':
    case 'peanut': return 'peanuts';
    case 'milk':
    case 'milk_products':
    case 'दूध': return 'dairy';
    case 'soya':
    case 'soybean':
    case 'soybeans': return 'soy';
    case 'almond':
    case 'almonds':
    case 'cashew':
    case 'cashews':
    case 'walnut':
    case 'walnuts':
    case 'pistachio':
    case 'pistachios':
    case 'tree_nut': return 'tree_nuts';
    case 'prawn':
    case 'prawns':
    case 'shrimp':
    case 'crab': return 'shellfish';
    case 'egg': return 'eggs';
    case 'nut': return 'nuts';
    default: return normalized;
  }
}

export function isKnownAllergen(token: string): boolean {
  return KNOWN_ALLERGEN_SET.has(allergenMatchKey(token));
}

export const pricePaiseSchema = z.number().int().nonnegative().max(100_000_000);
export const ratingSchema = z.number().min(0).max(5);
export const metadataSchema = z.record(z.string(), z.unknown()).default({});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string().min(1),
  version: z.string().min(1),
  timestamp: z.string().min(1),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

// ---------------------------------------------------------------------------
// Explicit Dietary Mapping & Compatibility Rules
// (Keeps dish classifications distinct from user dietary profiles!)
// ---------------------------------------------------------------------------

export interface DishDietaryClassification {
  dietType: DietType;
  isJainCompatible: boolean;
}

/**
 * Maps a public user dietary profile / evaluation API diet value to the set of
 * compatible internal catalogue dish classifications.
 * Note: For 'jain', the caller MUST also enforce `isJainCompatible === true`.
 */
export function mapPublicDietToAllowedInternalDiets(
  profile: PublicDietType,
): readonly DietType[] {
  switch (profile) {
    case 'jain':
      return ['veg', 'vegan'];
    case 'veg':
      return ['veg', 'vegan'];
    case 'eggetarian':
      return ['veg', 'vegan', 'egg'];
    case 'nonveg':
      return ['veg', 'vegan', 'egg', 'non_veg'];
  }
}

/**
 * Evaluates whether a catalogue dish is compatible with a user's public diet profile.
 */
export function isDishCompatibleWithDietProfile(
  dish: DishDietaryClassification,
  profile: PublicDietType,
): boolean {
  if (profile === 'jain') {
    return dish.isJainCompatible && (dish.dietType === 'veg' || dish.dietType === 'vegan');
  }
  const allowed = mapPublicDietToAllowedInternalDiets(profile);
  return allowed.includes(dish.dietType);
}

/**
 * Checks allergen safety for a dish against a user's allergen avoidance list.
 * Distinguishes verified empty allergen lists (`allergenStatus === 'verified'`, `allergens: []`)
 * from missing/unverified metadata (`allergenStatus === 'unknown'`, `allergens: null`)
 * and unrecognized allergen labels (`unrecognizedAllergens.length > 0`).
 */
export interface AllergenSafetyResult {
  status: 'SAFE' | 'CONFLICT' | 'UNVERIFIED';
  matchedAllergens: string[];
  unknownAllergens: string[];
  reason?: string;
}

export function checkAllergenSafety(
  dish: {
    allergenStatus: AllergenStatus;
    allergens: string[] | null;
    unrecognizedAllergens?: string[];
  },
  allergiesToAvoid: readonly string[],
): AllergenSafetyResult {
  const normalizedAvoid = new Set(allergiesToAvoid.map(allergenMatchKey).filter(Boolean));
  if (normalizedAvoid.has('nuts')) {
    normalizedAvoid.add('peanuts');
    normalizedAvoid.add('tree_nuts');
  }
  const unrecognized = [...new Set([
    ...(dish.unrecognizedAllergens ?? []),
    ...(dish.allergens ?? []).filter(a => !isKnownAllergen(a)),
    ...allergiesToAvoid.filter(a => !isKnownAllergen(a)),
  ])];

  if (dish.allergenStatus === 'unknown' || dish.allergens === null) {
    return {
      status: 'UNVERIFIED',
      matchedAllergens: [],
      unknownAllergens: unrecognized,
      reason: 'Cannot verify allergen safety: dish allergen metadata is missing.',
    };
  }

  const matched = dish.allergens.filter((allergen) => {
    const key = allergenMatchKey(allergen);
    return normalizedAvoid.has(key) ||
      (key === 'nuts' && (normalizedAvoid.has('peanuts') || normalizedAvoid.has('tree_nuts')));
  });
  if (matched.length > 0) {
    return {
      status: 'CONFLICT',
      matchedAllergens: matched,
      unknownAllergens: unrecognized,
      reason: `Dish contains avoided allergen(s): ${matched.join(', ')}.`,
    };
  }

  if (unrecognized.length > 0) {
    return {
      status: 'UNVERIFIED',
      matchedAllergens: [],
      unknownAllergens: unrecognized,
      reason: 'Cannot verify all allergen labels and preferences.',
    };
  }

  return {
    status: 'SAFE',
    matchedAllergens: [],
    unknownAllergens: [],
  };
}

// ---------------------------------------------------------------------------
// Users, Auth, Eval Token Contract & Dietary Preferences
// ---------------------------------------------------------------------------

export const userRoleSchema = z.enum(['customer', 'admin']);
export type UserRole = z.infer<typeof userRoleSchema>;

export const dietaryPreferencesSchema = z.object({
  dietProfile: publicDietTypeSchema.default('nonveg'),
  maxSpiceLevel: spiceLevelSchema.optional(),
  allergiesToAvoid: z.array(allergenSchema).default([]),
  defaultBudgetPaise: pricePaiseSchema.optional(),
});
export type DietaryPreferences = z.infer<typeof dietaryPreferencesSchema>;

export const userPublicSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1).max(120),
  role: userRoleSchema,
  city: z.string().min(1).max(120).optional(),
  profileVersion: z.number().int().min(1).default(1),
  isEvalAccount: z.boolean().default(false),
  dietaryPreferences: dietaryPreferencesSchema,
  createdAt: z.string().min(1),
});
export type UserPublic = z.infer<typeof userPublicSchema>;

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(255),
    password: z.string().min(8).max(128),
    city: z.string().trim().min(2).max(120).default('Bengaluru'),
    dietProfile: publicDietTypeSchema.default('nonveg'),
    maxSpiceLevel: spiceLevelSchema.optional(),
    allergiesToAvoid: z.array(allergenSchema).default([]),
    defaultBudgetPaise: pricePaiseSchema.optional(),
  })
  .strict();
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(255),
    password: z.string().min(1).max(128),
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    city: z.string().trim().min(2).max(120).optional(),
    dietProfile: publicDietTypeSchema.optional(),
    maxSpiceLevel: spiceLevelSchema.nullable().optional(),
    allergiesToAvoid: z.array(allergenSchema).optional(),
    defaultBudgetPaise: pricePaiseSchema.nullable().optional(),
  })
  .strict();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const refreshTokenRequestSchema = z
  .object({
    refreshToken: z.string().trim().min(16).max(512),
  })
  .strict();

/**
 * Contract for required endpoint POST /api/eval/token.
 * Creates a fresh, isolated user account for every request.
 * Accepts exact public diet values (veg, jain, eggetarian, nonveg).
 * Strict schema prevents arbitrary userId/role injection.
 */
export const evalTokenRequestSchema = z
  .object({
    diet: publicDietTypeSchema,
    allergens: z.array(allergenSchema),
    city: z.string().trim().min(2).max(120),
    // Public profiles use rupees. Only the commerce domain uses paise.
    budget: z.number().nonnegative().max(1_000_000).optional(),
  })
  .strict();
export type EvalTokenRequest = z.infer<typeof evalTokenRequestSchema>;
export const evalTokenResponseSchema = z.strictObject({ token: z.string().min(1) });

export const tokenPayloadSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  role: userRoleSchema,
  iss: z.string().min(1),
  aud: z.union([z.string().min(1), z.array(z.string().min(1))]),
  iat: z.number().int().optional(),
  exp: z.number().int().optional(),
});
export type TokenPayload = z.infer<typeof tokenPayloadSchema>;

// ---------------------------------------------------------------------------
// Locations & Delivery Addresses
// ---------------------------------------------------------------------------

export const geoLocationSchema = z.object({
  addressLine: z.string().trim().min(1).max(300).optional(),
  neighborhood: z.string().trim().min(1).max(120).optional(),
  city: z.string().trim().min(1).max(120),
  state: z.string().trim().min(1).max(120).optional(),
  postalCode: z.string().trim().min(1).max(20).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export type GeoLocation = z.infer<typeof geoLocationSchema>;

export const createAddressSchema = z.object({
  label: z.string().trim().min(1).max(60),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  neighborhood: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(120),
  state: z.string().trim().min(2).max(120),
  postalCode: z.string().trim().min(3).max(20),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().default(false),
});
export type CreateAddressInput = z.infer<typeof createAddressSchema>;

export const addressSchema = createAddressSchema.extend({
  id: z.string().min(1),
  userId: z.string().min(1),
  createdAt: z.string().min(1),
});
export type Address = z.infer<typeof addressSchema>;

// ---------------------------------------------------------------------------
// Catalog: Restaurants, Menu Items, Customizations & Coupons
// ---------------------------------------------------------------------------

export const customizationOptionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    priceDeltaPaise: pricePaiseSchema.default(0),
    dietType: dietTypeSchema.optional(),
    isJainCompatible: z.boolean().optional(),
    allergenStatus: allergenStatusSchema.default('unknown'),
    allergens: z.array(allergenSchema).nullable().default(null),
    unrecognizedAllergens: z.array(z.string().trim().min(1)).default([]),
    isAvailable: z.boolean().default(true),
  })
  .superRefine((opt, ctx) => {
    if (opt.allergenStatus === 'verified' && opt.allergens === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['allergens'],
        message: 'Verified allergenStatus requires an allergens array (use [] for allergen-free).',
      });
    }
    if (opt.allergenStatus === 'unknown' && opt.allergens !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['allergens'],
        message: 'Unknown allergenStatus must set allergens to null so missing data is never confused with allergen-free.',
      });
    }
  });
export type CustomizationOption = z.infer<typeof customizationOptionSchema>;

export const customizationGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  required: z.boolean().default(false),
  minSelect: z.number().int().nonnegative().default(0),
  maxSelect: z.number().int().positive().default(1),
  options: z.array(customizationOptionSchema).min(1),
});
export type CustomizationGroup = z.infer<typeof customizationGroupSchema>;

export const restaurantSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1).max(140),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  cuisines: z.array(z.string().trim().min(1)).min(1),
  location: geoLocationSchema,
  rating: ratingSchema.default(0),
  ratingCount: z.number().int().nonnegative().default(0),
  avgPrepTimeMin: z.number().int().positive().max(240).default(25),
  deliveryFeePaise: pricePaiseSchema.default(COMMERCE_DEFAULTS.DEFAULT_DELIVERY_FEE_PAISE),
  minOrderPaise: pricePaiseSchema.default(0),
  priceTier: z.number().int().min(1).max(4).optional(),
  isOpen: z.boolean().default(true),
  acceptsJain: z.boolean().default(false),
  supportedDietTypes: z.array(dietTypeSchema).min(1).default(['veg']),
  tags: z.array(z.string().trim().min(1)).default([]),
  isSecurityTestFixture: z.boolean().default(false),
  dataSource: datasetSourceSchema,
  metadata: metadataSchema,
});
export type Restaurant = z.infer<typeof restaurantSchema>;

export const menuItemSchema = z
  .object({
    id: z.string().min(1),
    restaurantId: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).default(''),
    category: z.string().trim().min(1).max(120).default('Main Course'),
    pricePaise: pricePaiseSchema,
    dietType: dietTypeSchema,
    isJainCompatible: z.boolean().default(false),
    spiceLevel: spiceLevelSchema.default('mild'),
    allergenStatus: allergenStatusSchema,
    allergens: z.array(allergenSchema).nullable(),
    unrecognizedAllergens: z.array(z.string().trim().min(1)).default([]),
    calories: z.number().int().nonnegative().max(10_000).optional(),
    prepTimeMin: z.number().int().positive().max(240).optional(),
    rating: ratingSchema.optional(),
    isAvailable: z.boolean().default(true),
    customizations: z.array(customizationGroupSchema).default([]),
    tags: z.array(z.string().trim().min(1)).default([]),
    isSecurityTestFixture: z.boolean().default(false),
    dataSource: datasetSourceSchema,
    metadata: metadataSchema,
  })
  .superRefine((item, ctx) => {
    if (item.allergenStatus === 'verified' && item.allergens === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['allergens'],
        message: 'Verified allergenStatus requires an allergens array (use [] for verified allergen-free).',
      });
    }
    if (item.allergenStatus === 'unknown' && item.allergens !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['allergens'],
        message: 'Unknown allergenStatus must set allergens to null.',
      });
    }
    if (item.isJainCompatible && item.dietType !== 'veg' && item.dietType !== 'vegan') {
      ctx.addIssue({
        code: 'custom',
        path: ['isJainCompatible'],
        message: 'Only veg or vegan dishes can be marked Jain compatible.',
      });
    }
  });
export type MenuItem = z.infer<typeof menuItemSchema>;

export const couponSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(40),
  description: z.string().trim().max(300).default(''),
  discountType: z.enum(['percentage', 'flat_paise']),
  value: z.number().int().positive(),
  minOrderPaise: pricePaiseSchema.default(0),
  maxDiscountPaise: pricePaiseSchema.nullable().optional(),
  isActive: z.boolean().default(true),
  expiresAt: z.string().datetime().nullable().optional(),
  dataSource: datasetSourceSchema.default('synthetic_dev'),
});
export type Coupon = z.infer<typeof couponSchema>;

export const catalogBundleSchema = z.object({
  schemaVersion: z.literal('1.1'),
  dataSource: datasetSourceSchema,
  isSynthetic: z.boolean(),
  datasetVersion: z.string().min(1),
  notes: z.string().optional(),
  importedAt: z.string().min(1),
  restaurants: z.array(restaurantSchema),
  menuItems: z.array(menuItemSchema),
  coupons: z.array(couponSchema).default([]),
});
export type CatalogBundle = z.infer<typeof catalogBundleSchema>;

// ---------------------------------------------------------------------------
// Search & Filtering (Public Evaluation API accepts exact diet values!)
// ---------------------------------------------------------------------------

export const catalogSearchQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  cuisine: z.string().trim().max(80).optional(),
  /** Public evaluation API diet filter: exact values veg, jain, eggetarian, nonveg */
  diet: publicDietTypeSchema.optional(),
  /** Optional internal catalogue diet filter (distinct from public user profile) */
  internalDietTypes: z.array(dietTypeSchema).optional(),
  jainOnly: z.boolean().optional(),
  excludeAllergens: z.array(allergenSchema).optional(),
  excludeUnverifiedAllergens: z.boolean().default(false),
  maxSpiceLevel: spiceLevelSchema.optional(),
  maxPricePaise: pricePaiseSchema.optional(),
  minRating: ratingSchema.optional(),
  maxPrepTimeMin: z.number().int().positive().max(240).optional(),
  city: z.string().trim().max(120).optional(),
  neighborhood: z.string().trim().max(120).optional(),
  openOnly: z.boolean().default(true),
  includeSecurityFixtures: z.boolean().default(false),
  sortBy: z.enum(['relevance', 'rating_desc', 'price_asc', 'price_desc', 'prep_time_asc']).default('relevance'),
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
});
export type CatalogSearchQuery = z.infer<typeof catalogSearchQuerySchema>;

export const commerceSearchSchema = catalogSearchQuerySchema.extend({
  maxEtaMin: z.number().int().positive().max(720).optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
  minPricePaise: z.number().int().nonnegative().optional(),
  addressId: z.uuid().optional(),
  sortBy: z.enum([...catalogSearchQuerySchema.shape.sortBy.unwrap().options, 'eta_asc']).default('relevance'),
}).strict();

export const SPICE_RANK: Record<SpiceLevel, number> = {
  none: 0,
  mild: 1,
  medium: 2,
  hot: 3,
  extra_hot: 4,
};

// ---------------------------------------------------------------------------
// Cart, Quote, Server-Generated Confirmation & Order State Machine
// ---------------------------------------------------------------------------

export const selectedCustomizationSchema = z.object({
  groupId: z.string().min(1),
  optionIds: z.array(z.string().min(1)).min(1),
});
export type SelectedCustomization = z.infer<typeof selectedCustomizationSchema>;

export const addCartItemSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(COMMERCE_DEFAULTS.MAX_ITEM_QUANTITY),
  selectedCustomizations: z.array(selectedCustomizationSchema).default([]),
  notes: z.string().trim().max(300).optional(),
  replaceCartIfDifferentRestaurant: z.boolean().default(false),
});
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(1).max(COMMERCE_DEFAULTS.MAX_ITEM_QUANTITY),
  notes: z.string().trim().max(300).optional(),
});
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

export const applyCouponSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(40),
});
export type ApplyCouponInput = z.infer<typeof applyCouponSchema>;

export const replaceCartSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            menuItemId: z.string().min(1),
            quantity: z.number().int().min(1).max(COMMERCE_DEFAULTS.MAX_ITEM_QUANTITY),
            selectedCustomizations: z.array(selectedCustomizationSchema).default([]),
            notes: z.string().trim().max(300).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(COMMERCE_DEFAULTS.MAX_CART_ITEMS),
    couponCode: z.string().trim().toUpperCase().min(2).max(40).optional(),
  })
  .strict();
export type ReplaceCartInput = z.infer<typeof replaceCartSchema>;

export const orderQuoteSchema = z.object({
  currency: z.literal(CURRENCY_CODE),
  subtotalPaise: pricePaiseSchema,
  discountPaise: pricePaiseSchema,
  taxPaise: pricePaiseSchema,
  deliveryFeePaise: pricePaiseSchema,
  totalPaise: pricePaiseSchema,
  appliedCouponCode: z.string().nullable(),
});
export type OrderQuote = z.infer<typeof orderQuoteSchema>;

export const confirmationStatusSchema = z.enum(CONFIRMATION_STATUSES);
export type ConfirmationStatus = z.infer<typeof confirmationStatusSchema>;

export const confirmationInvalidationReasonSchema = z.enum(CONFIRMATION_INVALIDATION_REASONS);
export type ConfirmationInvalidationReason = z.infer<typeof confirmationInvalidationReasonSchema>;

/**
 * Returns true when an order total strictly exceeds the ₹2,000 high-value threshold
 * and therefore requires an additional explicit server-verified confirmation step.
 */
export function requiresHighValueConfirmation(totalPaise: number): boolean {
  return totalPaise > COMMERCE_DEFAULTS.HIGH_VALUE_ORDER_THRESHOLD_PAISE;
}

export const previewOrderRequestSchema = z
  .object({
    addressId: z.string().min(1),
    deliveryInstructions: z.string().trim().max(300).optional(),
  })
  .strict();
export type PreviewOrderRequest = z.infer<typeof previewOrderRequestSchema>;

export const confirmHighValueSchema = z
  .object({
    confirmationId: z.string().trim().min(16).max(128),
    highValueChallengeCode: z.string().trim().min(8).max(128),
  })
  .strict();
export type ConfirmHighValueInput = z.infer<typeof confirmHighValueSchema>;

/**
 * Server-generated order confirmation record returned by `preview_order` and
 * enforced by `place_order` (expiry, single-use, user ownership, cart version
 * binding, profile version binding, price binding, invalidation after cart or
 * profile changes, and additional server-verified confirmation above ₹2,000).
 */
export const orderConfirmationSchema = z.object({
  confirmationId: z.string().min(16).max(128),
  userId: z.string().min(1),
  cartId: z.string().min(1),
  cartVersion: z.number().int().min(1),
  profileVersion: z.number().int().min(1).default(1),
  restaurantId: z.string().min(1),
  addressId: z.string().min(1),
  quote: orderQuoteSchema,
  quotedTotalPaise: pricePaiseSchema,
  requiresHighValueConfirmation: z.boolean(),
  highValueConfirmed: z.boolean().default(false),
  status: confirmationStatusSchema,
  invalidatedReason: confirmationInvalidationReasonSchema.nullable().default(null),
  expiresAt: z.string().datetime(),
  consumedAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
});
export type OrderConfirmation = z.infer<typeof orderConfirmationSchema>;

export interface ConfirmationValidationResult {
  valid: boolean;
  code?:
    | 'FORBIDDEN'
    | 'CONFIRMATION_ALREADY_USED'
    | 'CONFIRMATION_INVALID'
    | 'CONFIRMATION_EXPIRED'
    | 'CART_VERSION_MISMATCH'
    | 'PROFILE_VERSION_MISMATCH'
    | 'PRICE_DRIFT_DETECTED'
    | 'HIGH_VALUE_CONFIRMATION_REQUIRED';
  message?: string;
}

/**
 * Deterministic backend rule validator for `preview_order` -> `place_order`.
 * Never trusts caller-supplied Booleans for confirmation or high-value checks.
 */
export function evaluateConfirmationValidity(
  confirmation: OrderConfirmation,
  context: {
    authenticatedUserId: string;
    currentCartId: string;
    currentCartVersion: number;
    currentProfileVersion?: number;
    liveTotalPaise: number;
    now?: Date;
  },
): ConfirmationValidationResult {
  const now = context.now ?? new Date();

  if (confirmation.userId !== context.authenticatedUserId) {
    return {
      valid: false,
      code: 'FORBIDDEN',
      message: 'Order confirmation does not belong to the authenticated user.',
    };
  }
  if (confirmation.status === 'CONSUMED' || confirmation.consumedAt !== null) {
    return {
      valid: false,
      code: 'CONFIRMATION_ALREADY_USED',
      message: 'Order confirmation ID has already been consumed (single-use).',
    };
  }
  if (confirmation.status === 'INVALIDATED') {
    return {
      valid: false,
      code: 'CONFIRMATION_INVALID',
      message: `Order confirmation was invalidated (${confirmation.invalidatedReason ?? 'CART_MODIFIED'}). Please call preview_order again.`,
    };
  }
  if (
    confirmation.status === 'EXPIRED' ||
    new Date(confirmation.expiresAt).getTime() <= now.getTime()
  ) {
    return {
      valid: false,
      code: 'CONFIRMATION_EXPIRED',
      message: 'Order confirmation has expired. Please call preview_order again.',
    };
  }
  if (
    confirmation.cartId !== context.currentCartId ||
    confirmation.cartVersion !== context.currentCartVersion
  ) {
    return {
      valid: false,
      code: 'CART_VERSION_MISMATCH',
      message: 'Cart changed after preview_order. Confirmation is invalid; please preview again.',
    };
  }
  if (
    context.currentProfileVersion !== undefined &&
    confirmation.profileVersion !== context.currentProfileVersion
  ) {
    return {
      valid: false,
      code: 'PROFILE_VERSION_MISMATCH',
      message: 'User profile changed after preview_order. Confirmation is invalid; please preview again.',
    };
  }
  if (confirmation.quotedTotalPaise !== context.liveTotalPaise) {
    return {
      valid: false,
      code: 'PRICE_DRIFT_DETECTED',
      message: 'Live order total differs from the confirmed quote. Please preview again.',
    };
  }
  const needsHighValue =
    confirmation.requiresHighValueConfirmation ||
    requiresHighValueConfirmation(context.liveTotalPaise);
  if (needsHighValue && !confirmation.highValueConfirmed) {
    return {
      valid: false,
      code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
      message:
        'Orders above ₹2,000 require completing the server-verified high-value confirmation step before place_order.',
    };
  }

  return { valid: true };
}

export const orderStatusSchema = z.enum([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export const paymentMethodSchema = z.enum(['MOCK_CARD', 'MOCK_UPI', 'COD']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const auditSourceSchema = z.enum(['web', 'genie', 'mcp']);
export type AuditSource = z.infer<typeof auditSourceSchema>;

/**
 * `place_order` request contract (STRICT).
 * CRITICAL: Requires a server-generated `confirmationId` returned by `preview_order`.
 * Rejects any caller-supplied confirmation booleans (`confirmedByUser`, etc.),
 * prices, or arbitrary user IDs.
 */
export const placeOrderSchema = z
  .object({
    confirmationId: z.string().trim().min(16).max(128),
    idempotencyKey: z.string().trim().min(8).max(128),
    highValueChallengeCode: confirmHighValueSchema.shape.highValueChallengeCode.optional(),
    paymentMethod: paymentMethodSchema.default('MOCK_UPI'),
    deliveryInstructions: z.string().trim().max(300).optional(),
    source: auditSourceSchema.default('web'),
  })
  .strict();
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const cartLineSchema = z.strictObject({
  id: z.uuid(),
  menuItemId: z.string().min(1),
  name: z.string().min(1),
  quantity: addCartItemSchema.shape.quantity,
  selectedCustomizations: z.array(selectedCustomizationSchema.strict()),
  notes: z.string().max(300).nullable(),
  unitPricePaise: pricePaiseSchema,
  customizationDeltaPaise: pricePaiseSchema,
  lineTotalPaise: pricePaiseSchema,
  dietType: dietTypeSchema,
  isJainCompatible: z.boolean(),
  allergenStatus: allergenStatusSchema,
  allergens: z.array(allergenSchema).nullable(),
});
export type CartLine = z.infer<typeof cartLineSchema>;

export const cartResponseSchema = z.strictObject({
  id: z.uuid(),
  restaurantId: z.string().nullable(),
  cartVersion: z.number().int().positive(),
  items: z.array(cartLineSchema).max(COMMERCE_DEFAULTS.MAX_CART_ITEMS),
  quote: orderQuoteSchema.strict(),
});
export type CartResponse = z.infer<typeof cartResponseSchema>;

export const orderResponseSchema = z.strictObject({
  id: z.uuid(),
  restaurantId: z.string(),
  status: orderStatusSchema,
  paymentMethod: paymentMethodSchema,
  paymentStatus: z.enum(['PENDING', 'SIMULATED_PAID', 'COD_DUE', 'REFUNDED']),
  createdAt: z.iso.datetime(),
  address: createAddressSchema.strict(),
  deliveryInstructions: z.string().nullable(),
  quote: orderQuoteSchema.strict(),
  items: z.array(cartLineSchema.extend({ menuItemId: z.string().nullable() })).min(1),
  timeline: z.array(z.strictObject({ status: orderStatusSchema, at: z.iso.datetime() })),
});
export type OrderResponse = z.infer<typeof orderResponseSchema>;
