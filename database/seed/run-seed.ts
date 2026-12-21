import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const { Client } = pg;

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error(
      '[db:seed] Deferred: DATABASE_URL is not set. Configure DATABASE_URL locally in .env to seed Supabase PostgreSQL.',
    );
    process.exitCode = 1;
    return;
  }

  const target = process.argv[2] ?? 'synthetic';
  if (target !== 'synthetic' && target !== 'official') {
    throw new Error(`Invalid seed target "${target}". Expected "synthetic" or "official".`);
  }

  const seedFile =
    target === 'synthetic'
      ? path.resolve(import.meta.dirname, '0001_synthetic_dev_seed.sql')
      : path.resolve(import.meta.dirname, '0002_official_seed.sql');

  if (!fs.existsSync(seedFile)) {
    throw new Error(
      `Seed file not found: ${seedFile}. Generate it first with npm run db:generate-seed${target === 'official' ? ' -- official' : ''}.`,
    );
  }

  const sql = fs.readFileSync(seedFile, 'utf8');
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    console.log(`[db:seed] executing ${path.basename(seedFile)} (source=${target})`);
    await client.query(sql);
    console.log('[db:seed] seed completed successfully.');
  } finally {
    await client.end();
  }
}

void main();
