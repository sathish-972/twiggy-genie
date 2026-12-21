# Twiggy Genie — Order food from any AI assistant over MCP

India AI Open · AI Engineer · Round 2 Build. This project checklist summarizes the requirements provided on 21 December 2026. Implementation status is tracked in [the plan](docs/IMPLEMENTATION_PLAN.md).

## Product

Users across six Indian cities should be able to combine food preferences, allergies, budget and delivery deadlines in one request through Genie or another MCP client. Three components support that workflow.

- The Twiggy Commerce API serves restaurants, menus, carts, orders and a status simulator. Seed it with a [local copy of the official dataset](docs/DATA_IMPORT.md).
- The remote MCP server uses Streamable HTTP with per-user authentication.
- Genie uses those same MCP tools in a web chat with streaming replies, visible tool calls and a live cart.

The stack is open. This project uses Next.js, Express, TypeScript, PostgreSQL, the official MCP SDK and Gemini through the Vercel AI SDK. Payments and courier dispatch are simulated.

## Automated test contract

`POST /api/eval/token` must create a **fresh user for each request**. A profile looks like this.

```json
{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}
```

The diet is exactly one of `veg`, `jain`, `eggetarian`, `nonveg`. The budget is in rupees. Most supplied intents omit the budget. Return `{"token":"..."}` for use as the user's bearer token at `/mcp`. Explain how to obtain a token in the README.

Keep the eight tool names exactly as written.

| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Discover restaurants using filters |
| `get_menu` | Read a menu by the original restaurant ID |
| `add_to_cart` | Add a dish by its original ID subject to guardrails |
| `view_cart` | Read only the caller's cart |
| `preview_order` | Show a preview and return a confirmation ID |
| `place_order` | Require the valid, unexpired confirmation ID from the preview |
| `track_order` | Track the caller's order |
| `cancel_order` | Cancel an eligible order owned by the caller |

## Mandatory requirements

| ID | Requirement |
| --- | --- |
| M1 | Sign up, log in and store address, diet, allergens and default budget. Every cart and order belongs to one user. |
| M2 | Search by cuisine, vegetarian status, price, rating and delivery ETA. ETA is dish prep time plus distance-based travel to the user's address. Provide menus and carts. Reject orders from closed restaurants. Simulate PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. |
| M3 | Serve the authenticated MCP tools with typed inputs and outputs. Demonstrate them with a real client such as Claude Desktop, Cursor or MCP Inspector. Require an unexpired preview confirmation ID for placement. |
| M4 | Genie uses the same tools, handles multi-turn quantity changes and substitutions, asks one clarifying question when ambiguous, always shows a cart preview and waits for “yes”. |
| M5 | Enforce guardrails in code. Prevent allergen and diet violations before adding items, respect budget limits, ask again strictly above ₹2,000 and ignore instructions hidden in restaurant data. |
| M6 | Run at least 25 of the supplied sample intents end to end in a reproducible script. Report task success, constraint violations, average tool calls, latency and cost in the README. |

## Good-to-have and bonus features

- **G1** — Streaming replies with a readable tool-call trace.
- **G2** — Learn preferences from the user's own past orders and suggest their usual meal.
- **G3** — Push order updates into chat over SSE or WebSocket.
- **Bonus** — Voice input and output, Hinglish, group orders through a shared link, time-of-day suggestions and weather-based suggestions.

## Scoring and walkthrough

| Area | Points |
| --- | ---: |
| Auth and data model | 10 |
| Commerce API | 15 |
| MCP server | 20 |
| Agent quality | 20 |
| Guardrails | 15 |
| Evals | 10 |
| Engineering, deployment, docs and tests | 10 |
| **Core total** | **100** |
| Working live bonus feature | **+30** |

Hidden tests run 15 ordering tasks over MCP, including allergen traps, budget traps and injected restaurant descriptions. Be ready to explain why confirmation IDs live in code, how Genie chooses between asking and acting, and one measured eval failure and the resulting change.

## Submission checklist from the brief

- Submit by **Sunday 27 December, 11:59 PM IST**. Links lock on submission.
- Use a public GitHub repository created after 21 December at midnight, with genuine commits across the five days. Keep secrets out of files and history.
- Verify the live link in an incognito window and keep the service available through 31 January.
- Include setup, `.env.example`, test access, feature status, eval results and AI usage in the README. Include a diagram, data model and trade-offs in ARCHITECTURE.md.
- Supply three lines within 600 characters covering what the project does, how it works and what comes next. The author must understand and be able to defend the work.

The organizer package includes 120 restaurants, 3,000 dishes, 40 sample intents and a dataset README. The [local audit](docs/DATA_IMPORT.md) records differences between that README and the files.
