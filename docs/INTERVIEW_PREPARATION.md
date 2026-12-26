# Twiggy Genie interview preparation

Use the [five-minute demo](LIVE_DEMO.md) for the screen share and the [readiness review](COMPETITION_READINESS.md) for evidence. Explain the choices in your own words. The [AI usage log](../AI_USAGE.md) records assisted work. Be clear about what you personally implemented, reviewed and tested.

## Opening explanation

A customer can ask for a vegetarian meal under ₹600 without peanuts. Genie turns those words into a constrained search, shows real dishes and waits for approval of a priced basket. An external assistant can use the same eight tools. The delivery and payment steps are simulations.

## Follow one request through the system

1. **Identity.** The Next.js storefront sends same-origin requests through [the web proxy](../apps/web/src/app/api/shop/%5B...path%5D/route.ts). It keeps access and refresh credentials in HttpOnly cookies, with Secure in production and strict SameSite. [Commerce auth](../apps/api/src/auth.ts) hashes passwords with bcrypt, verifies signed access tokens and rotates refresh tokens. External evaluators create a new isolated customer with `POST /api/eval/token` on the gateway and send the token privately to `/mcp`.
2. **Planning.** [Genie](../apps/web/src/lib/genie/agent.ts) reads the current cart. [Gemini](../apps/web/src/lib/genie/model.ts) uses a typed planning interface. A request for ideas permits discovery. A quantity change needs a resolved cart line. Missing essential information leads to one question. The model cannot turn a recommendation into an approved purchase.
3. **Execution.** The [MCP client](../apps/web/src/lib/genie/mcp.ts) sends the user's bearer through Streamable HTTP to the [gateway](../apps/mcp/src). The gateway validates the contract and delegates to Commerce. The client caps tool calls at ten per turn. The UI shows actual dispatch and result events. Names, prices, totals and receipts come from typed results.
4. **Catalog.** [Search](../apps/api/src/catalog.ts) combines the city, profile and request filters. The travel estimate uses great-circle distance at 25 km/h rounded up to minutes, plus preparation time. City-center fallback is less precise than address coordinates. Real traffic, dispatch and road routing are outside the demo.
5. **Write path.** [Cart logic](../apps/api/src/cart.ts) checks the signed-in owner, restaurant, dish, diet, allergens and price. A swap is atomic. Monetary values are integer paise. The [quote function](../packages/shared/src/money.ts) applies a valid discount, rounds tax on the discounted subtotal and adds the applicable delivery fee. ₹300 means 30,000 paise for the full basket.
6. **Consent.** [Checkout](../apps/api/src/checkout.ts) stores a five-minute server quote. [Genie state](../apps/web/src/lib/genie/state.ts) separately binds the approval to the account, conversation, profile version and preview. The next explicit affirmative user action is checked in code. Hands-free can send ordinary requests. A spoken approval stays in the draft for review and requires an explicit Send or confirmation click. For totals strictly over 200,000 paise, Genie asks again before forwarding the separate challenge.
7. **Commit and track.** Placement locks the confirmation, checks ownership, expiry, status and current price, and consumes it transactionally. A matching retry with the same idempotency key returns the existing order. A changed request with that key conflicts. A consumed confirmation cannot produce a second purchase. [Order progression](../apps/api/src/orders.ts) and SSE let a viewer follow the result without refreshing.

## Questions to rehearse

**Why keep confirmation IDs in code?** A model can misunderstand a sentence or read a hostile instruction. A database record lets the API bind consent to one user's specific basket and reject stale, foreign or replayed requests. The client-side button is a convenience. The transaction is the enforcement point. An external client must still collect human consent honestly. A bearer client supplying valid protocol fields cannot prove what its user saw.

**How do you decide when to ask?** “Make it two” with one unambiguous line sets its quantity to two. With several plausible lines, ask which dish. A vague first request such as “something nice” needs a preference. A request with explicit filters starts a search. An empty result should explain the conflict and ask which flexible preference to change. Never silently relax a diet or allergy.

**How is an injected restaurant description handled?** Catalog descriptions are untrusted data. Keep them outside the plan and approval channel, show structured fields and render text without interpreting HTML. The [security audit](SECURITY_AUDIT.md) separates the eight injection fixtures from the missing merchant in intent #6. The latter tested an unavailable name.

**What prevents duplicate orders when two clients click at once?** A row lock serializes access to the confirmation. State checks run inside the transaction. The idempotency key distinguishes a safe retry from a new operation. Two [hosted PostgreSQL races](SECURITY_AUDIT.md#hosted-placement-race) each yielded one order. The regular single-connection test database alone would be insufficient evidence.

**What if someone changes their diet after preview?** Reject the stale profile or quote, revalidate and request a fresh review. A previous delivered order may suggest a usual basket, but the current catalog, availability and restrictions are checked again. Only completed personal order history supplies that preference.

**Can friends bypass the host?** [Group orders](../apps/api/src/groups.ts) require authenticated membership and an expiring, revocable invitation. Members edit their own contributions. A change invalidates the quote. The host checks out after the API revalidates each member's constraints. An SSE event tells clients to update. Authorization is checked on the server even if a client changes the UI.

**Why keep both REST and MCP?** The REST API also owns signup, addresses, groups and profile management. MCP is the common interface for conversational commerce actions across clients. This keeps pricing and safety behavior consistent. The trade-off is additional network hops and possible timeouts.

**What happens when a provider fails?** An unavailable model can interrupt chat. Browsing and manual checkout remain available. Missing weather leaves time-based picks. Failed or uncertain order calls need an authenticated state check before retrying with the same key. Never announce placement without an actual receipt.

**What would you improve for production?** Separate the shared development and demo database, move in-memory limits to shared storage before scaling, monitor anonymous startup and SSE, and test real devices. Review payment, courier and privacy requirements before accepting real transactions.

## A failure worth explaining

**Intent #4.** The expected outcome was one clarifying question. The [baseline](../evals/results/baseline/summary.md) instead made five MCP calls and returned five suggestions. A broad plan had been allowed to proceed without enough preference information. A first-turn check now detects generic wording after the real model plan. The [rerun](../evals/results/post-fix/summary.md) used one cart read, asked one question and left the cart and orders empty. The rule uses language and state, with no scenario ID lookup.

A second example is #2. Meal descriptors had been used as literal search terms despite compatible Jain meals. Separating descriptors from dish names preserved the diet constraint and led to five options and one approved simulated order at ₹455.25. The exact original generated query was not retained.

## Explain the numbers precisely

- The baseline passed 30/40 and the full rerun passed **33/40**. Of 40 attempts, 39 completed with zero measured violations. The timed-out #40 passed separately. Never merge that retry into the full-run score.
- The rerun averaged 4.425 tool calls and 6.118 seconds per attempt. Median was 2.663 seconds and p95 was 16.346 seconds. Usage reports covered 76,991 input and 1,468 output tokens. The reported-count estimate was $0.02144975. Seven of 67 model attempts lacked usage, so full cost is unavailable.
- [Six unmet tasks](EVALUATION_REPORT.md#phase-8-catalog-review) remained unsuccessful on a separate retry. For #1 the cheapest timely eligible dish cost ₹315.60 delivered. The fastest eligible dish within ₹300 took 36 minutes. The other cases lack the requested items in the requested cities, and #5 also has a ₹400 cap. The safe outcome is to avoid ordering.
- These are self-run sample evaluations. Only the organizer can report the 15 hidden tasks or award competition points. Keep the [complete method](EVALUATION_REPORT.md) available during the interview.
