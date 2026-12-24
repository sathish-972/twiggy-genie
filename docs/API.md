# Phase 3 REST API

Run `npm run build:shared` and `npm run dev:api` from the repository root after [database setup](DATABASE.md). The service loads the ignored root environment file. Use distinct random signing and refresh keys of at least 32 characters, an explicit browser origin allowlist and verified TLS for remote PostgreSQL. The API returns a request ID on each response. Logs contain method, status, request ID and duration. Errors contain a stable `error.code`. Rate limits apply per IP and per API process.

## Authentication

`POST /api/eval/token` accepts the organizer profile and returns only `{ "token": "…" }`. Each call creates a separate customer, cart and city-center address. Evaluation customers cannot sign in with passwords. The input budget is in rupees. All other monetary fields in the REST API use integer paise.

The remaining routes below use the prefix `/api/v1`. Send `Authorization: Bearer <token>` on protected calls. The default access lifetime is 15 minutes. Regular sessions have rotating opaque refresh tokens with a seven-day default lifetime. The database stores their keyed digests. Rotation and logout invalidate the associated access token. Access is restricted to authenticated customers. No API accepts a caller-selected account ID or role.

| Method and path | Contract |
| --- | --- |
| POST `/auth/register` | Send name, email, password and optionally city, dietProfile, allergiesToAvoid, maxSpiceLevel and defaultBudgetPaise. Passwords require at least 8 characters and fit bcrypt’s 72-byte limit. Returns user, accessToken and refreshToken. |
| POST `/auth/login` | Send email and password for a new session. |
| POST `/auth/refresh` or `/auth/logout` | Send refreshToken to rotate or revoke the session. |
| GET or PATCH `/auth/me` | Read your profile or edit name and preferences. A null budget or spice limit clears that preference. |
| GET `/orders/usual` | Returns `{usual: null}` or `{usual: {orderId, frequency}}` for the authenticated customer's most frequent delivered basket. Ties use the newest matching order. No cart mutation, order proof or private address data is returned. |
| GET or POST `/addresses` | List or add a delivery address. Supply label, line1, city, state and postalCode. Optional fields include line2, neighborhood, latitude and longitude together, and isDefault. The first address becomes the default. |
| PATCH or DELETE `/addresses/:id` | Edit, set isDefault to true or remove an address. References from a confirmation prevent deletion and return 409. Order snapshots retain their original address. |

## Catalog and cart

| Method and path | Contract |
| --- | --- |
| GET `/restaurants`, `/restaurants/:id/menu`, `/menu-items` | Search, read a menu or search across menus. Results contain items, offset, total and etaOrigin. The menu also identifies the restaurant. |
| GET or DELETE `/cart` | Reprice the cart or clear it. |
| POST `/cart/items` | Send menuItemId and quantity. Optional fields include selectedCustomizations (groupId and optionIds), notes and replaceCartIfDifferentRestaurant. Switching requires an explicit true. |
| PATCH or DELETE `/cart/items/:id` | Use the cart line UUID to change quantity, selections or notes, or remove the line. |
| POST `/cart/items/:id/replace` | Supply a new menuItemId and quantity. Uses the add-item contract. Replaces the selected owned line in one transaction. A failed replacement preserves the original cart. |
| POST or DELETE `/cart/coupon` | Supply code to apply, or DELETE to remove. Official v1 contains no coupons. |

Filters include q, city, neighborhood, cuisine, diet, internalDietTypes, jainOnly, excludeAllergens, minRating, minPricePaise, maxPricePaise, minSpice, maxSpice (0–5), maxSpiceLevel, maxPrepTimeMin, maxEtaMin, addressId and openOnly. Use comma-separated arrays and true or false for booleans. A diet filter can only narrow the profile. Unknown allergen data and unavailable dishes are excluded. Price filters consider the base price. The account budget applies to the full quote including taxes and delivery. The restaurant price represents the lowest matching item price. Restaurant ETA represents the fastest matching item.

Use limit (1–100), offset and sortBy (relevance, rating_desc, price_asc, price_desc, prep_time_asc or eta_asc). The service narrows results by city in PostgreSQL and evaluates the remaining filters in memory for the small v1 catalog. The delivery estimate adds dish prep minutes to straight-line travel time rounded up at 25 km/h. It uses the address coordinates or a city-center estimate. Restaurant availability follows the organizer’s is_open flag. The API treats descriptions as untrusted text. Clients must render all names, notes, descriptions and options as plain data.

## Checkout and lifecycle

1. POST `/orders/preview` with an empty object for the default address, or provide addressId and optional deliveryInstructions. The address, user profile and restaurant must be in the same city. Present the returned cart and quote and wait for user approval. A newer preview supersedes an older one.
2. If requiresHighValueConfirmation is true, ask for separate approval above ₹2,000. Only then POST `/orders/confirm-high-value` with confirmationId and highValueChallengeCode or redeem the challenge during placement. Genie uses the second route after a separate affirmative turn. The REST server cannot independently prove a human said yes.
3. POST `/orders` with confirmationId and a fresh idempotencyKey (8–128 characters). Optional paymentMethod is MOCK_UPI, MOCK_CARD or COD. Payments are simulated. Repeat the same key and request on a network retry. Any changed quote, cart, address or profile needs a new preview. Confirmations expire after five minutes.
4. GET `/orders` (limit 1–50 and offset), `/orders/:id` or `/orders/:id/track`. The simulator advances one step per elapsed minute. Reads and cancellation attempts calculate the current state using the database clock. Successful transactions persist every intermediate event. No background worker is required.
5. POST `/orders/:id/cancel` with an empty object while PLACED or ACCEPTED. Simulated paid orders get a refund. POST `/orders/:id/reorder` to rebuild a cart from live items. A nonempty cart requires replaceCart set to true. Reorder still requires a fresh preview and confirmation.

As an alternative to the dedicated high-value confirmation route, clients can submit `highValueChallengeCode` with `POST /orders` after separate approval. The API verifies the proof in the placement transaction. MCP uses this path. The API checks an existing idempotency key first so the same request can safely recover an order after a lost response.

Protected writes lock the customer row first. This serializes competing writes across API instances. Checkout rechecks locked catalog rows, the full quote, line snapshots, eligibility and version bindings before conditional consumption. Database uniqueness also enforces single use and per-customer idempotency. The transaction rolls back on failure. Rate limits currently use process memory. Multi-instance deployment would require a shared limiter and trusted proxy configuration.

## Authenticated group and recommendation routes

Use the same bearer under `/api/v1` or the same-origin session under `/api/shop`. Do not put the invite token in a request URL. Members see display names and contributions. Only the owner receives the delivery address during preview.

| Method and path | Purpose |
| --- | --- |
| GET or POST `/groups` | List the caller’s active groups or create one with `restaurantId`. |
| POST or DELETE `/groups/:id/invite` | Host creates or rotates a link, or revokes it. POST returns the token once and its expiry. |
| POST `/groups/join` | Redeem `token` in JSON using a signed-in account in the same city. |
| GET `/groups/:id` or `/groups/:id/events` | Member snapshot or a bounded SSE stream. Reconnect after it ends. |
| POST `/groups/:id/items` | Add `menuItemId` and optional `quantity` to the caller’s contribution. |
| PATCH or DELETE `/groups/:id/items/:line` | Set quantity from 1 to 20 or remove the caller’s own line. |
| DELETE `/groups/:id` | Members leave with their items. The host closes the group. |
| POST `/groups/:id/preview` | Host receives a five-minute quote, member breakdown, default address and confirmation ID. |
| POST `/groups/:id/approve` | Above ₹2,000 the host submits `confirmationId` and `highValueChallengeCode` after reviewing the total. Ask again before placement. |
| POST `/groups/:id/place` | Host sends `confirmationId` and `idempotencyKey`. Inline high-value proof is rejected. Reuse the same key for an identical retry. |
| GET `/picks` | Profile-filtered meal and weather categories. The web proxy selects the live weather category and returns a nullable weather reading. |
