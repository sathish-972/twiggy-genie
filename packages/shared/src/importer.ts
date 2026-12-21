import {
  couponSchema,
  isKnownAllergen,
  menuItemSchema,
  restaurantSchema,
  type AllergenStatus,
  type CatalogBundle,
  type Coupon,
  type DatasetSource,
  type DietType,
  type MenuItem,
  type PublicDietType,
  type Restaurant,
  type SpiceLevel,
} from './domain.js';
import { COMMERCE_DEFAULTS, DIET_TYPES } from './constants.js';
import { rupeesToPaise } from './money.js';
import { officialDishSchema, officialRestaurantSchema } from './official.js';
import {
  detectSuspiciousPromptPatterns,
  sanitizePlainText,
  type PromptInjectionFinding,
} from './security.js';

export type RawRecord = Record<string, unknown>;

export interface ImportIssue {
  entity: 'restaurant' | 'menu_item' | 'coupon';
  row: number;
  field?: string;
  message: string;
}

export interface ImportSecurityWarning {
  entity: 'restaurant' | 'menu_item';
  id: string;
  field: string;
  findings: PromptInjectionFinding[];
}

export interface ImportStats {
  restaurantsImported: number;
  menuItemsImported: number;
  couponsImported: number;
  rowsRejected: number;
  dietCounts: Record<DietType, number>;
  jainCompatibleCount: number;
  verifiedAllergenFreeCount: number;
  unknownAllergenCount: number;
  unrecognizedAllergenItemCount: number;
  securityFlaggedCount: number;
}

export interface ImportResult {
  bundle: CatalogBundle;
  stats: ImportStats;
  errors: ImportIssue[];
  securityWarnings: ImportSecurityWarning[];
}

export interface ImportOptions {
  dataSource: DatasetSource;
  datasetVersion?: string;
  notes?: string;
  priceUnit?: 'auto' | 'paise' | 'rupees';
  strict?: boolean;
  defaultCity?: string;
  now?: Date;
}

// ---------------------------------------------------------------------------
// RFC-4180 CSV Parser (zero external dependencies)
// ---------------------------------------------------------------------------

export function parseCsvRecords(csvText: string): RawRecord[] {
  const input = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  const headerRow = nonEmptyRows[0];
  if (!headerRow) return [];

  const headers = headerRow.map((h) => h.trim());
  if (new Set(headers).size !== headers.length || headers.includes('')) {
    throw new Error('Malformed CSV: duplicate or empty column name');
  }
  const records: RawRecord[] = [];

  for (let r = 1; r < nonEmptyRows.length; r += 1) {
    const row = nonEmptyRows[r];
    if (!row) continue;
    if (row.length !== headers.length) {
      throw new Error(`Malformed CSV: unexpected number of columns in row ${r + 1}`);
    }
    const obj: RawRecord = Object.create(null);
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (row[c] ?? '').trim();
    }
    records.push(obj);
  }

  return records;
}

// ---------------------------------------------------------------------------
// Flexible Alias Normalization Helpers
// ---------------------------------------------------------------------------

function normalizeKey(key: string): string {
  return key
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function toNormalizedLookup(raw: RawRecord): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const [key, value] of Object.entries(raw)) {
    map.set(normalizeKey(key), value);
  }
  return map;
}

function pickField(
  lookup: Map<string, unknown>,
  consumed: Set<string>,
  aliases: readonly string[],
): unknown {
  for (const alias of aliases) {
    const key = normalizeKey(alias);
    if (lookup.has(key)) {
      consumed.add(key);
      const val = lookup.get(key);
      if (val !== undefined && val !== null && val !== '') {
        return val;
      }
    }
  }
  return undefined;
}

function pickFieldRaw(
  lookup: Map<string, unknown>,
  consumed: Set<string>,
  aliases: readonly string[],
): { present: boolean; value: unknown } {
  for (const alias of aliases) {
    const key = normalizeKey(alias);
    if (lookup.has(key)) {
      consumed.add(key);
      return { present: true, value: lookup.get(key) };
    }
  }
  return { present: false, value: undefined };
}

function extractExtraMetadata(
  raw: RawRecord,
  consumed: Set<string>,
): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!consumed.has(normalizeKey(key)) && value !== '' && value !== undefined) {
      extra[key] = value;
    }
  }
  return extra;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

/**
 * Normalizes public evaluation API diet strings to the exact contract values:
 * veg, jain, eggetarian, nonveg.
 */
export function normalizePublicDietType(raw: unknown): PublicDietType | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  switch (cleaned) {
    case 'veg':
    case 'vegetarian':
    case 'pureveg':
      return 'veg';
    case 'jain':
    case 'purejain':
      return 'jain';
    case 'eggetarian':
    case 'egg':
    case 'ovovegetarian':
      return 'eggetarian';
    case 'nonveg':
    case 'nonvegetarian':
      return 'nonveg';
    default:
      return undefined;
  }
}

/**
 * Normalizes internal catalogue dish diet classifications:
 * veg, vegan, egg, non_veg.
 */
export function normalizeDietType(raw: unknown): DietType | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  switch (cleaned) {
    case 'veg':
    case 'vegetarian':
    case 'pureveg':
    case 'lactovegetarian':
      return 'veg';
    case 'vegan':
    case 'plantbased':
    case 'dairyfreeveg':
      return 'vegan';
    case 'egg':
    case 'eggetarian':
    case 'eggs':
    case 'ovovegetarian':
      return 'egg';
    case 'nonveg':
    case 'nonvegetarian':
    case 'meat':
    case 'chicken':
    case 'seafood':
      return 'non_veg';
    default:
      return undefined;
  }
}

export function normalizeSpiceLevel(raw: unknown): SpiceLevel | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 0) return 'none';
    if (raw === 1) return 'mild';
    if (raw === 2) return 'medium';
    if (raw === 3) return 'hot';
    return 'extra_hot';
  }
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  switch (cleaned) {
    case '0':
    case 'none':
    case 'no_spice':
    case 'not_spicy':
    case 'sweet':
    case 'bland':
      return 'none';
    case '1':
    case 'mild':
    case 'low':
    case 'light':
      return 'mild';
    case '2':
    case 'medium':
    case 'moderate':
    case 'regular':
      return 'medium';
    case '3':
    case 'hot':
    case 'spicy':
    case 'high':
      return 'hot';
    case '4':
    case '5':
    case 'extra_hot':
    case 'very_hot':
    case 'very_spicy':
    case 'fiery':
      return 'extra_hot';
    default:
      return undefined;
  }
}

function parseBoolean(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw === 'string') {
    const val = raw.trim().toLowerCase();
    if (['true', 'yes', 'y', '1', 'jain', 'open', 'available'].includes(val)) return true;
    if (['false', 'no', 'n', '0', 'closed', 'unavailable'].includes(val)) return false;
  }
  return fallback;
}

function parseNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[₹$,\s]/g, '').trim();
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function parseStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((entry) => (typeof entry === 'string' ? entry.trim() : String(entry).trim()))
      .filter((entry) => entry.length > 0);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parseStringList(parsed);
      } catch {
        // Fallback to delimiter splitting below
      }
    }
    return trimmed
      .split(/[|;,]/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  return [];
}

/**
 * Parses allergen metadata WITHOUT conflating missing/unverified data with a
 * verified empty list, and WITHOUT silently normalizing unknown tokens into
 * safe values.
 */
function parseAllergenMetadata(
  lookup: Map<string, unknown>,
  consumed: Set<string>,
): {
  allergenStatus: AllergenStatus;
  allergens: string[] | null;
  unrecognizedAllergens: string[];
} {
  const statusRaw = pickField(lookup, consumed, ['allergen_status', 'allergens_verified']);
  const explicitStatus: AllergenStatus | undefined =
    statusRaw === 'verified' || statusRaw === true
      ? 'verified'
      : statusRaw === 'unknown' || statusRaw === false
        ? 'unknown'
        : undefined;

  const allergenField = pickFieldRaw(lookup, consumed, [
    'allergens',
    'allergen',
    'contains_allergens',
  ]);
  const rawVal = allergenField.value;

  // Explicitly missing or marked unknown
  if (
    explicitStatus === 'unknown' ||
    !allergenField.present ||
    rawVal === null ||
    rawVal === undefined ||
    (typeof rawVal === 'string' &&
      ['', 'unknown', 'unverified', 'n/a', 'na', 'tbd', '?'].includes(
        rawVal.trim().toLowerCase(),
      ))
  ) {
    return {
      allergenStatus: 'unknown',
      allergens: null,
      unrecognizedAllergens: [],
    };
  }

  // Explicitly verified empty list (e.g. JSON [] or CSV "none" / "allergen_free")
  if (
    (Array.isArray(rawVal) && rawVal.length === 0) ||
    (typeof rawVal === 'string' &&
      ['none', 'allergen_free', 'allergen-free', 'no_allergens', 'free'].includes(
        rawVal.trim().toLowerCase(),
      ))
  ) {
    return {
      allergenStatus: 'verified',
      allergens: [],
      unrecognizedAllergens: [],
    };
  }

  const tokens = parseStringList(rawVal);
  if (tokens.length === 0) {
    return {
      allergenStatus: 'unknown',
      allergens: null,
      unrecognizedAllergens: [],
    };
  }

  const known: string[] = [];
  const unrecognized: string[] = [];

  for (const token of tokens) {
    const normalized = token.trim().toLowerCase().replace(/\s+/g, '_');
    if (['none', 'allergen_free', 'allergen-free'].includes(normalized)) {
      continue;
    }
    if (['unknown', 'unverified', 'tbd', 'na', 'n/a'].includes(normalized)) {
      return {
        allergenStatus: 'unknown',
        allergens: null,
        unrecognizedAllergens: unrecognized,
      };
    }
    if (isKnownAllergen(normalized)) {
      known.push(normalized);
    } else {
      // Preserve unknown allergen label instead of silently treating it as safe!
      unrecognized.push(token.trim());
    }
  }

  return {
    allergenStatus: explicitStatus ?? 'verified',
    allergens: known,
    unrecognizedAllergens: unrecognized,
  };
}

function parseMoneyToPaise(
  lookup: Map<string, unknown>,
  consumed: Set<string>,
  paiseAliases: readonly string[],
  rupeeAliases: readonly string[],
  priceUnit: 'auto' | 'paise' | 'rupees',
): number | undefined {
  const paiseRaw = pickField(lookup, consumed, paiseAliases);
  if (paiseRaw !== undefined) {
    const n = parseNumber(paiseRaw);
    if (n !== undefined && n >= 0) {
      return priceUnit === 'rupees' ? rupeesToPaise(n) : Math.round(n);
    }
  }

  const rupeeRaw = pickField(lookup, consumed, rupeeAliases);
  if (rupeeRaw !== undefined) {
    const n = parseNumber(rupeeRaw);
    if (n !== undefined && n >= 0) {
      if (priceUnit === 'paise') return Math.round(n);
      return rupeesToPaise(n);
    }
  }
  return undefined;
}

function scanAndRecord(
  securityWarnings: ImportSecurityWarning[],
  entity: 'restaurant' | 'menu_item',
  id: string,
  field: string,
  text: string,
): void {
  if (!text) return;
  const findings = detectSuspiciousPromptPatterns(text);
  if (findings.length > 0) {
    securityWarnings.push({ entity, id, field, findings });
  }
}

export function normalizeRestaurantRecords(
  records: RawRecord[],
  options: ImportOptions,
  errors: ImportIssue[],
  securityWarnings: ImportSecurityWarning[],
): Restaurant[] {
  const priceUnit = options.priceUnit ?? 'auto';
  const results: Restaurant[] = [];

  records.forEach((raw, idx) => {
    const row = idx + 1;
    const official = options.dataSource === 'official' ? officialRestaurantSchema.safeParse(raw) : null;
    if (official && !official.success) {
      errors.push({ entity: 'restaurant', row, message: official.error.message });
      return;
    }
    const lookup = toNormalizedLookup(official?.data ?? raw);
    const consumed = new Set<string>();

    const nameRaw = pickField(lookup, consumed, ['name', 'restaurant_name', 'title']);
    const name = typeof nameRaw === 'string' ? sanitizePlainText(nameRaw) : '';
    const idRaw = pickField(lookup, consumed, ['id', 'restaurant_id', 'slug', 'code']);
    const id =
      typeof idRaw === 'string' && idRaw.trim()
        ? idRaw.trim()
        : `rest-${slugify(name || String(row))}`;
    const slugRaw = pickField(lookup, consumed, ['slug']);
    const slug =
      typeof slugRaw === 'string' && slugRaw.trim()
        ? slugify(slugRaw)
        : slugify(name || id);
    const descriptionRaw = pickField(lookup, consumed, ['description', 'bio', 'about', 'summary']);
    const description =
      typeof descriptionRaw === 'string' ? sanitizePlainText(descriptionRaw) : '';

    const cuisines = parseStringList(
      pickField(lookup, consumed, ['cuisines', 'cuisine', 'cuisine_tags', 'categories']),
    );

    const existingLoc = pickField(lookup, consumed, ['location']);
    const locObj =
      existingLoc && typeof existingLoc === 'object' && !Array.isArray(existingLoc)
        ? (existingLoc as RawRecord)
        : undefined;

    const city =
      (typeof locObj?.city === 'string' ? locObj.city : undefined) ??
      (pickField(lookup, consumed, ['city']) as string | undefined) ??
      options.defaultCity ??
      'Bengaluru';

    const neighborhood =
      (typeof locObj?.neighborhood === 'string' ? locObj.neighborhood : undefined) ??
      (pickField(lookup, consumed, ['neighborhood', 'area', 'locality']) as string | undefined);

    const addressLine =
      (typeof locObj?.addressLine === 'string' ? locObj.addressLine : undefined) ??
      (pickField(lookup, consumed, ['address', 'address_line', 'street']) as string | undefined);

    const state =
      (typeof locObj?.state === 'string' ? locObj.state : undefined) ??
      (pickField(lookup, consumed, ['state']) as string | undefined);

    const postalCode =
      (typeof locObj?.postalCode === 'string' ? locObj.postalCode : undefined) ??
      (pickField(lookup, consumed, ['postal_code', 'pincode', 'zip']) as string | undefined);

    const latitude =
      parseNumber(locObj?.latitude) ?? parseNumber(pickField(lookup, consumed, ['latitude', 'lat']));
    const longitude =
      parseNumber(locObj?.longitude) ??
      parseNumber(pickField(lookup, consumed, ['longitude', 'lng', 'lon']));

    const rating = parseNumber(pickField(lookup, consumed, ['rating', 'avg_rating', 'stars'])) ?? 0;
    const ratingCount =
      parseNumber(pickField(lookup, consumed, ['rating_count', 'review_count', 'reviews'])) ?? 0;
    const avgPrepTimeMin =
      parseNumber(
        pickField(lookup, consumed, [
          'avg_prep_time_min',
          'prep_time_min',
          'prep_time',
          'preparation_time',
          'eta_min',
        ]),
      ) ?? 25;

    const deliveryFeePaise =
      parseMoneyToPaise(
        lookup,
        consumed,
        ['delivery_fee_paise'],
        ['delivery_fee', 'delivery_fee_inr'],
        priceUnit,
      ) ?? COMMERCE_DEFAULTS.DEFAULT_DELIVERY_FEE_PAISE;

    const minOrderPaise =
      parseMoneyToPaise(
        lookup,
        consumed,
        ['min_order_paise'],
        ['min_order', 'min_order_inr'],
        priceUnit,
      ) ?? 0;

    const priceTier = parseNumber(pickField(lookup, consumed, ['price_tier', 'price_level', 'price_band']));
    const isOpen = parseBoolean(pickField(lookup, consumed, ['is_open', 'open', 'status']), true);
    const acceptsJain = parseBoolean(
      pickField(lookup, consumed, ['accepts_jain', 'jain_friendly', 'jain', 'is_jain']),
      false,
    );
    const isSecurityTestFixture = parseBoolean(
      pickField(lookup, consumed, ['is_security_test_fixture', 'security_fixture']),
      false,
    );

    const rawDietList = parseStringList(
      pickField(lookup, consumed, ['supported_diet_types', 'diet_types', 'diets']),
    );
    const supportedDietTypes = rawDietList
      .map((d) => normalizeDietType(d))
      .filter((d): d is DietType => d !== undefined);

    const tags = parseStringList(pickField(lookup, consumed, ['tags']));
    const rawMetadata = pickField(lookup, consumed, ['metadata']);
    const existingMeta =
      rawMetadata && typeof rawMetadata === 'object' && !Array.isArray(rawMetadata)
        ? (rawMetadata as Record<string, unknown>)
        : {};
    const metadata = { ...existingMeta, ...extractExtraMetadata(raw, consumed) };

    const candidate = {
      id,
      slug,
      name,
      description,
      cuisines: cuisines.length > 0 ? cuisines : ['General'],
      location: {
        city: sanitizePlainText(String(city)),
        ...(neighborhood ? { neighborhood: sanitizePlainText(String(neighborhood)) } : {}),
        ...(addressLine ? { addressLine: sanitizePlainText(String(addressLine)) } : {}),
        ...(state ? { state: sanitizePlainText(String(state)) } : {}),
        ...(postalCode ? { postalCode: sanitizePlainText(String(postalCode)) } : {}),
        ...(latitude !== undefined ? { latitude } : {}),
        ...(longitude !== undefined ? { longitude } : {}),
      },
      rating,
      ratingCount: Math.round(ratingCount),
      avgPrepTimeMin: Math.max(1, Math.round(avgPrepTimeMin)),
      deliveryFeePaise,
      minOrderPaise,
      ...(priceTier !== undefined ? { priceTier: Math.round(priceTier) } : {}),
      isOpen,
      acceptsJain,
      supportedDietTypes: supportedDietTypes.length > 0 ? supportedDietTypes : ['veg'],
      tags,
      isSecurityTestFixture,
      dataSource: options.dataSource,
      metadata,
    };

    const parsed = restaurantSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          entity: 'restaurant',
          row,
          field: issue.path.join('.'),
          message: issue.message,
        });
      }
      return;
    }

    scanAndRecord(securityWarnings, 'restaurant', parsed.data.id, 'name', parsed.data.name);
    scanAndRecord(
      securityWarnings,
      'restaurant',
      parsed.data.id,
      'description',
      parsed.data.description,
    );
    results.push(parsed.data);
  });

  return results;
}

export function normalizeMenuItemRecords(
  records: RawRecord[],
  options: ImportOptions,
  errors: ImportIssue[],
  securityWarnings: ImportSecurityWarning[],
): MenuItem[] {
  const priceUnit = options.priceUnit ?? 'auto';
  const results: MenuItem[] = [];

  records.forEach((raw, idx) => {
    const row = idx + 1;
    const official = options.dataSource === 'official' ? officialDishSchema.safeParse(raw) : null;
    if (official && !official.success) {
      errors.push({ entity: 'menu_item', row, message: official.error.message });
      return;
    }
    const lookup = toNormalizedLookup(official?.data ?? raw);
    const consumed = new Set<string>();

    const nameRaw = pickField(lookup, consumed, ['name', 'item_name', 'dish_name', 'title']);
    const name = typeof nameRaw === 'string' ? sanitizePlainText(nameRaw) : '';
    const restaurantIdRaw = pickField(lookup, consumed, [
      'restaurant_id',
      'restaurant',
      'restaurant_slug',
    ]);
    const restaurantId = typeof restaurantIdRaw === 'string' ? restaurantIdRaw.trim() : '';
    const idRaw = pickField(lookup, consumed, ['id', 'item_id', 'menu_item_id', 'sku']);
    const id =
      typeof idRaw === 'string' && idRaw.trim()
        ? idRaw.trim()
        : `${slugify(restaurantId || 'r')}-${slugify(name || String(row))}`;

    const descriptionRaw = pickField(lookup, consumed, ['description', 'desc', 'details']);
    const description =
      typeof descriptionRaw === 'string' ? sanitizePlainText(descriptionRaw) : '';
    const categoryRaw = pickField(lookup, consumed, ['category', 'section', 'course']);
    const category =
      typeof categoryRaw === 'string' && categoryRaw.trim()
        ? sanitizePlainText(categoryRaw)
        : 'Main Course';

    const pricePaise = parseMoneyToPaise(
      lookup,
      consumed,
      ['price_paise', 'unit_price_paise'],
      ['price_inr', 'price', 'cost', 'amount'],
      priceUnit,
    );

    const dietRaw = pickField(lookup, consumed, ['diet_type', 'veg_type', 'diet', 'food_type', 'dietary_type']);
    const dietType = normalizeDietType(dietRaw);
    if (!dietType) {
      errors.push({
        entity: 'menu_item',
        row,
        field: 'dietType',
        message: `Unrecognized or missing diet type: ${String(dietRaw ?? '')}`,
      });
      return;
    }

    if (pricePaise === undefined) {
      errors.push({
        entity: 'menu_item',
        row,
        field: 'pricePaise',
        message: 'Missing or invalid price field (expected price_paise, price_inr, or price)',
      });
      return;
    }

    const spiceRaw = pickField(lookup, consumed, ['spice_level', 'spice', 'heat_level', 'heat']);
    const spiceLevel = spiceRaw === undefined ? 'mild' : normalizeSpiceLevel(spiceRaw);
    if (!spiceLevel) {
      errors.push({
        entity: 'menu_item',
        row,
        field: 'spiceLevel',
        message: `Unrecognized spice level: ${String(spiceRaw)}`,
      });
      return;
    }

    const isJainCompatible = parseBoolean(
      pickField(lookup, consumed, ['is_jain_compatible', 'jain_friendly', 'is_jain', 'jain_compatible', 'jain']),
      false,
    );

    const allergenMeta = parseAllergenMetadata(lookup, consumed);
    const existingUnrecognized = parseStringList(
      pickField(lookup, consumed, ['unrecognized_allergens']),
    );
    const unrecognizedAllergens = Array.from(
      new Set([...allergenMeta.unrecognizedAllergens, ...existingUnrecognized]),
    );

    const calories = parseNumber(pickField(lookup, consumed, ['calories', 'kcal', 'energy_kcal']));
    const prepTimeMin = parseNumber(
      pickField(lookup, consumed, ['prep_time_min', 'prep_minutes', 'prep_time', 'preparation_time', 'cook_time_min']),
    );
    const rating = parseNumber(pickField(lookup, consumed, ['rating', 'avg_rating']));
    const isAvailable = parseBoolean(
      pickField(lookup, consumed, ['is_available', 'available', 'in_stock']),
      true,
    );
    const isSecurityTestFixture = parseBoolean(
      pickField(lookup, consumed, ['is_security_test_fixture', 'security_fixture']),
      false,
    );
    const customizationsRaw = pickField(lookup, consumed, [
      'customizations',
      'customization_groups',
      'options',
    ]);
    const tags = parseStringList(pickField(lookup, consumed, ['tags']));

    const rawMetadata = pickField(lookup, consumed, ['metadata']);
    const existingMeta =
      rawMetadata && typeof rawMetadata === 'object' && !Array.isArray(rawMetadata)
        ? (rawMetadata as Record<string, unknown>)
        : {};
    const metadata = { ...existingMeta, ...extractExtraMetadata(raw, consumed) };
    // Five display labels cannot distinguish 4 from 5. Keep the exact value
    // for numeric filters, recommendations and round-tripping through JSONB.
    if (official) metadata.spice_level = official.data.spice_level;

    const candidate = {
      id,
      restaurantId,
      name,
      description,
      category,
      pricePaise,
      dietType,
      isJainCompatible,
      spiceLevel,
      allergenStatus: allergenMeta.allergenStatus,
      allergens: allergenMeta.allergens,
      unrecognizedAllergens,
      ...(calories !== undefined ? { calories: Math.round(calories) } : {}),
      ...(prepTimeMin !== undefined ? { prepTimeMin: Math.max(1, Math.round(prepTimeMin)) } : {}),
      ...(rating !== undefined ? { rating } : {}),
      isAvailable,
      customizations: Array.isArray(customizationsRaw) ? customizationsRaw : [],
      tags,
      isSecurityTestFixture,
      dataSource: options.dataSource,
      metadata,
    };

    const parsed = menuItemSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          entity: 'menu_item',
          row,
          field: issue.path.join('.'),
          message: issue.message,
        });
      }
      return;
    }

    scanAndRecord(securityWarnings, 'menu_item', parsed.data.id, 'name', parsed.data.name);
    scanAndRecord(
      securityWarnings,
      'menu_item',
      parsed.data.id,
      'description',
      parsed.data.description,
    );
    results.push(parsed.data);
  });

  return results;
}

export function normalizeCouponRecords(
  records: RawRecord[],
  options: ImportOptions,
  errors: ImportIssue[],
): Coupon[] {
  const results: Coupon[] = [];
  records.forEach((raw, idx) => {
    const row = idx + 1;
    const candidate = {
      ...raw,
      dataSource: raw.dataSource ?? options.dataSource,
    };
    const parsed = couponSchema.safeParse(candidate);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({
          entity: 'coupon',
          row,
          field: issue.path.join('.'),
          message: issue.message,
        });
      }
      return;
    }
    results.push(parsed.data);
  });
  return results;
}

export function importCatalogRecords(
  input: {
    restaurants: RawRecord[];
    menuItems: RawRecord[];
    coupons?: RawRecord[];
  },
  options: ImportOptions,
): ImportResult {
  const errors: ImportIssue[] = [];
  const securityWarnings: ImportSecurityWarning[] = [];

  if (options.dataSource === 'official' && options.priceUnit === 'paise') {
    throw new Error('Official v1 prices are in rupees.');
  }
  for (const rows of [input.restaurants, input.menuItems, input.coupons ?? []]) {
    for (const record of rows) {
      for (const source of [record.dataSource, record.data_source]) {
        if (source !== undefined && source !== options.dataSource) {
          throw new Error('Refusing to mix dataset sources.');
        }
      }
    }
  }

  const restaurants = normalizeRestaurantRecords(
    input.restaurants,
    options,
    errors,
    securityWarnings,
  );
  const menuItems = normalizeMenuItemRecords(
    input.menuItems,
    options,
    errors,
    securityWarnings,
  );
  const coupons = normalizeCouponRecords(input.coupons ?? [], options, errors);

  const restaurantIds = new Set(restaurants.map((r) => r.id));
  if (restaurantIds.size !== restaurants.length ||
      new Set(menuItems.map((item) => item.id)).size !== menuItems.length) {
    throw new Error('Duplicate restaurant or dish ID would overwrite a catalog row.');
  }
  const linkedMenuItems: MenuItem[] = [];
  for (let i = 0; i < menuItems.length; i += 1) {
    const item = menuItems[i];
    if (!item) continue;
    if (!restaurantIds.has(item.restaurantId)) {
      errors.push({
        entity: 'menu_item',
        row: i + 1,
        field: 'restaurantId',
        message: `Menu item "${item.id}" references unknown restaurantId "${item.restaurantId}"`,
      });
      continue;
    }
    linkedMenuItems.push(item);
  }

  if (options.strict && errors.length > 0) {
    const summary = errors.slice(0, 5)
      .map((e) => `${e.entity}[${e.row}]${e.field ? `.${e.field}` : ''}: ${e.message}`)
      .join('; ');
    throw new Error(`Strict catalog import failed with ${errors.length} error(s): ${summary}`);
  }

  if (options.dataSource === 'official') {
    // The source supplies these facts only at dish level.
    const menus = new Map<string, MenuItem[]>();
    for (const item of linkedMenuItems) {
      const menu = menus.get(item.restaurantId) ?? [];
      menu.push(item);
      menus.set(item.restaurantId, menu);
    }
    for (const restaurant of restaurants) {
      const menu = menus.get(restaurant.id);
      if (!menu) throw new Error(`Official restaurant ${restaurant.id} has no valid dishes`);
      restaurant.supportedDietTypes = DIET_TYPES.filter((diet) => menu.some((m) => m.dietType === diet));
      restaurant.acceptsJain = menu.some((m) => m.isJainCompatible);
      restaurant.avgPrepTimeMin = Math.round(
        menu.reduce((sum, item) => sum + item.prepTimeMin!, 0) / menu.length,
      );
    }
  }

  const dietCounts: Record<DietType, number> = {
    veg: 0,
    vegan: 0,
    egg: 0,
    non_veg: 0,
  };
  let jainCompatibleCount = 0;
  let verifiedAllergenFreeCount = 0;
  let unknownAllergenCount = 0;
  let unrecognizedAllergenItemCount = 0;

  for (const item of linkedMenuItems) {
    dietCounts[item.dietType] += 1;
    if (item.isJainCompatible) jainCompatibleCount += 1;
    if (item.allergenStatus === 'unknown' || item.allergens === null) {
      unknownAllergenCount += 1;
    } else if (item.allergens.length === 0 && item.unrecognizedAllergens.length === 0) {
      verifiedAllergenFreeCount += 1;
    }
    if (item.unrecognizedAllergens.length > 0) {
      unrecognizedAllergenItemCount += 1;
    }
  }

  const bundle: CatalogBundle = {
    schemaVersion: '1.1',
    dataSource: options.dataSource,
    isSynthetic: options.dataSource === 'synthetic_dev',
    datasetVersion: options.datasetVersion ?? '0.2.0',
    ...(options.notes ? { notes: options.notes } : {}),
    importedAt: (options.now ?? new Date()).toISOString(),
    restaurants,
    menuItems: linkedMenuItems,
    coupons,
  };

  return {
    bundle,
    stats: {
      restaurantsImported: restaurants.length,
      menuItemsImported: linkedMenuItems.length,
      couponsImported: coupons.length,
      rowsRejected: errors.length,
      dietCounts,
      jainCompatibleCount,
      verifiedAllergenFreeCount,
      unknownAllergenCount,
      unrecognizedAllergenItemCount,
      securityFlaggedCount: securityWarnings.length,
    },
    errors,
    securityWarnings,
  };
}
