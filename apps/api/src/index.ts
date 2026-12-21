import { createApp, resolvePort } from './app.js';

const app = createApp();
const port = resolvePort();

app.listen(port, () => {
  console.log(`[twiggy-genie/api] listening on http://localhost:${port}`);
});
