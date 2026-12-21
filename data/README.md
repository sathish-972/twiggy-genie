# Data Directory — Twiggy Genie

Synthetic development fixtures and official competition data are strictly separated:

- [`synthetic/`](./synthetic/) — Small, clearly labeled synthetic dev & security fixtures (`"dataSource": "synthetic_dev"`). Covers all 4 diet types (`veg`, `vegan`, `egg`, `non_veg`), Jain compatibility, allergens, all 5 spice levels, locations, prices, ratings, prep times, malicious prompt-injection descriptions, and a sample CSV file.
- `official/` — Local, Git-ignored competition v1 files obtained through the organizer dashboard. Both formats contain the same 120 restaurants and 3,000 dishes. The 40 sample intents are evaluation inputs.
- `normalized/official/` and `normalized/synthetic/` — Separate local generated catalogs and import reports. Run `npm run import:official` to refresh only the official output.

Never mix synthetic fixtures into `official/` and never report synthetic evaluation metrics as official results. See [docs/DATA_IMPORT.md](../docs/DATA_IMPORT.md) for the flexible JSON/CSV import pipeline.
