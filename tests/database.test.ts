import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { importCatalogRecords, type RawRecord } from '@twiggy-genie/shared';
import { renderDeterministicSeedSql } from '../database/seed/generate-seed.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'database/migrations');
const SEED_FILE = path.join(REPO_ROOT, 'database/seed/0001_synthetic_dev_seed.sql');

describe('Phase 2 database migrations (offline checks)', () => {
  it('orders SQL migrations sequentially with no gaps', () => {
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    expect(files).toEqual([
      '0001_initial_schema.sql',
      '0002_indexes_and_rls.sql',
      '0003_transaction_boundaries.sql',
      '0004_api_only_access.sql',
      '0005_group_orders.sql',
    ]);
  });

  it('enforces critical commerce, confirmation, diet, and allergen constraints in DDL', () => {
    const schemaSql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '0001_initial_schema.sql'),
      'utf8',
    );

    // Public diet profile vs internal dish diet classification
    expect(schemaSql).toContain("public_diet_profile IN ('veg', 'jain', 'eggetarian', 'nonveg')");
    expect(schemaSql).toContain("diet_type IN ('veg', 'vegan', 'egg', 'non_veg')");

    // Tri-state allergen invariant (unknown + NULL vs verified + TEXT[])
    expect(schemaSql).toContain('chk_menu_items_allergen_tri_state');
    expect(schemaSql).toContain("allergen_status = 'unknown' AND allergens IS NULL");
    expect(schemaSql).toContain("allergen_status = 'verified' AND allergens IS NOT NULL");

    // Jain invariant
    expect(schemaSql).toContain('chk_menu_items_jain_requires_veg_or_vegan');

    // Confirmation binding, expiry, single-use, cart version, high-value > ₹2,000
    expect(schemaSql).toContain('CREATE TABLE IF NOT EXISTS order_confirmations');
    expect(schemaSql).toContain('requires_high_value_confirmation = (quoted_total_paise > 200000)');
    expect(schemaSql).toContain('chk_confirmation_consumed_timestamp');
    expect(schemaSql).toContain('chk_confirmation_expiry_after_creation');
    expect(schemaSql).toContain('confirmation_id TEXT NOT NULL UNIQUE REFERENCES order_confirmations(id)');
    expect(schemaSql).toContain('UNIQUE (user_id, idempotency_key)');
    expect(schemaSql).toContain('invalidate_pending_confirmations_on_cart_change');
    expect(schemaSql).toContain('trg_cart_items_invalidate_confirmations');
    expect(schemaSql).toContain('trg_carts_invalidate_confirmations');
  });

  it('defines search indexes and Supabase RLS baseline on user-owned tables', () => {
    const rlsSql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '0002_indexes_and_rls.sql'),
      'utf8',
    );

    expect(rlsSql).toContain('USING GIN (cuisines)');
    expect(rlsSql).toContain('USING GIN (allergens)');
    expect(rlsSql).toContain('gin_trgm_ops');

    for (const table of [
      'users',
      'refresh_tokens',
      'addresses',
      'carts',
      'cart_items',
      'order_confirmations',
      'orders',
      'order_items',
      'order_status_events',
      'audit_logs',
    ]) {
      expect(rlsSql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);
    }
  });
});

describe('Phase 2 deterministic seed (offline checks)', () => {
  it('generates byte-identical SQL and preserves tri-state allergens & synthetic labels', () => {
    const restaurants = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/synthetic/restaurants.json'), 'utf8'),
    ) as RawRecord[];
    const menuItems = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/synthetic/menu-items.json'), 'utf8'),
    ) as RawRecord[];
    const coupons = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'data/synthetic/coupons.json'), 'utf8'),
    ) as RawRecord[];

    const bundle = importCatalogRecords(
      { restaurants, menuItems, coupons },
      { dataSource: 'synthetic_dev', datasetVersion: 'synthetic-0.2.0', strict: true },
    ).bundle;

    const first = renderDeterministicSeedSql(bundle);
    const second = renderDeterministicSeedSql(bundle);
    expect(first).toBe(second);

    // Pin the verified output without storing generated SQL in the repository.
    expect(createHash('sha256').update(first).digest('hex')).toBe(
      '444cc0b720da6fc917b02b67ea2f5b0eb2b285cd8ec1558e1d6ab24d4a01162a',
    );
    if (fs.existsSync(SEED_FILE)) expect(fs.readFileSync(SEED_FILE, 'utf8')).toBe(first);

    // Must clearly mark synthetic data and preserve unknown vs verified-empty allergens
    expect(first).toContain('SYNTHETIC DEVELOPMENT FIXTURES ONLY');
    expect(first).toContain("'synthetic_dev'");
    expect(first).toContain("'unknown'");
    expect(first).toContain('ARRAY[]::TEXT[]');
    expect(first).toContain("'lupin'");

    // Must contain no real credentials or secrets
    expect(first).not.toMatch(/JWT_SECRET|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|AIza/);
  });

  it('defers live DB runners cleanly when DATABASE_URL is absent', () => {
    const env = { ...process.env, DATABASE_URL: '' };
    for (const runner of ['run-migrations', 'run-seed']) {
      expect(() => execFileSync(process.execPath, ['--import', 'tsx', `database/seed/${runner}.ts`], {
        cwd: REPO_ROOT,
        env,
        stdio: 'pipe',
      })).toThrow('Deferred: DATABASE_URL is not set');
    }
  });
});
