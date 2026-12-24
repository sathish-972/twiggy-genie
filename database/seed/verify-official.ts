import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import dotenv from 'dotenv';
import pg from 'pg';
import { importCatalogRecords } from '@twiggy-genie/shared';

dotenv.config({ quiet: true });
const root = resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');
let step = 'connection';
function check(ok: boolean) {
  if (!ok) throw new Error('Database check failed');
}

async function verify() {
  if (!process.env.DATABASE_URL) throw new Error();
  const db = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 15000,
  });
  await db.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const rows = async (sql: string) => (await db.query(sql)).rows;
    check((await rows('SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()'))[0]?.ssl === true);

    step = 'migration history';
    const files = readdirSync(resolve(root, 'database/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    check(
      isDeepStrictEqual(
        (await rows('SELECT filename FROM public.schema_migrations ORDER BY filename')).map(
          (r) => r.filename,
        ),
        files,
      ),
    );
    const ddl = files.map((f) => read('database/migrations/' + f)).join('\n');
    const names = (regex: RegExp) => Array.from(ddl.matchAll(regex), (m) => m[1]!);
    const tables = [...new Set([...names(/CREATE TABLE IF NOT EXISTS (\w+)/g), 'schema_migrations'])];

    step = 'table and view permissions';
    const objects = await rows(`SELECT c.relname, c.relrowsecurity, c.reloptions, c.relkind,
      (SELECT count(*)::int FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')
        AND has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS web_access
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','v')`);
    const protectedTables = objects.filter(
      (r) => r.relrowsecurity && !r.web_access && r.relkind === 'r',
    );
    check(tables.every((t) => protectedTables.some((r) => r.relname === t)));
    check(
      objects.some(
        (r) =>
          r.relname === 'v_active_order_confirmations' &&
          !r.web_access &&
          r.reloptions?.includes('security_invoker=true'),
      ),
    );
    check(
      (await rows("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')")).length ===
        2,
    );
    check((await rows("SELECT 1 FROM pg_policies WHERE schemaname='public'")).length === 0);

    step = 'constraints, indexes and triggers';
    const cons = await rows(`SELECT conname, contype, convalidated FROM pg_constraint
      WHERE connamespace='public'::regnamespace AND conrelid<>0`);
    check(cons.every((c) => c.convalidated));
    for (const [type, expected] of Object.entries({ c: 85, f: 28, p: 17, u: 10 })) {
      check(cons.filter((c) => c.contype === type).length === expected);
    }
    check(names(/CONSTRAINT (chk_\w+)/g).every((n) => cons.some((c) => c.conname === n)));
    const indexes = await rows(`SELECT c.relname, i.indisready AND i.indisvalid AS valid
      FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relnamespace='public'::regnamespace`);
    check(indexes.every((i) => i.valid));
    const ix = names(/CREATE INDEX IF NOT EXISTS (\w+)/g);
    check(ix.every((n) => indexes.some((i) => i.relname === n)));
    const tr = names(/^CREATE TRIGGER (\w+)/gm);
    const triggers = await rows(`SELECT tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal AND t.tgenabled IN ('O','A')`);
    check(tr.every((n) => triggers.some((t) => t.tgname === n)));
    check(
      (await rows("SELECT 1 FROM pg_extension WHERE extname IN ('pgcrypto','pg_trgm')")).length === 2,
    );
    console.log(
      `[db:verify] TLS, ${files.length} migrations, ${tables.length} RLS tables, invoker view, no browser grants, ${cons.length} constraints, ${ix.length} named indexes, ${tr.length} triggers verified`,
    );

    step = 'official source data';
    const restaurants = JSON.parse(read('data/official/restaurants.json'));
    const dishes = JSON.parse(read('data/official/dishes.json'));
    const result = importCatalogRecords(
      { restaurants, menuItems: dishes },
      { dataSource: 'official', strict: true },
    );
    check(result.stats.securityFlaggedCount === 8);
    const storedRestaurants =
      await rows(`SELECT id,name,city,cuisines[1] AS cuisine,description,latitude AS lat,
      longitude AS lng,rating::float8 AS rating,metadata->>'open_hours' AS open_hours,
      is_open,price_tier AS price_band FROM public.restaurants ORDER BY id`);
    const storedDishes = await rows(`SELECT id,restaurant_id,name,replace(diet_type,'_','') AS veg_type,
      is_jain_compatible AS jain_friendly,(metadata->>'spice_level')::int AS spice_level,
      allergens,price_paise AS price,prep_time_min AS prep_minutes,rating::float8 AS rating
      FROM public.menu_items ORDER BY id`);
    check(storedRestaurants.length === 120 && storedDishes.length === 3000);
    check(isDeepStrictEqual(storedRestaurants, restaurants));
    check(
      isDeepStrictEqual(
        storedDishes,
        dishes.map((d: { price: number }) => ({ ...d, price: d.price * 100 })),
      ),
    );
    step = 'source isolation, menu links, flags and allergens';
    check(
      (
        await rows(`SELECT 1 FROM public.restaurants r WHERE r.data_source <> 'official'
        OR r.is_security_test_fixture OR (SELECT count(*) FROM public.menu_items m WHERE m.restaurant_id=r.id) <> 25
      UNION ALL SELECT 1 FROM public.menu_items WHERE data_source <> 'official' OR is_security_test_fixture
        OR allergen_status <> 'verified' OR cardinality(unrecognized_allergens) <> 0 OR NOT is_available
      UNION ALL SELECT 1 FROM public.coupons WHERE data_source <> 'official' LIMIT 1`)
      ).length === 0,
    );
    console.log(
      '[db:verify] 120 official restaurants, 3,000 official dishes, 25 per menu. All source fields match. No synthetic rows.',
    );
  } finally {
    await db.end();
  }
}

void verify().catch(() => {
  console.error(`[db:verify] Failed during ${step}. Details suppressed.`);
  process.exitCode = 1;
});
