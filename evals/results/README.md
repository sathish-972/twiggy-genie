# Evaluation results

24 December 2026 · [Method, costs and failure analysis](../../docs/EVALUATION_REPORT.md)

| Run | Summary | Machine-readable evidence |
| --- | --- | --- |
| Initial Gemini run | [30 passed, 38 completed, 40 attempted](baseline/summary.md) | [Baseline traces](baseline/results.json) |
| Full run after changes | [33 passed, 39 completed, 40 attempted](post-fix/summary.md) | [Rerun traces](post-fix/results.json) |
| Fresh attempt after timeout | [#40 passed separately](recovery/summary.md) | [Recovery trace](recovery/results.json) |
| Six unresolved requests | [0 passed, 6 completed, no measured violations](phase8-review/summary.md) | [Targeted traces](phase8-review/results.json) |
| Hosted PostgreSQL | [Two simultaneous writers, one order per race](../../docs/SECURITY_AUDIT.md#hosted-placement-race) | [Development results](hosted-20261224092353778.json) |

Use `npm run eval:official` to create a fresh report. Preserve the generated JSON and Markdown together without hand edits. Run `npm run eval:compare` to verify the two full summaries with the original organizer file present. Keep the resulting worksheet under the ignored `local/` directory. It contains the original prompts and expectations.
