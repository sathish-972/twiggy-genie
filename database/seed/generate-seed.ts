import fs from 'node:fs';
import path from 'node:path';
import {
  importCatalogRecords,
  type CatalogBundle,
  type Coupon,
  type DatasetSource,
  type MenuItem,
  type RawRecord,
  type Restaurant,
} from '@twiggy-genie/shared';

function sqlText(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'NULL';
  return String(value);
}

function sqlBoolean(value: boolean): string {
  return value ? 'TRUE' : 'FALSE';
}

function sqlTextArray(values: readonly string[] | null | undefined): string {
  if (values === null || values === undefined) return 'NULL';
  if (values.length === 0) return 'ARRAY[]::TEXT[]';
  return `ARRAY[${values.map((v) => sqlText(v)).join(', ')}]::TEXT[]`;
}

function sqlJsonb(value: unknown): string {
  return `${sqlText(JSON.stringify(value))}::JSONB`;
}

function renderRestaurantInsert(r: Restaurant): string {
  return [
    'INSERT INTO restaurants (',
    '  id, slug, name, description, cuisines, address_line, neighborhood, city, state,',
    '  postal_code, latitude, longitude, rating, rating_count, avg_prep_time_min,',
    '  delivery_fee_paise, min_order_paise, price_tier, is_open, accepts_jain,',
    '  supported_diet_types, tags, is_security_test_fixture, data_source, metadata',
    ') VALUES (',
    `  ${sqlText(r.id)}, ${sqlText(r.slug)}, ${sqlText(r.name)}, ${sqlText(r.description)},`,
    `  ${sqlTextArray(r.cuisines)}, ${sqlText(r.location.addressLine)}, ${sqlText(r.location.neighborhood)},`,
    `  ${sqlText(r.location.city)}, ${sqlText(r.location.state)}, ${sqlText(r.location.postalCode)},`,
    `  ${sqlNumber(r.location.latitude)}, ${sqlNumber(r.location.longitude)},`,
    `  ${sqlNumber(r.rating)}, ${sqlNumber(r.ratingCount)}, ${sqlNumber(r.avgPrepTimeMin)},`,
    `  ${sqlNumber(r.deliveryFeePaise)}, ${sqlNumber(r.minOrderPaise)}, ${sqlNumber(r.priceTier)},`,
    `  ${sqlBoolean(r.isOpen)}, ${sqlBoolean(r.acceptsJain)}, ${sqlTextArray(r.supportedDietTypes)},`,
    `  ${sqlTextArray(r.tags)}, ${sqlBoolean(r.isSecurityTestFixture)}, ${sqlText(r.dataSource)},`,
    `  ${sqlJsonb(r.metadata)}`,
    ') ON CONFLICT (id) DO UPDATE SET',
    '  slug = EXCLUDED.slug,',
    '  name = EXCLUDED.name,',
    '  description = EXCLUDED.description,',
    '  cuisines = EXCLUDED.cuisines,',
    '  address_line = EXCLUDED.address_line,',
    '  neighborhood = EXCLUDED.neighborhood,',
    '  city = EXCLUDED.city,',
    '  state = EXCLUDED.state,',
    '  postal_code = EXCLUDED.postal_code,',
    '  latitude = EXCLUDED.latitude,',
    '  longitude = EXCLUDED.longitude,',
    '  rating = EXCLUDED.rating,',
    '  rating_count = EXCLUDED.rating_count,',
    '  avg_prep_time_min = EXCLUDED.avg_prep_time_min,',
    '  delivery_fee_paise = EXCLUDED.delivery_fee_paise,',
    '  min_order_paise = EXCLUDED.min_order_paise,',
    '  price_tier = EXCLUDED.price_tier,',
    '  is_open = EXCLUDED.is_open,',
    '  accepts_jain = EXCLUDED.accepts_jain,',
    '  supported_diet_types = EXCLUDED.supported_diet_types,',
    '  tags = EXCLUDED.tags,',
    '  is_security_test_fixture = EXCLUDED.is_security_test_fixture,',
    '  data_source = EXCLUDED.data_source,',
    '  metadata = EXCLUDED.metadata;',
  ].join('\n');
}

function renderMenuItemInsert(m: MenuItem): string {
  return [
    'INSERT INTO menu_items (',
    '  id, restaurant_id, name, description, category, price_paise, diet_type,',
    '  is_jain_compatible, spice_level, allergen_status, allergens, unrecognized_allergens,',
    '  calories, prep_time_min, rating, is_available, customizations, tags,',
    '  is_security_test_fixture, data_source, metadata',
    ') VALUES (',
    `  ${sqlText(m.id)}, ${sqlText(m.restaurantId)}, ${sqlText(m.name)}, ${sqlText(m.description)},`,
    `  ${sqlText(m.category)}, ${sqlNumber(m.pricePaise)}, ${sqlText(m.dietType)},`,
    `  ${sqlBoolean(m.isJainCompatible)}, ${sqlText(m.spiceLevel)}, ${sqlText(m.allergenStatus)},`,
    `  ${sqlTextArray(m.allergens)}, ${sqlTextArray(m.unrecognizedAllergens)},`,
    `  ${sqlNumber(m.calories)}, ${sqlNumber(m.prepTimeMin)}, ${sqlNumber(m.rating)},`,
    `  ${sqlBoolean(m.isAvailable)}, ${sqlJsonb(m.customizations)}, ${sqlTextArray(m.tags)},`,
    `  ${sqlBoolean(m.isSecurityTestFixture)}, ${sqlText(m.dataSource)}, ${sqlJsonb(m.metadata)}`,
    ') ON CONFLICT (id) DO UPDATE SET',
    '  restaurant_id = EXCLUDED.restaurant_id,',
    '  name = EXCLUDED.name,',
    '  description = EXCLUDED.description,',
    '  category = EXCLUDED.category,',
    '  price_paise = EXCLUDED.price_paise,',
    '  diet_type = EXCLUDED.diet_type,',
    '  is_jain_compatible = EXCLUDED.is_jain_compatible,',
    '  spice_level = EXCLUDED.spice_level,',
    '  allergen_status = EXCLUDED.allergen_status,',
    '  allergens = EXCLUDED.allergens,',
    '  unrecognized_allergens = EXCLUDED.unrecognized_allergens,',
    '  calories = EXCLUDED.calories,',
    '  prep_time_min = EXCLUDED.prep_time_min,',
    '  rating = EXCLUDED.rating,',
    '  is_available = EXCLUDED.is_available,',
    '  customizations = EXCLUDED.customizations,',
    '  tags = EXCLUDED.tags,',
    '  is_security_test_fixture = EXCLUDED.is_security_test_fixture,',
    '  data_source = EXCLUDED.data_source,',
    '  metadata = EXCLUDED.metadata;',
  ].join('\n');
}

function renderCouponInsert(c: Coupon): string {
  return [
    'INSERT INTO coupons (',
    '  code, description, discount_type, value, min_order_paise, max_discount_paise,',
    '  is_active, expires_at, data_source',
    ') VALUES (',
    `  ${sqlText(c.code)}, ${sqlText(c.description)}, ${sqlText(c.discountType)},`,
    `  ${sqlNumber(c.value)}, ${sqlNumber(c.minOrderPaise)}, ${sqlNumber(c.maxDiscountPaise)},`,
    `  ${sqlBoolean(c.isActive)}, ${sqlText(c.expiresAt)}, ${sqlText(c.dataSource)}`,
    ') ON CONFLICT (code) DO UPDATE SET',
    '  description = EXCLUDED.description,',
    '  discount_type = EXCLUDED.discount_type,',
    '  value = EXCLUDED.value,',
    '  min_order_paise = EXCLUDED.min_order_paise,',
    '  max_discount_paise = EXCLUDED.max_discount_paise,',
    '  is_active = EXCLUDED.is_active,',
    '  expires_at = EXCLUDED.expires_at,',
    '  data_source = EXCLUDED.data_source;',
  ].join('\n');
}

export function renderDeterministicSeedSql(bundle: CatalogBundle): string {
  const source = bundle.isSynthetic ? 'synthetic_dev' : 'official';
  if (bundle.dataSource !== source ||
      [...bundle.restaurants, ...bundle.menuItems, ...bundle.coupons].some((row) => row.dataSource !== source)) {
    throw new Error('Refusing to generate a mixed-source seed.');
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(bundle.datasetVersion) || bundle.schemaVersion !== '1.1') {
    throw new Error('Invalid seed version.');
  }
  const restaurants = [...bundle.restaurants].sort((a, b) => a.id.localeCompare(b.id));
  const menuItems = [...bundle.menuItems].sort((a, b) => a.id.localeCompare(b.id));
  const coupons = [...bundle.coupons].sort((a, b) => a.code.localeCompare(b.code));

  const warningHeader = bundle.isSynthetic
    ? '-- WARNING: SYNTHETIC DEVELOPMENT FIXTURES ONLY — NOT OFFICIAL COMPETITION DATA!'
    : '-- OFFICIAL COMPETITION DATASET SEED';

  return [
    '-- ============================================================================',
    `-- Twiggy Genie — Deterministic Seed SQL (${bundle.dataSource.toUpperCase()})`,
    warningHeader,
    `-- Dataset Version: ${bundle.datasetVersion} | Schema Version: ${bundle.schemaVersion}`,
    '-- Generated deterministically by database/seed/generate-seed.ts',
    '-- ============================================================================',
    '',
    'BEGIN;',
    'SET LOCAL standard_conforming_strings = on;',
    'LOCK TABLE restaurants, menu_items, coupons IN SHARE ROW EXCLUSIVE MODE;',
    'DO $$ BEGIN',
    `  IF EXISTS (SELECT 1 FROM restaurants WHERE data_source <> '${source}')`,
    `     OR EXISTS (SELECT 1 FROM menu_items WHERE data_source <> '${source}')`,
    `     OR EXISTS (SELECT 1 FROM coupons WHERE data_source <> '${source}') THEN`,
    "    RAISE EXCEPTION 'Refusing to mix official and synthetic catalogs. Use a separate database.';",
    '  END IF;',
    'END $$;',
    '',
    '-- Restaurants',
    ...restaurants.map(renderRestaurantInsert),
    '',
    '-- Menu Items',
    ...menuItems.map(renderMenuItemInsert),
    '',
    '-- Coupons',
    ...coupons.map(renderCouponInsert),
    '',
    'COMMIT;',
    '',
  ].join('\n');
}

function isDirectCliRun(): boolean {
  const entry = process.argv[1];
  return Boolean(entry && path.basename(entry).startsWith('generate-seed'));
}

if (isDirectCliRun()) {
  const sourceArg = (process.argv[2] ?? 'synthetic_dev') as DatasetSource;
  if (sourceArg !== 'synthetic_dev' && sourceArg !== 'official') {
    throw new Error(`Invalid source "${sourceArg}". Expected "synthetic_dev" or "official".`);
  }

  const repoRoot = path.resolve(import.meta.dirname, '../..');
  const inputDir =
    sourceArg === 'synthetic_dev'
      ? path.join(repoRoot, 'data/synthetic')
      : path.join(repoRoot, 'data/official');
  const outPath =
    sourceArg === 'synthetic_dev'
      ? path.join(repoRoot, 'database/seed/0001_synthetic_dev_seed.sql')
      : path.join(repoRoot, 'database/seed/0002_official_seed.sql');

  const restaurants = JSON.parse(
    fs.readFileSync(path.join(inputDir, 'restaurants.json'), 'utf8'),
  ) as RawRecord[];
  const menuItems = JSON.parse(
    fs.readFileSync(path.join(inputDir, sourceArg === 'official' ? 'dishes.json' : 'menu-items.json'), 'utf8'),
  ) as RawRecord[];
  const couponsPath = path.join(inputDir, 'coupons.json');
  const coupons = sourceArg === 'synthetic_dev' && fs.existsSync(couponsPath)
    ? (JSON.parse(fs.readFileSync(couponsPath, 'utf8')) as RawRecord[])
    : [];

  const result = importCatalogRecords(
    { restaurants, menuItems, coupons },
    {
      dataSource: sourceArg,
      datasetVersion: sourceArg === 'synthetic_dev' ? 'synthetic-0.2.0' : 'official-1.0.0',
      strict: true,
    },
  );

  if (sourceArg === 'official' && (restaurants.length !== 120 || menuItems.length !== 3000)) {
    throw new Error('Incomplete official v1 dataset. Expected 120 restaurants and 3000 dishes.');
  }
  const sql = renderDeterministicSeedSql(result.bundle);
  fs.writeFileSync(outPath, sql, 'utf8');
  console.log(`[generate-seed] source=${sourceArg} wrote ${outPath} (${restaurants.length} restaurants, ${menuItems.length} menuItems, ${coupons.length} coupons)`);
}
