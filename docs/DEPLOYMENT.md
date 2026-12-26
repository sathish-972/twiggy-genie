# Production deployment

Release checked 24–26 December 2026. The [submission audit](COMPETITION_READINESS.md) identifies the frozen web and backend revisions. See the [handover](HANDOVER.md) for exact test outcomes and outstanding risks. This is a competition demo. Checkout and delivery are simulated. Use test names and addresses only.

| Component | Production | Health |
| --- | --- | --- |
| Next.js storefront and Genie | [Twiggy Genie](https://twiggy-genie-gold-ten.vercel.app) | [Dependency check](https://twiggy-genie-gold-ten.vercel.app/api/health) |
| Railway Commerce API | [API origin](https://api-production-a2dfbe85.up.railway.app/health) | [Database readiness](https://api-production-a2dfbe85.up.railway.app/ready) |
| Railway MCP | [Streamable HTTP endpoint](https://mcp-production-b4bced80.up.railway.app/mcp) | [Process check](https://mcp-production-b4bced80.up.railway.app/health) |

Post the profile to [the gateway token endpoint](https://mcp-production-b4bced80.up.railway.app/api/eval/token) and use the response token privately as a bearer for the same origin's `/mcp`. A browser GET without a bearer returns 401. The [Connect page](https://twiggy-genie-gold-ten.vercel.app/mcp-connect) shows an example profile. Tokens belong in request headers only. A token request creates an isolated customer.

## Existing release and rebuild settings

The existing services are connected. Reuse them for normal releases. The following settings document the original setup for recovery. Review the diff and the active account before publishing to the production branch.

Use [sathish-972/twiggy-genie](https://github.com/sathish-972/twiggy-genie) on `main`. The Docker and Vercel builds use the workspace lockfile. Keep the organizer inputs, generated copies, raw worksheets, credentials and local test artifacts outside all release uploads. Deploy only reviewed commits. Use the provider's encrypted settings or sensitive values from stdin. Never paste secret values into commands, logs, screenshots or public URLs.

1. Install Node 24 and run `npm ci` at repository root. Use `npm run typecheck`, `npm run lint`, `npm test -- --maxWorkers=1 --testTimeout=45000` and `npm run build`. With the [official data](DATA_IMPORT.md) and Playwright browser installed, run `npm run test:e2e`.
2. The existing Supabase project is shared with development. Verify the intended database and use `npm run db:verify` from the configured workstation. It checks TLS, schema, privileges and all source fields in a read-only transaction. All five migrations and 120 restaurants with 3,000 dishes were already present. Neither deployment nor startup migrates or seeds. Never replace the catalog, reset the database or run synthetic seeds here.
3. Create two empty services named `api` and `mcp` in one Railway production environment. Set the variables below before attaching code. Allocate an HTTPS domain to each. Keep **one replica per service**. The current runtime region is EU West in the Netherlands, near the Ireland database. Enable [outbound IPv6](https://railway.com/changelog/2026-04-24-railway-agent) on the API before building. The direct database hostname has only an AAAA record. Validate the running deployment manifest. Reusing a previous image with old settings left IPv6 off in the initial release. A fresh source deployment fixed the 503 on `/ready`.
4. Select the GitHub source on `main` for each service. Keep the build context at repository root. Use the [root Dockerfile](../Dockerfile), which selects the workspace with the nonsecret `SERVICE` build argument. The build runs `npm ci --include=dev --workspace=packages/shared --workspace=apps/$SERVICE`, then `npm run build:shared` and `npm run build:$SERVICE`. The runtime installs only production dependencies for the selected workspaces and starts `node dist/index.js` in the selected app as an unprivileged user. Do not add a start override.
5. In each Railway service configure `/health` with 120 seconds to become ready and restart on failure with five retries. Target the actual service ports. These settings live in Railway. The MCP health path permits Railway's probe host. Tool and token routes enforce the public Host and HTTPS. Verify API `/ready`, the anonymous MCP challenge and authenticated Inspector before deploying the web app.
6. Create a Vercel Hobby Next.js project with Node 24, one Dublin function region (`dub1`) and **Root Directory `apps/web`**. Include files outside the root for the shared workspace. The [Vercel configuration](../apps/web/vercel.json) installs with `cd ../.. && npm ci --include=dev --no-audit --no-fund` and builds with `cd ../.. && npm run build:shared && npm run build:web`. Use Next.js managed functions and static output. No custom server is required.
7. Reserve the production web domain. Replace temporary backend origin allowlists with this exact HTTPS origin and deploy both services. Configure the web variables for production only. Grant the GitHub Apps access to this repository alone, link the project to `main`, then verify the commit actually served on each platform. For Railway a deployment can be pinned for one release with `railway redeploy --service api --commit <reviewed-sha> --yes` and the equivalent for `mcp`. A source link alone is insufficient evidence of the running revision.
8. Leave the production domain publicly accessible. Do not expose secrets to previews or forks. Check in an unsigned-in browser with no platform cookies. Run the live checks below.

## Configuration by service

All origins are absolute HTTPS origins without trailing slashes. No handler trusts a client-supplied account ID. Set independent random signing and state keys of at least 32 bytes and keep them stable across releases. The deployment workstation stores production-only keys separately in an ignored environment file. Never place one service's full environment in another.

| Service | Names and meaning |
| --- | --- |
| API only | `SERVICE=api`, `PORT=4000`, `NODE_ENV=production`, `DATABASE_URL` with `sslmode=verify-full`, `DATABASE_CA_BASE64`, distinct `JWT_SECRET` and `JWT_REFRESH_SECRET`, `CORS_ALLOWED_ORIGINS` set to the web origin. `AUTH_RATE_LIMIT_MAX_REQUESTS=12`, `RATE_LIMIT_MAX_REQUESTS=600`. |
| MCP only | `SERVICE=mcp`, `PORT=4001`, `NODE_ENV=production`, `API_BASE_URL`, `MCP_BASE_URL` set to the gateway origin, `MCP_ALLOWED_ORIGINS` set to the web origin. |
| Both Railway services | Railway provides `RAILWAY_PUBLIC_DOMAIN`. Ensure the generated domain targets the matching port. |
| Vercel only | `WEB_ORIGIN`, `API_BASE_URL`, `MCP_BASE_URL`, `NEXT_PUBLIC_MCP_URL` (gateway origin only), `GEMINI_MODEL=gemini-3.1-flash-lite`, sensitive `GOOGLE_GENERATIVE_AI_API_KEY` and `GENIE_STATE_SECRET`. Leave `GENIE_DISABLE_MODEL` and `TWIGGY_DISABLE_WEATHER` unset for the live demo. |
| All three servers | One sensitive `SERVICE_PROXY_SECRET` separate from all other keys. Used for rate attribution and the web budget gate. User bearer authentication remains mandatory. |

The CA setting contains the base64-encoded public Supabase root certificate. Remove any workstation-specific `sslrootcert` path from the hosted URL. The API converts the verified URL and CA into explicit [node-postgres TLS options](https://node-postgres.com/features/ssl) so the URL parser cannot replace the CA. Never disable certificate or hostname validation. If direct IPv6 is unavailable, obtain a verified [Supabase session pooler configuration](https://supabase.com/docs/guides/database/connecting-to-postgres) and verify before switching.

The web proxy uses strict same-origin writes, HttpOnly Secure cookies on `/api/shop`, private no-store responses, bounded JSON and streaming deadlines. Railway attributes traffic using its edge IP. Trusted proxy calls can pass a visitor IP with the server key. Untrusted forwarded chains are ignored. Server logs omit bodies, authorization and addresses. Production evaluation tokens have a separate 60 requests per minute limit. Chat admission defaults to eight turns per user per minute, 24 total per minute and 500 total per UTC day. Configure with `GENIE_USER_TURNS_PER_MINUTE`, `GENIE_TOTAL_TURNS_PER_MINUTE` and `GENIE_TOTAL_TURNS_PER_DAY`. A turn can use more than one model request. Server restarts reset the in-memory limits. Use a shared limiter before scaling out. The browser never receives signing keys or raw model credentials.

## Live verification

Run the following in PowerShell from the repository root. The Inspector command needs the [documented local installation](../README.md#connect-an-mcp-client). The browser command intentionally creates test accounts and simulated orders, exercises live Gemini and Open-Meteo, and uses clean Chrome contexts. Remove the public target afterwards to restore the isolated local suite.

```powershell
npm.cmd run test:inspector -- https://mcp-production-b4bced80.up.railway.app
$env:PLAYWRIGHT_CHANNEL = 'chrome'
$env:TWIGGY_PUBLIC_WEB = 'https://twiggy-genie-gold-ten.vercel.app'
try {
  npm.cmd run test:e2e
} finally {
  Remove-Item Env:TWIGGY_PUBLIC_WEB
}
```

Confirm streaming using the actual trace events before the final response and a connected group stream across two sessions. Check that membership removal invalidates further reads. Keep a temporary user session in memory across a container replacement and check the same cart and order afterwards. Never modify database timestamps to accelerate delivery. Voice tests exercise simulated browser events. Real audio requires device testing.

## Availability through 31 January 2027

- On 26 December the existing Railway workspace reported 28 trial days remaining and about $4.82 of the one-time $5 credit left. Treat **23 January 2027** as an estimate. Earlier credit exhaustion also stops services. Review the Plans and Usage pages by **15 January**. [Railway Free](https://docs.railway.com/pricing/free-plan) includes $5 of resource usage each month. The two services fit its three-service limit. Each must stay within 0.5 GB and 1 vCPU. Services can sleep after five to ten minutes without outbound traffic. Exhausted credits stop service. Region choice is limited. Plan for an interruption at the trial cutoff. If choosing Free, switch in Plans and redeploy both existing services as required. Preserve the original domains. Check outbound IPv6, API readiness, both health checks and authenticated Inspector access after an idle period.
- At [standard Railway rates](https://docs.railway.com/pricing/plans), 0.30 GB average combined memory, 0.03 vCPU and 2 GB monthly traffic would cost $3.70 in usage. Actual usage varies. Hobby is $5 per month minimum including $5 usage, with overages. Do not enable a paid subscription without approval.
- [Vercel Hobby](https://vercel.com/docs/plans/hobby) is for [personal or noncommercial use](https://vercel.com/legal/terms). Its included limits include one million function calls, four CPU hours and 100 GB transfer. Exhaustion can pause service. [Pro](https://vercel.com/docs/plans/pro-plan) starts at $20 per month.
- [Supabase Free](https://supabase.com/pricing) allows 500 MB database storage and 5 GB egress. The verified database measured 14 MB. Low activity for seven days can lead to a pause. Check project status and restore through the dashboard if paused. Pro starts at $25 per month. No upgrade was made.
- Check the actual [Gemini project quotas](https://ai.google.dev/gemini-api/docs/rate-limits) in AI Studio. [Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) is free within applicable allowances. Network or quota errors can affect conversation while manual ordering remains available. Availability and cost through January are not guaranteed.
- Platform health checks and the public web dependency endpoint provide operational signals. Check that `/api/health` returns HTTP 200, that token issuance works and that production aliases match before submission on **27 December 2026 at 11:59 PM IST**. Health checks never call Gemini or place orders. No third-party monitor or alert subscription was enabled.

## Rollback

1. Record the current and last working commits and the production aliases. Check provider build status and aggregate error counts without copying sensitive logs.
2. Promote the last working web deployment on Vercel. Ensure its origin, server secret versions and MCP origin are still compatible. For Railway, restore the last working deployment for each affected service or redeploy the known-good GitHub SHA. Check that the running API has IPv6 enabled and both services use the intended replica count.
3. Recheck HTTPS, `/ready`, public token creation, all MCP tools, sign-in, streaming and checkout. Use a normal corrective commit for source changes. Avoid rewriting Git history. Never roll back by resetting or reseeding the shared database.
4. If credentials may have leaked, rotate only the affected settings through their providers and redeploy all dependent services together. Rotating signing or state keys can invalidate sessions and encrypted conversation history.
