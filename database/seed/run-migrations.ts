import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ quiet: true });

const { Client } = pg;

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error(
      '[db:migrate] Deferred: DATABASE_URL is not set. Configure DATABASE_URL locally in .env to apply Supabase PostgreSQL migrations.',
    );
    process.exitCode = 1;
    return;
  }

  const migrationsDir = path.resolve(import.meta.dirname, '../migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 15000 });
  await client.connect();

  try {
    // Publish the schema and its access restrictions together, including on a fresh database.
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations',
    );
    const applied = new Set(appliedRes.rows.map((r) => r.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`[db:migrate] skipped (already applied): ${file}`);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      console.log(`[db:migrate] applying: ${file}`);
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    }
    await client.query('COMMIT');
    console.log('[db:migrate] all migrations up to date.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

void main().catch(() => {
  console.error('[db:migrate] Migration failed. Check database connectivity and schema prerequisites.');
  process.exitCode = 1;
});
