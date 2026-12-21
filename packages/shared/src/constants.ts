/**
 * Core application constants, required competition contract names, and default
 * policy limits for Twiggy Genie. All commerce limits here are authoritative
 * defaults enforced by the backend API.
 */
export const APP_NAME = 'Twiggy Genie';

export const DEFAULT_PORTS = {
  WEB: 3000,
  API: 4000,
  MCP: 4001,
} as const;

export const CURRENCY_CODE = 'INR';

/**
 * Required public contract endpoints & MCP tool names.
 * Do not rename or remove these identifiers.
 */
export const REQUIRED_API_ENDPOINTS = {
  EVAL_TOKEN: '/api/eval/token',
} as const;

export const REQUIRED_MCP_ENDPOINT = '/mcp';

export const REQUIRED_MCP_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const;

export type RequiredMcpToolName = (typeof REQUIRED_MCP_TOOLS)[number];

export const COMMERCE_DEFAULTS = {
  MAX_CART_ITEMS: 50,
  MAX_ITEM_QUANTITY: 20,
  DEFAULT_DELIVERY_FEE_PAISE: 3000, // ₹30.00
  FREE_DELIVERY_THRESHOLD_PAISE: 49900, // ₹499.00
  TAX_RATE_BPS: 500, // 5.00% GST
  HIGH_VALUE_ORDER_THRESHOLD_PAISE: 200_000, // ₹2,000.00 — requires extra confirmation
  CONFIRMATION_TTL_SECONDS: 300, // 5 minutes
} as const;

/**
 * Public evaluation API diet values (user dietary profile / public filter).
 * Must match the exact competition contract values: veg, jain, eggetarian, nonveg.
 */
export const PUBLIC_DIET_TYPES = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;

/**
 * Internal catalogue dish classifications. Kept distinct from user dietary
 * profiles (PUBLIC_DIET_TYPES); use dietary compatibility helpers to map safely.
 */
export const DIET_TYPES = ['veg', 'vegan', 'egg', 'non_veg'] as const;

export const SPICE_LEVELS = ['none', 'mild', 'medium', 'hot', 'extra_hot'] as const;

export const COMMON_ALLERGENS = [
  'dairy',
  'nuts',
  'peanuts',
  'tree_nuts',
  'gluten',
  'soy',
  'shellfish',
  'fish',
  'eggs',
  'sesame',
  'mustard',
  'sulfites',
] as const;

export const ALLERGEN_STATUSES = ['verified', 'unknown'] as const;

export const DATASET_SOURCES = ['synthetic_dev', 'official'] as const;

export const CONFIRMATION_STATUSES = ['PENDING', 'CONSUMED', 'EXPIRED', 'INVALIDATED'] as const;

export const CONFIRMATION_INVALIDATION_REASONS = [
  'CART_MODIFIED',
  'PROFILE_CHANGED',
  'PRICE_CHANGED',
  'ITEM_UNAVAILABLE',
  'COUPON_CHANGED',
  'ADDRESS_CHANGED',
  'USER_CANCELLED',
  'EXPIRED',
] as const;

export const ORDER_STATUS_SEQUENCE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  CART_RESTAURANT_CONFLICT: 'CART_RESTAURANT_CONFLICT',
  CART_VERSION_MISMATCH: 'CART_VERSION_MISMATCH',
  PROFILE_VERSION_MISMATCH: 'PROFILE_VERSION_MISMATCH',
  BUDGET_EXCEEDED: 'BUDGET_EXCEEDED',
  RESTAURANT_CLOSED: 'RESTAURANT_CLOSED',
  PRICE_DRIFT_DETECTED: 'PRICE_DRIFT_DETECTED',
  ITEM_UNAVAILABLE: 'ITEM_UNAVAILABLE',
  MIN_ORDER_NOT_MET: 'MIN_ORDER_NOT_MET',
  ALLERGEN_CONFLICT: 'ALLERGEN_CONFLICT',
  ALLERGEN_DATA_UNVERIFIED: 'ALLERGEN_DATA_UNVERIFIED',
  DIETARY_CONFLICT: 'DIETARY_CONFLICT',
  COUPON_INVALID: 'COUPON_INVALID',
  INVALID_ORDER_TRANSITION: 'INVALID_ORDER_TRANSITION',
  CONFIRMATION_REQUIRED: 'CONFIRMATION_REQUIRED',
  CONFIRMATION_INVALID: 'CONFIRMATION_INVALID',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  CONFIRMATION_ALREADY_USED: 'CONFIRMATION_ALREADY_USED',
  HIGH_VALUE_CONFIRMATION_REQUIRED: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
  INVALID_HIGH_VALUE_CHALLENGE: 'INVALID_HIGH_VALUE_CHALLENGE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
