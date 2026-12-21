import { createMcpBootstrapApp, resolvePort } from './app.js';

const app = createMcpBootstrapApp();
const port = resolvePort();

app.listen(port, () => {
  console.log(`[twiggy-genie/mcp] listening on http://localhost:${port}`);
});
