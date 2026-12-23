import { createMcpBootstrapApp, resolvePort } from './app.js';
import { config } from 'dotenv';
import { resolve } from 'node:path';

// Keep database credentials and signing keys in the API process.
config({ path: resolve(import.meta.dirname, '../.env'), quiet: true });
const app = createMcpBootstrapApp();
const port = resolvePort();

const publicOrigin = process.env.MCP_BASE_URL;
const host = publicOrigin?.startsWith('https://') ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`[twiggy-genie/mcp] listening on port ${port}`);
});
