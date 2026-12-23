import { once } from 'node:events';
import { evalTokenResponseSchema, importCatalogRecords } from '@twiggy-genie/shared';
import { renderDeterministicSeedSql } from '../database/seed/generate-seed.js';
import { createMcpBootstrapApp } from '../apps/mcp/src/app.js';
import { file, memory, migrate, seedFixture, serve } from './fixture.js';

// Both the SDK tests and Inspector use actual loopback HTTP listeners.
// No production settings, persistent credentials or hosted databases are loaded.
export async function startMcpFixture(official = false) {
  const db = memory();
  if (official) {
    await migrate(db);
    const { bundle } = importCatalogRecords(
      {
        restaurants: JSON.parse(file('data/official/restaurants.json')),
        menuItems: JSON.parse(file('data/official/dishes.json')),
      },
      { dataSource: 'official', datasetVersion: 'official-1.0.0', strict: true, now: new Date(0) },
    );
    await db.exec(renderDeterministicSeedSql(bundle));
  } else await seedFixture(db);
  const api = await serve(db);
  const gateway = createMcpBootstrapApp({ API_BASE_URL: api.origin });
  const server = gateway.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('MCP port unavailable');
  const origin = 'http://127.0.0.1:' + address.port;
  return {
    db,
    origin,
    apiOrigin: api.origin,
    endpoint: origin + '/mcp',
    async token(fields = {}) {
      const response = await fetch(origin + '/api/eval/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: ['peanuts'], ...fields }),
      });
      if (!response.ok) throw new Error('Token request failed with HTTP ' + response.status);
      return evalTokenResponseSchema.parse(await response.json()).token;
    },
    async close() {
      server.close();
      api.listener.close();
      await db.close();
    },
  };
}
