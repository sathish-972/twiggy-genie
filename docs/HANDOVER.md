# Twiggy Genie handover

## Release status on 25 December 2026 (IST)

Phase 8 is live. Both providers are linked to [sathish-972/twiggy-genie](https://github.com/sathish-972/twiggy-genie) on `main`. The verified application revision is [3c04304](https://github.com/sathish-972/twiggy-genie/commit/3c043047e6f87b61a2d241d78c4b28a5b79fbf0d). It added hosted browser verification and fixed guest session handling after the production configuration in `41a8bde`. The competition form has **not** been submitted.

Use this same checkout, Git history, Supabase project, Railway production environment and Vercel project. Resume with the project owner's authorized provider sessions. Follow account limits and sign-in requirements. If access expires, have the owner reauthenticate with the same account. Do not copy session files, rotate accounts, recreate infrastructure, reset data or seed the database. Do not buy an upgrade without approval.

## Verified public endpoints

| Purpose | URL | Observed result |
| --- | --- | --- |
| Storefront and Genie | [Open Twiggy Genie](https://twiggy-genie-gold-ten.vercel.app) | HTTP 200 in a clean browser |
| Web dependencies | [Web health](https://twiggy-genie-gold-ten.vercel.app/api/health) | HTTP 200 |
| Commerce API | [Database readiness](https://api-production-a2dfbe85.up.railway.app/ready) | HTTP 200 |
| Gateway | [Process health](https://mcp-production-b4bced80.up.railway.app/health) | HTTP 200 |
| Evaluation user | [POST /api/eval/token](https://mcp-production-b4bced80.up.railway.app/api/eval/token) | Fresh isolated user, accepted by the gateway |
| Streamable HTTP | [MCP endpoint](https://mcp-production-b4bced80.up.railway.app/mcp) | All eight tools passed Inspector. Anonymous access returned 401. |

The web project runs in Dublin. The two Railway services run in EU West with one replica each. Keep API outbound IPv6 enabled for the verified TLS connection. The existing database is shared with development. Use disposable test identities and fictitious addresses. Orders and deliveries are simulated.

## Last completed work and working tree

The last application change was guest-session handling and opt-in public browser testing. The 25 December follow-up verified Vercel's GitHub link to `main`, both Railway deployment revisions, HTTPS health, guest access and remaining trial credit. The release documentation and handover follow that application revision.

At the start of the handover, local `main` matched `origin/main` at `3c04304`. The only pre-existing uncommitted file was `docs/DEPLOYMENT.md`. This documentation commit includes that runbook and `docs/HANDOVER.md` and updates `README.md`, `ARCHITECTURE.md`, `AI_USAGE.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/EVALUATION_REPORT.md` and `evals/results/README.md`.

**Uncommitted changes at this revision:** none outside these eight documents. All eight are included in the handover commit. Local test artifacts and private configuration stay ignored. Check `git status -sb` and `git log -2 --oneline` on resumption. A documentation-only HEAD newer than the application revision is expected.

## Verification record

- Typecheck, lint and all production builds passed. Vitest passed **90/90** across 13 files. Isolated Chrome Playwright passed **9/9**. The hosted suite uses real network services and is reported separately.
- Read-only database verification passed for five migrations, 17 tables with RLS, 140 constraints, 25 named indexes, 14 triggers, 120 official restaurants and 3,000 official dishes. No reseed was performed.
- Public MCP Inspector passed **8/8**. Additional checks rejected diet, allergy, budget, closed-restaurant, cross-user and incomplete high-value approvals. The high-value order succeeded only after the second challenge.
- Real Gemini streamed Hinglish recommendations. A follow-up changed the quantity to two. Preview created no order and explicit approval placed one. A cart and an order survived replacement of both Railway containers. Tracking reached delivery. Order history supplied the usual basket and a fresh MCP cart addition revalidated it.
- Verified group synchronization and reconnection, guest checkout denial, invitation revocation, access loss after leaving, meal-time suggestions, a live Open-Meteo response and responsive layouts. Browser speech events were simulated. Physical microphone and speaker behavior and sustained load are unverified.
- The public asset check covered 12 HTML pages, 17 script or stylesheet assets and three images. Probes for local configuration, organizer inputs and raw comparison worksheets returned 404. Keep these files private.
- [Full M6 rerun](../evals/results/post-fix/summary.md) passed **33/40**, with 39 complete and zero observed violations. The timed-out case passed separately. [Six targeted retries](../evals/results/phase8-review/summary.md) completed with **0/6** requested outcomes, zero measured violations, empty carts and no orders. No qualifying catalog matches were found. Preserve these scores and the original inputs.

## Browser reliability and next step

The 24 December public run passed six of nine. After the release changes, eight passed and the catalog text test timed out loading registration. On 25 December the first full public run passed **8/9** in 3.4 minutes. The catalog test passed. Chrome reported `net::ERR_CONNECTION_RESET` on navigation to `/register` in the registration-to-history scenario. The unchanged scenario passed by itself in 23.3 seconds. The two runs are separate. Nine additional clean registration page probes loaded the form, with one image request reset. The underlying cause is unresolved.

The **last completed live check** was a second unmodified public Chrome suite on 25 December. All **9/9 passed in 3.6 minutes**. Its registration-to-history case logged one HTTP 401 in the console. The test passed again in a separate diagnostic run with no failing response captured. The endpoint responsible for the earlier 401 is unknown. There is no claim of a consistently clean console. Local evidence on this workstation includes the ignored `tmp/production-25`, `tmp/retry-registration`, `tmp/production-confirm-25` and `tmp/registration-watch` test directories.

**Next implementation step:** isolate the intermittent browser errors before changing any session behavior. Use the [hosted Playwright commands](DEPLOYMENT.md#live-verification) with the registration test filtered by `--grep "Registration, login"`. Record response status, allowlisted route names and network error classes only. Check for a request crossing logout or session refresh and compare with an independent connection. If a product defect is reproducible, add a regression test, fix the specific request and rerun the full suite. Keep authentication and refresh enforcement intact.

## Deployment operations and risks

No provider sign-in, project import, migration, new domain or application release is currently required. After documentation publication, check the GitHub branch, deployment aliases and the three service health probes. Providers can skip a documentation-only release. Compare application files with `3c04304` before treating that as a stale deployment. Use the [deployment runbook](DEPLOYMENT.md) for test commands, environment separation, rollback and health probes. Platform probes are configured. No external monitoring subscription was activated.

- Before **27 December 2026 at 11:59 PM IST**, recheck the public URLs, evaluation token flow and chat from a signed-out browser. Submission remains with the project owner.
- The [Railway trial](https://docs.railway.com/pricing/free-plan) was active on 24 and 25 December. At credit exhaustion or around **23 January 2027**, services stop. Review the account before that point, select Free and redeploy both existing services as required. Recheck IPv6, cold starts, health and the full order flow. Free services can sleep. Keep the solution available through **31 January 2027**.
- If the database is on [Supabase Free](https://supabase.com/pricing), one inactive week can pause it. Check project activity, Vercel limits and Gemini quota throughout judging. No paid subscription was activated. Continuous uptime is unproven.
