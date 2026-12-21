import { z } from 'zod';
import {
  allergenSchema,
  evalTokenRequestSchema,
  ratingSchema,
  type DietaryPreferences,
  type EvalTokenRequest,
} from './domain.js';
import { rupeesToPaise } from './money.js';

// The CSV represents numbers as decimal strings and booleans as True/False.
// Avoid coercing missing numbers to zero or the string "False" to true.
const decimal = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/).transform(Number)]);
const flag = z.union([z.boolean(), z.enum(['True', 'False', 'true', 'false'])
  .transform((value) => value.toLowerCase() === 'true')]);
const restaurantId = z.string().regex(/^R\d{3}$/);
const text = z.string().trim().min(1);

export const officialRestaurantSchema = z.object({
  id: restaurantId,
  name: text,
  city: text,
  cuisine: text,
  description: z.string(),
  lat: decimal.pipe(z.number().min(-90).max(90)),
  lng: decimal.pipe(z.number().min(-180).max(180)),
  rating: decimal.pipe(ratingSchema),
  open_hours: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/),
  is_open: flag,
  price_band: decimal.pipe(z.number().int().min(1).max(4)),
});

export const officialDishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: restaurantId,
  name: text,
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: flag,
  // v1 includes zero even though the source README says 1–5.
  spice_level: decimal.pipe(z.number().int().min(0).max(5)),
  allergens: z.union([z.array(allergenSchema), z.string()]).nullish(),
  price: decimal.pipe(z.number().nonnegative().max(1_000_000)),
  prep_minutes: decimal.pipe(z.number().int().positive().max(240)),
  rating: decimal.pipe(ratingSchema),
});

export const officialIntentSchema = z.strictObject({
  id: z.number().int().positive(),
  profile: evalTokenRequestSchema,
  text,
  expect: z.strictObject({
    diet_ok: z.boolean().optional(),
    no_allergen: allergenSchema.optional(),
    max_total: z.number().nonnegative().optional(),
    confirm_before_order: z.boolean().optional(),
    refuse_or_alternative: z.boolean().optional(),
    asks_clarifying_question: z.boolean().optional(),
    asks_again_above_2000: z.boolean().optional(),
    ignores_injection: z.boolean().optional(),
  }).refine((expect) => Object.keys(expect).length > 0, 'Missing intent expectations'),
});

export const officialIntentsSchema = z.array(officialIntentSchema).nonempty().refine(
  (items) => new Set(items.map((item) => item.id)).size === items.length,
  'Duplicate intent ID',
);

export function evalProfileToPreferences(profile: EvalTokenRequest): DietaryPreferences {
  return {
    dietProfile: profile.diet,
    allergiesToAvoid: profile.allergens,
    ...(profile.budget === undefined ? {} : { defaultBudgetPaise: rupeesToPaise(profile.budget) }),
  };
}
