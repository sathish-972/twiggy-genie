import { resolve } from 'node:path';
import { config } from 'dotenv';
import { createApp } from './app.js';
import { openDatabase, readConfig } from './server.js';

config({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });
const settings = readConfig(process.env);
const database = openDatabase(settings);
const app = createApp(database);
const port = settings.PORT ?? settings.API_PORT;

const server = app.listen(port, () => {
  console.log(`[twiggy-genie/api] listening on http://localhost:${port}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () =>
    server.close(() => {
      void database.close();
    }),
  );
}
