import fs from 'node:fs';
import path from 'node:path';
import {
  importCatalogRecords,
  officialIntentsSchema,
  parseCsvRecords,
  type DatasetSource,
  type RawRecord,
} from '@twiggy-genie/shared';

interface CliArgs {
  restaurantsPath: string;
  menuPath: string;
  couponsPath?: string;
  intentsPath?: string;
  source: DatasetSource;
  outDir: string;
  priceUnit: 'auto' | 'paise' | 'rupees';
  datasetVersion: string;
  strict: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args = new Map<string, string>();
  let strict = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token) continue;
    if (token === '--strict') {
      strict = true;
      continue;
    }
    if (token.startsWith('--')) {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`Missing value for flag ${token}`);
      }
      args.set(token.slice(2), next);
      i += 1;
    }
  }

  const restaurantsPath = args.get('restaurants');
  const menuPath = args.get('menu');
  const sourceRaw = args.get('source');
  const outDir = args.get('out');

  if (!restaurantsPath || !menuPath || !sourceRaw || !outDir) {
    throw new Error(
      'Usage: tsx scripts/import-dataset.ts --restaurants <file.(json|csv)> --menu <file.(json|csv)> [--coupons <file.(json|csv)>] [--intents <file.json>] --source <synthetic_dev|official> --out <dir> [--price-unit auto|paise|rupees] [--version 1.0.0] [--strict]',
    );
  }

  if (sourceRaw !== 'synthetic_dev' && sourceRaw !== 'official') {
    throw new Error(`Invalid --source "${sourceRaw}". Must be "synthetic_dev" or "official".`);
  }

  const priceUnitRaw = args.get('price-unit') ?? 'auto';
  if (priceUnitRaw !== 'auto' && priceUnitRaw !== 'paise' && priceUnitRaw !== 'rupees') {
    throw new Error(`Invalid --price-unit "${priceUnitRaw}". Must be auto, paise, or rupees.`);
  }

  const couponsPath = args.get('coupons');
  const intentsPath = args.get('intents');
  if (sourceRaw === 'official' && couponsPath) throw new Error('Official v1 has no coupons.');
  if (sourceRaw !== 'official' && intentsPath) throw new Error('Intents require official data.');
  const forbidden = sourceRaw === 'official' ? ['synthetic', 'synthetic_dev'] : ['official'];
  for (const file of [restaurantsPath, menuPath, couponsPath, intentsPath, outDir]) {
    if (!file) continue;
    const parts = path.resolve(file).toLowerCase().split(path.sep);
    if (parts.some((part) => forbidden.includes(part))) {
      throw new Error(`Refusing to mix ${sourceRaw} with another data directory.`);
    }
  }

  return {
    restaurantsPath,
    menuPath,
    couponsPath,
    intentsPath,
    source: sourceRaw,
    outDir,
    priceUnit: priceUnitRaw,
    datasetVersion: args.get('version') ?? (sourceRaw === 'official' ? 'official-1.0.0' : 'synthetic-0.1.0'),
    strict: strict || sourceRaw === 'official',
  };
}

function requireRecords(rows: unknown[]): RawRecord[] {
  if (!rows.every((row): row is RawRecord => !!row && typeof row === 'object' && !Array.isArray(row))) {
    throw new Error('Invalid dataset row. Expected an object.');
  }
  return rows;
}

function loadRecordsFromFile(filePath: string): RawRecord[] {
  const absolute = path.resolve(filePath);
  const rawText = fs.readFileSync(absolute, 'utf8');
  const ext = path.extname(absolute).toLowerCase();

  if (ext === '.csv') {
    return parseCsvRecords(rawText);
  }

  if (ext === '.json') {
    const parsed: unknown = JSON.parse(rawText);
    if (Array.isArray(parsed)) {
      return requireRecords(parsed);
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      for (const key of ['data', 'items', 'records', 'restaurants', 'menuItems', 'dishes', 'coupons']) {
        const candidate = obj[key];
        if (Array.isArray(candidate)) {
          return requireRecords(candidate);
        }
      }
    }
    throw new Error(`Unsupported JSON shape in ${absolute}: expected array of records.`);
  }

  throw new Error(`Unsupported file extension "${ext}" for ${absolute}. Use .json or .csv.`);
}

// In v1 an empty CSV cell represents [] only when corroborated by its JSON
// counterpart. A standalone blank must still go through the unknown path.
export function loadOfficialRecords(file: string): RawRecord[] {
  const rows = loadRecordsFromFile(file);
  const ext = path.extname(file);
  const isCsv = ext.toLowerCase() === '.csv';
  const peerFile = file.slice(0, -ext.length) + (isCsv ? '.json' : '.csv');
  if (!fs.existsSync(peerFile)) return rows;
  const peer = loadRecordsFromFile(peerFile);
  const [csv, json] = isCsv ? [rows, peer] : [peer, rows];
  if (csv.length !== json.length) throw new Error('Official JSON/CSV row counts differ.');
  for (const [i, record] of json.entries()) {
    const row = csv[i]!;
    if (Object.keys(record).length !== Object.keys(row).length) {
      throw new Error(`Official JSON/CSV columns differ at row ${i + 1}`);
    }
    for (const [key, value] of Object.entries(record)) {
      const cell = row[key];
      const matches = typeof cell === 'string' && (
        typeof value === 'number' ? cell !== '' && Number(cell) === value :
        typeof value === 'boolean' ? cell.toLowerCase() === String(value) :
        Array.isArray(value) ? cell === value.join(';') : cell === value
      );
      if (!matches) throw new Error(`Official JSON/CSV mismatch at row ${i + 1}, field ${key}`);
    }
    if (Array.isArray(record.allergens) && record.allergens.length === 0) row.allergens = [];
  }
  return rows;
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));
  const load = opts.source === 'official' ? loadOfficialRecords : loadRecordsFromFile;
  const restaurants = load(opts.restaurantsPath);
  const menuItems = load(opts.menuPath);
  const coupons = opts.couponsPath ? loadRecordsFromFile(opts.couponsPath) : [];
  const intents = opts.intentsPath
    ? officialIntentsSchema.parse(loadRecordsFromFile(opts.intentsPath))
    : undefined;

  const result = importCatalogRecords(
    { restaurants, menuItems, coupons },
    {
      dataSource: opts.source,
      datasetVersion: opts.datasetVersion,
      priceUnit: opts.priceUnit,
      strict: opts.strict,
      notes:
        opts.source === 'synthetic_dev'
          ? 'Synthetic development fixtures ONLY. Do NOT report evaluation results as official.'
          : 'Imported from official competition dataset files.',
    },
  );

  const cities = [...new Set(result.bundle.restaurants.map((r) => r.location.city))].sort();
  if (intents?.some((intent) => !cities.includes(intent.profile.city))) {
    throw new Error('Evaluation profile references an unknown city.');
  }
  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  const bundlePath = path.join(outDir, 'catalog.normalized.json');
  const reportPath = path.join(outDir, 'import.report.json');

  fs.writeFileSync(bundlePath, JSON.stringify(result.bundle, null, 2), 'utf8');
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        dataSource: result.bundle.dataSource,
        isSynthetic: result.bundle.isSynthetic,
        datasetVersion: result.bundle.datasetVersion,
        importedAt: result.bundle.importedAt,
        stats: result.stats,
        cities,
        intentsValidated: intents?.length,
        errors: result.errors,
        securityWarnings: result.securityWarnings,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`[import-dataset] source=${result.bundle.dataSource} synthetic=${result.bundle.isSynthetic}`);
  console.log(`[import-dataset] restaurants=${result.stats.restaurantsImported} menuItems=${result.stats.menuItemsImported} coupons=${result.stats.couponsImported} rejected=${result.stats.rowsRejected}`);
  console.log(`[import-dataset] dietCounts=${JSON.stringify(result.stats.dietCounts)} jainCompatible=${result.stats.jainCompatibleCount}`);
  console.log(`[import-dataset] securityFlagged=${result.stats.securityFlaggedCount}`);
  if (intents) console.log(`[import-dataset] validated ${intents.length} sample intents (not executed)`);
  console.log(`[import-dataset] wrote ${bundlePath}`);
  console.log(`[import-dataset] wrote ${reportPath}`);

  if (result.errors.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
