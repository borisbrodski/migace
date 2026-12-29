---
type: guide
date: 2026-12-29
commit: 9f856d3
node: 22.22.2 (/home/agent/bin/node; the node on PATH is 24.24.0 in this sandbox)
---

# T5 the developer's side, with odd input — what was played

This table was put together from the findings of the first round in this folder; the
conversation of the first round is gone, so it names what the findings record, not every
command that was run. One line per thing that was played.

| What | Result |
|---|---|
| `mig baseline` on generated projects of 200, 452, 453 and 500 tables, 200 snippets | 200: 3.5 s; 452: 4 s; 453 and 500: no output, stopped after 300 s and 900 s — finding `2026-12-28-baseline-hangs-from-453-tables.md` |
| `mig baseline` on 50 tables with 2,000 snippets | 4.7 s, fine |
| `mig baseline` on a project with a partitioned table (range, list, with and without a default partition) | refuses: "no partition of relation … found for row" — finding `2026-12-28-baseline-refuses-partitioned-tables.md` |
| `mig make` after a column rename, without a terminal | right `column-rename` with a `todo` the manual does not explain — finding `2026-12-29-rename-todo-not-in-the-manual.md` |
| `mig test` with a failing `verify-before` check | fails with the condition only, no rows — finding `2026-12-28-failed-check-names-no-rows.md` (spec t4, played here once) |
| "Getting started" followed to the letter on an empty folder | four steps the page does not tell — finding `2026-12-29-getting-started-skips-steps.md` |
| `npx mig --version` without a local install | runs a stranger's npm package — finding `2026-12-29-npx-mig-runs-another-package.md` |
| The sample application on the bookshop database | schema validation fails: two schemas with one name — finding `2026-12-29-sample-does-not-fit-the-bookshop.md` (spec t1, played here once) |

Not played yet from the spec: names with capitals, spaces and reserved words; types
(arrays, JSON, ranges, enums, domains, intervals, network addresses, identity, serial,
generated columns, expression and partial indexes, exclusion and deferred constraints,
inherited tables); the larger sizes (snippet of 300 parts, native part of 5,000 lines,
row of 2 MB, 60 releases, baseline of 500 MB); the states of a project; Hibernate entity
changes; the two timing limits of the editor.