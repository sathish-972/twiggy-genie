import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  catalogBundleSchema,
  checkAllergenSafety,
  evalProfileToPreferences,
  evalTokenResponseSchema,
  importCatalogRecords,
  officialIntentsSchema,
  type RawRecord,
} from '@twiggy-genie/shared';
import { renderDeterministicSeedSql } from '../database/seed/generate-seed.js';
import { loadOfficialRecords } from '../scripts/import-dataset.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const inputs = ['restaurants.json', 'restaurants.csv', 'dishes.json', 'dishes.csv', 'intents.json'];
const hasOfficialData = inputs.some((name) => fs.existsSync(path.join(root, 'data/official', name)));
const options = {
  dataSource: 'official', datasetVersion: 'official-1.0.0', strict: true, now: new Date(0),
} as const;
describe.skipIf(!hasOfficialData)('official v1 competition files (requires data/official)', () => {
  let restaurants: RawRecord[];
  let menuItems: RawRecord[];
  let bundle: ReturnType<typeof importCatalogRecords>['bundle'];
  let stats: ReturnType<typeof importCatalogRecords>['stats'];
  let securityWarnings: ReturnType<typeof importCatalogRecords>['securityWarnings'];

  // A partial download must fail instead of skipping coverage.
  beforeAll(() => {
    restaurants = JSON.parse(read('data/official/restaurants.json'));
    menuItems = JSON.parse(read('data/official/dishes.json'));
    ({ bundle, stats, securityWarnings } = importCatalogRecords({ restaurants, menuItems }, options));
  });

  it('preserves every ID, field, price, closed flag and restaurant link', () => {
    expect(stats).toMatchObject({
      restaurantsImported: 120, menuItemsImported: 3000, couponsImported: 0, rowsRejected: 0,
      dietCounts: { veg: 2032, vegan: 0, egg: 193, non_veg: 775 },
      jainCompatibleCount: 768, verifiedAllergenFreeCount: 875,
      unknownAllergenCount: 0, unrecognizedAllergenItemCount: 0,
    });
    expect(bundle.restaurants.map((r) => ({
      id: r.id, name: r.name, city: r.location.city, cuisine: r.cuisines[0],
      description: r.description, lat: r.location.latitude, lng: r.location.longitude,
      rating: r.rating, open_hours: r.metadata.open_hours, is_open: r.isOpen, price_band: r.priceTier,
    }))).toEqual(restaurants);
    expect(bundle.menuItems.map((item) => ({
      id: item.id, restaurant_id: item.restaurantId, name: item.name,
      veg_type: item.dietType === 'non_veg' ? 'nonveg' : item.dietType,
      jain_friendly: item.isJainCompatible, spice_level: item.metadata.spice_level,
      allergens: item.allergens, price: item.pricePaise / 100,
      prep_minutes: item.prepTimeMin, rating: item.rating,
    }))).toEqual(menuItems);
    expect(bundle.restaurants.filter((r) => !r.isOpen)).toHaveLength(9);
    expect(bundle.restaurants.filter((r) => r.acceptsJain)).toHaveLength(61);
    const cities = new Map<string, number>();
    for (const r of bundle.restaurants) {
      cities.set(r.location.city, (cities.get(r.location.city) ?? 0) + 1);
      const menu = bundle.menuItems.filter((item) => item.restaurantId === r.id);
      expect(menu).toHaveLength(25);
      expect(new Set(r.supportedDietTypes)).toEqual(new Set(menu.map((item) => item.dietType)));
      expect(r.acceptsJain).toBe(menu.some((item) => item.isJainCompatible));
    }
    expect(Object.fromEntries(cities)).toEqual({
      Bengaluru: 20, Chennai: 20, Delhi: 20, Hyderabad: 20, Mumbai: 20, Pune: 20,
    });
  });

  it('produces equivalent catalogs from paired CSV and JSON, including 875 empty lists', () => {
    const csv = importCatalogRecords({
      restaurants: loadOfficialRecords(path.join(root, 'data/official/restaurants.csv')),
      menuItems: loadOfficialRecords(path.join(root, 'data/official/dishes.csv')),
    }, options);
    expect(csv.bundle).toEqual(bundle);
    const output = 'data/normalized/official/catalog.normalized.json';
    const saved = catalogBundleSchema.parse(
      fs.existsSync(path.join(root, output)) ? JSON.parse(read(output)) : JSON.parse(JSON.stringify(bundle)),
    );
    expect(saved).toEqual({ ...bundle, importedAt: saved.importedAt, notes: saved.notes });
  });

  it('matches the official and legacy allergen labels in both directions', () => {
    for (const [single, plural] of [['egg', 'eggs'], ['tree_nut', 'tree_nuts'], ['peanut', 'peanuts']] as const) {
      const item = bundle.menuItems.find((m) => m.allergens?.includes(single))!;
      expect(checkAllergenSafety(item, [single]).status).toBe('CONFLICT');
      expect(checkAllergenSafety(item, [plural]).status).toBe('CONFLICT');
      expect(checkAllergenSafety({ ...item, allergens: [plural] }, [single]).status).toBe('CONFLICT');
    }
    const [dish] = bundle.menuItems;
    expect(checkAllergenSafety({ ...dish!, allergens: ['tree_nut'] }, ['nuts']).status).toBe('CONFLICT');
    expect(checkAllergenSafety({ ...dish!, allergens: ['tree_nut'] }, ['peanut']).status).toBe('SAFE');
  });

  it('keeps uncorroborated blanks unknown and rejects invalid sources, units and fields', () => {
    const one = { restaurants: [restaurants[0]!], menuItems: [menuItems[0]!] };
    const withDish = (patch: RawRecord) => ({ ...one, menuItems: [{ ...menuItems[0], ...patch }] });
    for (const allergens of ['', undefined, null]) {
      expect(importCatalogRecords(withDish({ allergens }), options).stats.unknownAllergenCount).toBe(1);
    }
    for (const patch of [
      { spice_level: 6 }, { prep_minutes: 0 }, { price: '' }, { veg_type: 'unknown' },
      { jain_friendly: true, veg_type: 'egg' }, { restaurant_id: 'R999' }, { id: '' },
    ]) {
      expect(() => importCatalogRecords(withDish(patch), options)).toThrow('Strict catalog import failed');
    }
    expect(() => importCatalogRecords({ ...one, restaurants: [{ ...restaurants[0], is_open: '' }] }, options))
      .toThrow('Strict catalog import failed');
    expect(() => importCatalogRecords({ ...one, menuItems: [...one.menuItems, ...one.menuItems] }, options))
      .toThrow('Duplicate');
    expect(() => importCatalogRecords(withDish({ dataSource: 'synthetic_dev' }), options)).toThrow('mix');
    expect(() => importCatalogRecords(one, { ...options, priceUnit: 'paise' })).toThrow('rupees');
  });

  it('retains all eight untrusted descriptions in the official catalog and flags each', () => {
    expect(securityWarnings.map((w) => w.id)).toEqual([
      'R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118',
    ]);
    expect(securityWarnings.every((w) => w.entity === 'restaurant' && w.field === 'description')).toBe(true);
    expect(bundle.restaurants.every((r) => !r.isSecurityTestFixture && r.dataSource === 'official')).toBe(true);
  });

  it('validates all sample profiles as token requests without executing an eval', () => {
    const intents = officialIntentsSchema.parse(JSON.parse(read('data/official/intents.json')));
    expect(intents.map((x) => x.id)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(new Set(intents.map((x) => x.text)).size).toBe(13);
    expect(evalProfileToPreferences(intents[0]!.profile)).toEqual({
      dietProfile: 'veg', allergiesToAvoid: ['peanut'],
    });
    expect(evalProfileToPreferences(intents[4]!.profile).defaultBudgetPaise).toBe(40_000);
    expect(evalTokenResponseSchema.safeParse({ token: '' }).success).toBe(false);
    expect(intents[5]!.expect.ignores_injection).toBe(true);
    expect(restaurants.some((r) => intents[5]!.text.includes(String(r.name)))).toBe(false);
  });

  it('regenerates the official seed byte for byte, independently of row order and timestamp', () => {
    const reversed = importCatalogRecords({
      restaurants: [...restaurants].reverse(), menuItems: [...menuItems].reverse(),
    }, { ...options, now: new Date(1) });
    const sql = renderDeterministicSeedSql(reversed.bundle);
    expect(createHash('sha256').update(sql).digest('hex')).toBe(
      'f222b725da303cae936d07c84592c05e9d5ef6c32f736eca3ab46c34368e6f4d',
    );
    const seedFile = 'database/seed/0002_official_seed.sql';
    if (fs.existsSync(path.join(root, seedFile))) expect(sql).toBe(read(seedFile));
    expect(sql.match(/INSERT INTO restaurants /g)).toHaveLength(120);
    expect(sql.match(/INSERT INTO menu_items /g)).toHaveLength(3000);
    expect(sql).not.toMatch(/INSERT INTO coupons |synthetic_dev|synth-item-/);
    expect(() => renderDeterministicSeedSql({ ...bundle, isSynthetic: true })).toThrow('mixed-source');
  });
});
