---
type: journal
date: 2026-12-04
milestones: [M4.8, M5.1, M5.2, M5.3, M5.4]
---

# Answers of 4 December and the specs for the next session

The project owner answered every question of the [review of 29 November](2026-11-29-review-of-m4-4-to-m4-7.md) in four rounds on 4 December. The answers are in [Answers after M4.7](../decisions/answers-after-m4-7.md). The specs were changed to match. Nothing waits for the owner before the work starts.

## Order of work

M4.8, M5.1, M5.2, M5.3, M5.4. Each needs the one before it.

| Spec | What changed since the review |
|---|---|
| [M4.8](../specs/m4-8-corrections.md) | 32 criteria instead of 9: functions in native SQL refused with PostgreSQL's parser, `do` blocks included; the part API as questions of MigQL; `expect-rows` with named bounds and not with `batch`; `verify-before` and `verify-after` out of the checksum, within rule `v1`. |
| [M5.1](../specs/m5-1-mig-command-and-project-file.md) | No temporary server and no `postgresql.binaries`. The databases of a command are PGlite instances in memory. |
| [M5.2](../specs/m5-2-proof-loop.md) | A baseline always has its ledger. It is loaded into PGlite, not with `psql`. `--dump` instead of `--keep`. |
| [M5.3](../specs/m5-3-test-data.md) | `mig baseline` makes the first baseline: install, generated rows, dump. |
| [M5.4](../specs/m5-4-llm-rows.md) | New: an LLM adds realistic rows to a baseline. A fake answers from `cli/test/llm/answers.yaml`; `npm run test:llm` runs against a real model by hand. |

## Measured for the specs

- PGlite 0.5.17 is PostgreSQL 18.7. PGlite 0.6.1 is PostgreSQL 19.0. One PGlite release brings one major version.
- `pgDump` of `@electric-sql/pglite-tools` dumps a PGlite database in memory as `insert` statements, and PGlite loads the dump again: rows with quotes, line breaks and nulls came back unchanged. The tools must match PGlite: 0.4.17 belongs to PGlite 0.5.17, 0.5.x to PGlite 0.6.x. Licence Apache-2.0, the repository of PGlite.
- A dump of a server with `COPY … FROM stdin` does not load with `exec` of PGlite: `syntax error at or near "1"`. Hence the error with the hint `pg_dump --inserts` in M5.2.

## For the manual tests of M5.4

The owner gives the implementation session a local model. `npm run test:llm` reads `MIGACE_LLM_ENDPOINT` and `MIGACE_LLM_MODEL`. Write the model, the server and the results of the first run into the journal.

## New in the vault

- [After the prototype](../after-the-prototype.md): work that waits until after the first release, question 68 among it.
- Questions 13, 32 and 67 to 81 are closed, 68 moved.
