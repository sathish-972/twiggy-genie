# Database Seed

Generate the official catalog with `npm run import:official` followed by `npm run db:generate-seed -- official`. Use `npm run db:generate-seed` for synthetic development data only. Each file targets a separate database. These are alternative seeds, never sequential migrations. See [database operations](../../docs/DATABASE.md).
Do **not** include real user credentials or production secrets in seed files.
