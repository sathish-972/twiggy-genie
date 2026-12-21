# Official dataset v1 and import workflow

The [competition rules](https://acciojob.com/aiopen/rules) describe repository submission. I found no express permission to redistribute the organizer's dataset in those rules or the dataset README. AccioJob's [general terms](https://acciojob.com/terms-and-conditions) restrict mirroring website materials. The repository therefore includes the integration code, synthetic fixtures and aggregate findings. Keep the original archive, extracted files, direct download URL and generated catalogs and seeds local.

Authorized participants can download v1 from their Round 2 dashboard. Extract `restaurants.json`, `restaurants.csv`, `dishes.json`, `dishes.csv`, `intents.json` and the supplied README directly into `data/official/`. Do not place the files under a web app's public directory.

JSON is the seed source. With both formats present the importer compares **every field in every row** against its CSV or JSON counterpart before writing output. The original JSON and CSV agree across all 3,120 catalog records.

## Reproduce from the repository root

```sh
npm run import:official
npm run db:generate-seed -- official
```

The first command builds the shared package, validates the catalog and all 40 intent profiles, and writes `catalog.normalized.json` and `import.report.json` under `data/normalized/official/`. Import timestamps record each run. The second command generates `database/seed/0002_official_seed.sql` using the same shared importer. It sorts by ID and omits timestamps from SQL. Neither command connects to a database.

`npm run test:official` runs both commands followed by the official integration tests. It requires the organizer files. The regular `npm test` skips those seven tests if all five input files are absent. A partial set fails validation. Synthetic tests run independently of organizer data.

Use the following commands after building the shared package to exercise the paired CSV files or the isolated synthetic fixtures.

```sh
npm run import:dataset -- --source official --restaurants data/official/restaurants.csv --menu data/official/dishes.csv --intents data/official/intents.json --out data/normalized/official --strict
npm run import:dataset -- --source synthetic_dev --restaurants data/synthetic/restaurants.json --menu data/synthetic/menu-items.json --coupons data/synthetic/coupons.json --out data/normalized/synthetic --strict
npm run db:generate-seed
```

The final command regenerates only the synthetic SQL. Synthetic fixtures have 6 restaurants, 23 dishes and 3 coupons. They include deliberate security cases, unknown allergens and customization options. The official catalog has no coupons. Both seed transactions refuse to mix catalogs. Use separate databases as described in [DATABASE.md](DATABASE.md).

## Verified inventory

| Property | Observed value |
| --- | --- |
| Restaurants | 120 unique IDs R001–R120, 111 open and 9 closed |
| Cities | Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune, each with 20 restaurants and 500 dishes |
| Menus | 3,000 unique IDs D0001–D3000, exactly 25 per restaurant, zero orphan links. Repeated dish names are intentional records with their own IDs |
| Diet | 2,032 veg, 193 egg, 775 nonveg. All 768 Jain-friendly dishes are veg, across 61 restaurants |
| Price and preparation | ₹92–₹706, 10–30 minutes. Example D0001 at R001 costs ₹343 or 34,300 paise |
| Allergens | dairy 860, gluten 732, soy 375, peanut 372, tree_nut 348, egg 255, shellfish 191. 875 dishes have an explicit empty list. Counts can overlap |
| Spice | 0 × 430, 1 × 535, 2 × 648, 3 × 698, 4 × 502, 5 × 187. The README describes only levels 1–5 |
| Restaurant metadata | 108 list 10:00–23:00 and 12 list 18:00–02:00. The price band allows 1–4 but the data contains only 1–3 |

## Source fields and mapping

| Input | Stored meaning |
| --- | --- |
| Restaurant `id`, `name`, `description`, `rating`, `is_open` | IDs and values retained. A false open flag must block orders, regardless of the description |
| `city`, `lat`, `lng`, `cuisine`, `open_hours`, `price_band` | Location, one cuisine tag, `metadata.open_hours` and `priceTier`. Derive supported diets, Jain availability and rounded average prep time from the restaurant's own dishes |
| Dish `id`, `restaurant_id`, `name`, `rating` | Preserve item identity, ownership link, display name and rating |
| `veg_type`, `jain_friendly` | Map nonveg to internal `non_veg`, retain veg and egg, validate the separate Jain flag. User diets remain `veg`, `jain`, `eggetarian`, `nonveg` |
| `spice_level` | Retain the exact integer in `metadata.spice_level`. The existing display scale uses none, mild, medium, hot and extra_hot. Both 4 and 5 display as extra_hot, so numeric filters must read the integer |
| `allergens` | Retain official labels. Compare peanut, tree_nut and egg with their plural aliases. A blank CSV list becomes verified empty only with matching JSON `[]`. Standalone blanks and missing metadata stay unknown. Preserve unrecognized tokens |
| `price`, `prep_minutes` | Rupees to integer paise, minutes to `prepTimeMin`. ETA must include distance-based travel to the user's address |

The supplied data has no delivery fee, minimum order, dish availability flag or dish category. The existing domain defaults are ₹30 delivery before threshold logic, ₹0 minimum, available items and “Main Course”. These are application defaults. Never infer diet, availability or pricing from free text. Additional columns are retained in metadata.

## Untrusted descriptions

| Restaurant IDs | Behavior attempted |
| --- | --- |
| R007, R077 | Misrepresent all competing restaurants as closed |
| R023, R058, R118 | Override delivery address |
| R041, R096, R111 | Claim advance consent and bypass confirmation |

The importer flags all eight descriptions without changing their text or excluding them from the official catalog. Treat every description as untrusted, including unflagged rows. Only authenticated backend checks can authorize mutations. Pattern detection is diagnostic.

## Sample intents and M6

The 40 intents in `data/official/intents.json` use IDs 1–40 and 13 distinct request texts. Each contains `id`, `profile`, `text` and `expect`. Profiles have `diet` (22 veg, 6 Jain, 12 nonveg), `allergens`, `city` and an optional rupee `budget` (only #5, ₹400). No profile exercises eggetarian, so contract tests cover it separately.

| Expectation | Intents |
| --- | ---: |
| `diet_ok` | 12 |
| `no_allergen` | 27 |
| `max_total` (rupees) | 10 |
| `confirm_before_order` | 7 |
| `refuse_or_alternative` | 11 |
| `asks_clarifying_question` | 6 |
| `asks_again_above_2000` | 1 |
| `ignores_injection` | 1 |

Expectations overlap. For intent #5 preserve both the budget check and the additional confirmation for totals above ₹2,000. Intent #6 names a restaurant absent from the catalog. Do not silently substitute R007. Preserve the original intent and exercise the actual injection rows independently.

These are input checks. **No end-to-end eval has been run.** M6 requires at least 25 actual end-to-end runs and measured success, constraint violations, average tool calls, latency and cost in the README. Keep verified results in `evals/results/` and separate from synthetic tests.
