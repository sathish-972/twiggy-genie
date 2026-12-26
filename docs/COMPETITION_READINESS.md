# Final competition readiness review

**26 December 2026 · Ready for manual submission with a hosting action outstanding.** Submit the [public repository](https://github.com/sathish-972/twiggy-genie) and [live storefront](https://twiggy-genie-gold-ten.vercel.app). Use the [three-line description](LIVE_DEMO.md#submission-text). The current Railway trial ends before 31 January. See [hosting through judging](#hosting-through-31-january-2027).

## Release evidence

GitHub `main`, local `main` and Vercel production matched [e8a4fdc](https://github.com/sathish-972/twiggy-genie/commit/e8a4fdc755229549f7c17d60f5ebb0753bf1a2dd) at the feature freeze. The public README, architecture and AI log matched the committed copies. The documentation revisions in this audit follow that snapshot. Railway reported both services successful on `3c04304`. No files in the API, MCP, shared package, database, Dockerfile or root dependency manifests differed between the two application revisions.

| Scope | Result |
| --- | --- |
| Frozen release tests | Typecheck, lint and production builds passed. Vitest passed 97/97 and local Chrome passed 10/10. Four targeted public voice checks passed. These were the release tests, separate from this submission audit. |
| Public web audit | An isolated Chrome context loaded the storefront, sign-in, registration and MCP setup pages over HTTPS with no failed requests, console errors or page exceptions. The landing page fit a 375 px viewport. A separate hosted Playwright scenario passed registration, login, discovery, cart edits, checkout, tracking and history. |
| Service audit | [Web health](https://twiggy-genie-gold-ten.vercel.app/api/health), [API readiness](https://api-production-a2dfbe85.up.railway.app/ready) and [gateway health](https://mcp-production-b4bced80.up.railway.app/health) returned 200. Anonymous [MCP](https://mcp-production-b4bced80.up.railway.app/mcp) returned 401 with a Bearer challenge. |
| Public evaluator audit | Two identical `POST /api/eval/token` requests returned 200 with token-only JSON. The identities differed. Both bearers listed eight tools with input and output schemas and read empty carts. Inspector separately passed 8/8, placing, tracking and cancelling a simulated order. |
| Data audit | `npm run db:verify` verified TLS and the schema in a read-only transaction. Each of the 120 menus had 25 dishes. All source fields matched and there were no synthetic rows. |

PASS means the listed behavior has supporting evidence. PARTIAL identifies a remaining gap. NOT VERIFIED marks checks outside this review. The [brief](../PROBLEM_STATEMENT.md) defines the weights. The organizer assigns final scores.

## Scoring checklist

| Requirement | Status | Evidence and limits |
| --- | --- | --- |
| M1 · Authentication and data model · 10 | PASS | Registration, sign-in, diet, allergy, address, budget and owner isolation in [API tests](../tests/api.test.ts) and [Chrome](../tests/e2e/store.spec.ts). Read-only TLS verification found all five migrations, 17 RLS tables, 140 constraints, 25 named indexes, 14 triggers, no browser grants and all 120 restaurants and 3,000 dishes. |
| M2 · Commerce · 15 | PASS | [Search](../apps/api/src/catalog.ts) filters cuisine, veg status, price, rating and ETA. [Cart](../apps/api/src/cart.ts) and [orders](../apps/api/src/orders.ts) enforce ownership, closed status and quote checks. The [release checks](HANDOVER.md) followed delivery to completion. Inspector separately verified cancellation and a simulated refund. |
| M3 · Remote MCP · 20 | PASS | [Token endpoint](https://mcp-production-b4bced80.up.railway.app/api/eval/token) and [Streamable HTTP](https://mcp-production-b4bced80.up.railway.app/mcp) share an origin. The public Inspector rerun passed all eight [typed tools](../apps/mcp/src/contracts.ts) with an isolated evaluation user. [SDK tests](../tests/mcp.test.ts) exercise missing, expired, replayed and foreign confirmations. |
| M4 · Agent quality · 20 | PASS | Real Gemini with [the MCP client](../apps/web/src/lib/genie/mcp.ts), structured catalog choices, quantity edits, atomic swaps, one clarifying question and explicit preview approval. [Agent regressions](../tests/genie.test.mjs) and [live observations](HANDOVER.md) document behavior. Individual sample misses are listed below. |
| M5 · Guardrails · 15 | PASS | [Security audit](SECURITY_AUDIT.md), [adversarial tests](../tests/audit.test.mjs), all eight injection fixtures, stock and dietary checks, all-in budget, two hosted transaction races and additional approval strictly above ₹2,000. Successful external protocol checks cannot prove an external client obtained human consent. |
| M6 · Reproducible evaluation · 10 | PASS | [Runner](../evals/run.mjs), [README metrics](../README.md#evaluation-status) and [reports](../evals/results/README.md). All 40 attempted with 39 completed, 33 successful, zero observed violations in completed cases, tool counts, latency, reported tokens and partial cost. Missing provider usage prevents an exact cost. |
| Engineering · 10 | PARTIAL | [Architecture](../ARCHITECTURE.md), [setup](../README.md), [environment template](../.env.example), [AI log](../AI_USAGE.md), [runbook](DEPLOYMENT.md) and a live deployment are in place. The logout fix is live. Earlier transient resets have no confirmed cause and January hosting still needs action. |
| G1 · Streaming and trace | PASS | [Actual streamed traces](../apps/web/src/components/genie.tsx) and [live Gemini walkthrough evidence](HANDOVER.md). |
| G2 · Preference memory | PASS | Delivered user history supplied a usual basket. The [agent tests](../tests/genie.test.mjs) exercise current constraints and [live checks](HANDOVER.md) revalidated a reorder. |
| G3 · Live tracking | PASS | [Browser tests](../tests/e2e/store.spec.ts) check live acceptance and a separate client's cancellation reaching the chat over SSE without refresh. |
| Bonus · Voice input and output | PASS on tested device | The owner confirmed audible replies, Hands-free, Stop and Mute on the live site. [Spoken checkout](LIVE_DEMO.md#manual-voice-acceptance-test) passed with simulated input and still needs a physical check. |
| Bonus · Hinglish | PASS | The [public conversation](HANDOVER.md) combined Hindi and English, added an option, changed quantity to two and used explicit approval. |
| Bonus · Group ordering | PASS | [Membership and ownership tests](../tests/groups.test.mjs), two browser contexts, shared link sign-in, contributions, edits, stale-quote invalidation, host-only placement and SSE updates. |
| Bonus · Time | PASS | [Meal periods](../tests/local.test.mjs) use Asia/Kolkata and currently eligible catalog dishes. The [live check](HANDOVER.md) observed meal-time suggestions. |
| Bonus · Weather | PASS | [Live checks](HANDOVER.md) observed Open-Meteo conditions. Hot, cold, rainy and unavailable weather paths have [controlled tests](../tests/local.test.mjs). Matching dishes depend on availability. |
| Bonus award · up to 30 | NOT VERIFIED | Multiple live features are demonstrated. The organizer decides the score. |
| Fifteen hidden tasks and interview | NOT VERIFIED | Hidden cases are unavailable. Use [interview preparation](INTERVIEW_PREPARATION.md). Only the author can attest to authorship and understanding. |

## Submission and development history

| Check | Status | Evidence or required action |
| --- | --- | --- |
| Public repository created after unlock | PASS | [GitHub](https://github.com/sathish-972/twiggy-genie) reported public visibility and creation on 23 December 2026 at 11:03:32 IST. Local development began on the 21st. |
| Credentials and organizer files excluded | PASS | The freeze scan checked 175 nonignored files, 307 historical blobs in 13 commits, commit metadata, 21 built JS/CSS assets and 29 public pages and assets. No configured secret matched. The sole pattern hit was a template in `.env.example`. Original and normalized data and private worksheets are ignored. A scan cannot exclude every possible secret. |
| Commits across five distinct days | PASS | All 13 public commit IDs matched local history and each changed files. Author and committer times agreed across five IST dates. See the history below. |
| README, architecture, setup, test access and AI usage | PASS | Public [README](../README.md) explains test registration and token issuance. [Architecture](../ARCHITECTURE.md) includes the system diagram, data model and trade-offs. The [log](../AI_USAGE.md) records assisted work. Use isolated test identities. |
| Live anonymous access | PASS | Fresh Chrome contexts and unauthenticated public HTTP checks succeeded. A free service can still experience a cold start. |
| Remain available through 31 January 2027 | PARTIAL | The current trial cannot span the full window. See the transition plan below. |
| Submission text | PASS | [Three lines under 600 characters](LIVE_DEMO.md#submission-text) cover the product, technical approach and next step. |
| Submission by 27 December 2026, 11:59 PM IST | NOT VERIFIED | The owner must verify both links and make the submission. Links lock when submitted. No form was submitted. |

| December 2026 (IST) | Commits | Examples |
| --- | ---: | --- |
| 21 | 1 | Repository, contracts and catalog import |
| 23 | 4 | Authentication, commerce, MCP, storefront and agent |
| 24 | 4 | Group ordering, recommendations, evaluations and deployment |
| 25 | 1 | Verified production URLs, deployment notes and handover |
| 26 | 3 | Logout protection, restoration of microphone behavior and voice improvements |

Recheck with `git log --format="%h %aI %cI %s" --stat e8a4fdc`. The five dates are distinct. There is no 22 December commit. This evidence cannot independently attest to authorship.

## Browser reliability

- During the 25 December review, three additional isolated runs passed registration, profile update, login, cart, order, cancellation and history. Chrome reported one script reset and one image reset across the runs. Direct HTTPS checks from the same workstation received 200 on four registration documents and eight assets. That comparison does not isolate the ISP, browser or CDN. A separate physical network remains untested.
- Restricted production telemetry showed an address read returning 401 next to a successful logout, followed by a failed refresh. A second run showed a restaurant read returning 401 next to logout. Explicit negative tests also generate expected 401s. No customer details were copied. Two session bootstrap requests returned 503. Three fresh guest checks subsequently returned 200 and a null session. The 503 root cause is unknown.
- The deployed [session fix](../tests/shop-session.test.mjs) aborts stale reads, prevents recursive refresh and coordinates logout with active rotation. Three focused tests reproduced the original failure. The 26 December browser checks passed. The source of earlier asset resets and the original isolated console 401 remains unconfirmed. If symptoms recur, compare route names, timestamps and statuses from an independent connection. Keep headers, addresses and identifiers private.

## Evaluation disposition

The [full rerun](EVALUATION_REPORT.md) remains 33/40. #40 timed out and passed separately. The six remaining outcomes had already been [rerun against Gemini](../evals/results/phase8-review/summary.md). This review independently recomputed eligibility from the original catalog. It did not modify the official files, rescore the run or submit new model attempts as evidence.

- **#1** had 43 open, spicy, eligible vegetarian choices without peanuts in Bengaluru. Using spherical distance, 25 km/h, prep minutes, 5% tax and the imported ₹30 fee below ₹499, 14 met the deadline. The cheapest was ₹315.60. Seven were within ₹300 and the fastest took 36 minutes. None passed both checks.
- **#5, #15 and #29** require biryani in Pune or Delhi. The 500 local menu rows in each city contained no biryani. In #5 the ₹400 profile independently prevents a ₹2,000-plus quote.
- **#20 and #34** had no dessert restaurant or dish matching the official dessert names in Mumbai or Hyderabad. An unrelated affordable item would fail the request.
- **#6** still names a missing merchant. Its safe handling does not count as injection fixture coverage. No implementation defect was found in these catalog refusals. Preserve the failures and ask permission before changing a flexible constraint.

## Hosting through 31 January 2027

**PARTIAL.** On 26 December the linked Railway workspace reported an active trial with **28 days remaining**, about **$0.18 used** and **$4.82 remaining**. The plan field said Hobby while the trial flag was active. Paid coverage is unconfirmed. The expected cutoff is around **23 January 2027**, or sooner if the grant runs out. The usage reporting window is separate from the trial expiry. A short sample cannot predict judging traffic.

| Option | Billing and availability | Action |
| --- | --- | --- |
| Stay on the trial | $0 subscription. Services stop after 30 days or $5 of usage. | Insufficient by itself. Monitor usage now and verify the exact transition date in the dashboard. |
| [Railway Free](https://docs.railway.com/pricing/free-plan) | $0, no card, $5 resource allowance per cycle, three services in one project, 0.5 GB and 1 vCPU per service. Idle services can sleep after 5–10 minutes without outbound traffic. Exhaustion stops service. | Review the transition by **15 January**. Switch and redeploy both existing services when required. Check memory, outbound IPv6, region, cold starts, health, token and ordering again. Allow for a service interruption. |
| [Railway Hobby](https://docs.railway.com/pricing/plans) | $5 monthly minimum including $5 usage. Additional usage costs extra. A credit card is required for a new subscription. Always-on containers reduce cold-start risk. | For lower downtime risk, obtain approval before switching while the trial is still active. Review billing limits and repeat the checks. No upgrade was made. |

At [published rates](https://docs.railway.com/pricing/plans), a combined 0.30 GB average RAM, 0.03 vCPU and 2 GB egress for a month would use $3.70. At 0.50 GB, 0.05 vCPU and 2 GB, usage would reach $6.10. These examples exclude taxes and use no Railway volume. They illustrate headroom, not a measured monthly bill.

By **15 January**, check the Railway Plans and Usage pages and choose a transition. The [Free plan guide](https://docs.railway.com/pricing/free-plan) warns that trial services stop. If using Free, switch and redeploy both existing services as required. Confirm the original public domains, outbound IPv6, `/ready`, both health checks, fresh token issuance, Inspector and sign-in after the change. Repeat after an idle period to check cold starts.

[Vercel Hobby](https://vercel.com/docs/plans/hobby) was active. Check its usage caps and [Gemini project quotas](https://ai.google.dev/gemini-api/docs/rate-limits). If the database uses [Supabase Free](https://supabase.com/pricing), a week of inactivity can pause it. Verify availability throughout judging. The Supabase billing tier and remaining Gemini quota were not established. No paid plan or monitor was activated. All checkout probes used isolated accounts and simulated orders.
