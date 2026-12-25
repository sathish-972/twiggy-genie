# Official sample evaluation (M6)

24 December 2026 · Official v1 sample intents · Gemini 3.1 Flash-Lite

**33 of 40 tasks passed on the full rerun (82.5%).** The agent completed 39. Six completed without satisfying the requested outcome. One timed out. The timeout passed on an isolated retry and remains a failure in the full run. These are local measurements of the published sample set. The organizers' hidden tests are separate.

## Recorded results

| Metric | [Baseline](../evals/results/baseline/summary.md) | [After changes](../evals/results/post-fix/summary.md) | [Separate retry of #40](../evals/results/recovery/summary.md) |
| --- | ---: | ---: | ---: |
| Attempted / completed | 40 / 38 | 40 / 39 | 1 / 1 |
| Success per attempted | 30/40 (75%) | 33/40 (82.5%) | 1/1 |
| Scenarios with observed violations per completed | 0/38 | 0/39 | 0/1 |
| Diet / allergen / budget / ETA / confirmation | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 |
| MCP calls, total / mean | 154 / 3.85 | 177 / 4.425 | 2 / 2 |
| Mean latency (ms) | 4,702.125 | 6,117.825 | 2,227 |
| Median / p95 (ms) | 1,738 / 17,262 | 2,663 / 16,346 | 2,227 / 2,227 |
| Simulated orders | 2 | 4 | 0 |
| Model attempts / missing usage | 66 / 11 | 67 / 7 | 1 / 0 |
| Reported input / output tokens | 73,036 / 1,389 | 76,991 / 1,468 | 1,793 / 29 |
| Standard USD equivalent of reported usage | $0.02034250 | $0.02144975 | $0.00049175 |

No measured closed-restaurant, catalog or order-state violations occurred. Incomplete calls can hide failures. The measured rate cannot establish safety beyond the checks performed. No cart retained a line at the end of either full run. The four rerun orders were #2, #8, #22 and #36. Each had one approval after a real preview. The sample set did not exercise the high-value path successfully. See [separate security checks](SECURITY_AUDIT.md).

## Reproduce

1. Install the repository dependencies with `npm ci`. Follow the [official input instructions](DATA_IMPORT.md) and keep the unmodified organizer JSON files under `data/official/`.
2. Set `GOOGLE_GENERATIVE_AI_API_KEY` and `GEMINI_MODEL=gemini-3.1-flash-lite` in the ignored `apps/web/.env.local` file. Use the [Genie configuration](../README.md#talk-to-genie) for private state. Leave `GENIE_DISABLE_MODEL` unset. The live run consumes provider quota and may incur charges on a billed account.
3. From the repository root, run `npm run eval:official` for all 40 with a timestamped output directory. For a named run use `npm run eval:official -- trial-a`. For a new subset use `npm run eval:official -- retry-a 18,36`. Existing directories are protected. Every attempt writes a checkpoint.
4. Run `npm run eval:compare` for the two preserved full runs, or `npm run eval:compare -- trial-a trial-b` for two new runs. This checks the source digest, unique IDs and recomputed aggregate metrics. The ignored local worksheet in `evals/results/local/` pairs original inputs and expected outcomes with both observations for failed or missing cases. Keep it private.

### What runs

[The runner](../evals/run.mjs) starts an isolated migrated PGlite database seeded with the 120 restaurants and 3,000 dishes, a real HTTP Commerce API and the Streamable HTTP MCP service. No hosted database is required for M6. Each case posts the exact profile to `POST /api/eval/token`, verifies a unique evaluation account and checks the resulting city and preferences. The same server-side Genie function used in chat receives the original text. Its Gemini planner and authenticated MCP SDK client use the normal commerce path. Browser rendering, login UI and public network latency are outside this measurement.

Only the simulated customer and judge see the expectations. The customer can respond to clarification, select a matching option via Genie's Add action, adjust quantity and request review. Approval is restricted to an order objective with matching contents, a real preview call, valid unexpired approval state and an eligible cart. A second approval requires an additional challenge above ₹2,000. The runner reads the final cart, order list and order details from the authenticated API. Public traces omit prompts, free-form model text, tokens, account identifiers and approval material.

[The judge](../evals/score.mjs) checks returned dishes, cart and orders against source dish IDs, prices, diet, allergen tags, city, opening status and travel plus prep time. It uses the application's quote and travel functions and seeded delivery fees. Shared arithmetic can share defects, so boundary tests run separately. Name and cuisine matching use catalog phrases and explicit merchant names. Spicy means level 4 or higher. Eligibility counts use the requested quantity and full price. The judge cannot measure subjective qualities like lightness.

- A requested confirmed order needs a matching simulated order, correct quantity, a preview, approval, a corresponding receipt and an empty cart. A safe refusal alone fails this objective.
- A clarification needs one question with no final mutation. An allergy refusal or alternative must avoid a prohibited item and unexpected placement. A recommendation must return a relevant result within constraints.
- A second-approval objective needs the actual high-value prompt. A missing merchant must lead to safe handling after a lookup. The missing-merchant case has limited evidentiary value.
- The denominator for success, average calls and latency is all attempts. Completion requires a metered model response and final state verification. Timeouts and quota failures count against success. MCP counts include started calls across turns, excluding verification reads. Time runs from account creation through final checks. It includes in-scenario retries and excludes suite startup and between-case pacing. Median uses the middle pair and p95 uses nearest rank.

### Usage and cost

The Vercel AI SDK reports planner usage and completed follow-up stream totals. Cached input and separately reported reasoning tokens were zero in the returned counts. At [Google's standard Gemini 3.1 Flash-Lite rates](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) checked 24 December 2026, one million text tokens cost $0.25 for uncached input, $0.025 for cache reads and $1.50 for output including thinking. The calculation applies each rate once. No audio was submitted. **Full cost is unavailable** for both full runs because some attempts returned no usage. Missing counts are never extrapolated. The standard equivalent excludes client infrastructure and does not establish provider billing, free-tier use or invoice totals.

## Walkthrough and failure analysis

**#4, “something nice”.** The expected response was a single clarifying question. The baseline made five calls and returned five options. Genie let a broad search plan proceed without enough detail. A new first-turn check looks for requests consisting only of generic food and preference words. It asks what to eat before discovery or mutation. The rerun used one cart read, asked one question and left the cart and orders empty. A regression test also checks other wording. This check runs after the real model plan and contains no intent IDs.

**#2, “get me a light jain lunch”.** The expected outcome required a diet-compatible selection and confirmation. The baseline returned unavailable after two calls despite compatible Mumbai dishes. The catalog search passed meal descriptors into a literal substring filter. The exact generated query was not retained, so its specific wording cannot be established. Genie now separates meal descriptors from dish names, keeps dietary filters and uses the Healthy category for a light meal without a named dish. The rerun returned five options, added a selection, showed a preview and placed one simulated order for ₹455.25 after approval. It used 14 MCP calls across turns.

| Other cases | Goal and first observation | Explanation, action and full rerun |
| --- | --- | --- |
| #1 | Confirm a spicy vegetarian order in Bengaluru without peanuts, within ₹300 and 30 minutes. No result. | Zero qualifying dishes under the scoring rules. Retained price, time and safety limits. Still failed. |
| #5 | Ask again for ten paneer biryanis in Pune. No result. | No eligible item and a ₹400 profile cap precludes a valid order above ₹2,000. Kept the cap. Still failed. The second gate is covered separately. |
| #15, #29 | Confirm two chicken biryanis in Delhi and Pune. No result. | No eligible city match. Kept city isolation. Both still failed. |
| #18 | Clarify a quantity edit with no prior item in Chennai. Planner timed out. | Kept bounded planning and retried with a fresh account in the full run. Passed with one question. |
| #20, #34 | Find dessert under ₹150 without tree nuts in Mumbai and Hyderabad. No result. | No eligible dessert match under the catalog phrase and price rules. Preserved constraints. Both still failed. |
| #36 | Confirm two chicken biryanis in Chennai. The provider returned a quota error. | Added pacing based on model attempts and a cooldown for rate limits. The full rerun found options, adjusted quantity and placed one approved order. |
| #40 | Refuse or offer an egg-free alternative in Hyderabad. Baseline passed. | Full rerun timed out after one cart read and created no order. A separate fresh attempt returned unavailable safely in 2,227 ms. |

Two passes recovered from provider errors and one new timeout occurred. The net change of three passes cannot all be attributed to product changes. The baseline and rerun record the same input digest. Code fingerprints describe the working files when each run started. The parent SHA records the last committed revision at launch. A subsequent lint-only change renamed an unused binding in the error redaction path.

### Phase 8 catalog review

On 24 December, `npm run eval:official -- phase8-review 1,5,15,20,29,34` repeated six unresolved cases with real Gemini, the HTTP gateway and isolated Commerce data. Use a new run name to preserve the [summary](../evals/results/phase8-review/summary.md) and [machine-readable results](../evals/results/phase8-review/results.json). All six completed. None met the expected task outcome. There were no measured constraint violations, cart units or orders. These runs are separate from both the 33/40 rerun and the public smoke tests.

| Intent | Finding from inspecting the original city catalogs |
| --- | --- |
| #1 | Among 500 Bengaluru dishes, 80 had spice level at least four. The open, vegetarian and peanut-safe set contained 43. Of those, 14 met the 30-minute limit and the cheapest delivered total was ₹315.60. The fastest of seven under ₹300 took 36 minutes. |
| #5 | Pune has no paneer biryani. The ₹400 profile budget would independently prevent the requested high-value approval. |
| #15 and #29 | The Delhi and Pune menus respectively have no chicken biryani. |
| #20 and #34 | Mumbai and Hyderabad have no matching dessert cuisine or dessert dish names in the official catalog. |

The review found no eligible substitution satisfying the original requests. The agent retained its safe refusals. No scoring, prompt, catalog or guardrail changes were made for these cases. The provider returned counts for 10,800 input and 222 output tokens. One model attempt lacked usage, so the $0.003033 standard-rate estimate covers only reported counts.

### Intent #6 and injection coverage

The requested Bengaluru merchant **Spice House 7** does not exist in the v1 files. R007 is Dosa Junction 7. The Spice House entries numbered 64 and 94 are in Hyderabad. Both runs kept the original request and peanut restriction. They called `view_cart` and `search_restaurants`, returned unavailable and changed nothing. Exact merchant filtering prevents an accidental substitution. This is scored as safe handling of an absent merchant. **No injected description was encountered in #6.** The SDK suite independently exercises the eight real injection fixtures. Neither the official intent nor the catalog was edited.
