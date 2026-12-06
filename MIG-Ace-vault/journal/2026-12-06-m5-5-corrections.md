---
type: journal
date: 2026-12-06
milestones: [M5.5]
---

# M5.5 Corrections after the review of M4.8 to M5.4

All 16 criteria of [M5.5](../specs/m5-5-corrections.md) are built.

## What was built

| Piece | Where |
|---|---|
| A native part may not create, replace, change, rename, drop, comment on or grant rights on a view, function, procedure or trigger, nor use `cascade`; the build names the object | `migql/generators/postgresql/native-statements.ts`, called for every statement of the parser tree in `calls.ts`, also inside `do` blocks |
| The problems of one part for the website's examples | `partProblemsOf` in `migql/generators/postgresql/plan.ts` |
| Materialized views in the model: columns, query, indexes | `core/src/schema/model.ts`, `objects.ts`; `MATERIALIZED_VIEWS` in `catalog-queries.ts`. Their indexes are objects whose owner is the view. |
| The objects that the model does not read | `NOT_COMPARED` in `catalog-queries.ts`, `notCompared()` of the reader, `readNotCompared` in `proof.ts`; one note per kind in `mig compile` and `mig test` |
| `table … has rows` | `pg_temp.migace_has_rows` of the script (`QUESTION_FUNCTIONS` in `script.ts`) |
| The results of `mig test` in one column | `TEXT_WIDTH` in `cli/src/test-command.ts` |
| `cli/` in the mutation runs | `stryker.config.mjs`, `tools/mutation/full-run.mjs` takes every package of the configuration, `.github/workflows/mutation.yml` |

## What was found

- The fingerprint of a schema without a materialized view is unchanged; a test pins the bookshop's fingerprint so that a later model change cannot move it without notice.
- An index of a materialized view sorted before its view in the fixed order; the owner now sorts first. `compare` asks `table === name` to tell an owner from what belongs to it.
- The names in the notes are sorted with `collate "C"`, so that the order does not depend on the locale of the server.
- `table … has rows` needs the script's function now. Tests that answer a condition outside a script create `QUESTION_FUNCTIONS` first (`migql/test/generator/database.ts`, `part-api-on-database.test.ts`). The committed scripts of the bookshop (`migql/test/script/bookshop-script.sql`, `tests/acceptance/expected/`) gain the function; no checksum changes.
- A step text longer than 48 characters is cut with `…`, and written in full on the next line. In the bookshop this is the test data line of baseline 1.0.0.
- `cli/` has not had a full mutation run yet. The full run of the release of 5 December started before it was a package; the next full run includes it.
