---
type: journal
date: 2026-11-29
milestones: [M4.4, M4.5, M4.6, M4.7]
---

# The release of 29 November

The project owner asked for the website to be brought up to date and pushed to `main`, so that it is published. `main` moved forward from `33a748b` (the publication of 27 November) to `6f051a7`, without a merge commit. Like the release of 27 November, this is a release of the website and of the state of `main`: no package is published, and the banner of the website stays.

## What `main` gets

- M4.4 Corrections, M4.5 Former names, M4.6 Install and replaceable objects, and M4.7 Data parts, from a draft spec that waits for review (questions 72 to 74).
- The answers after M4.6: mise in place of Volta, named targets in the catalogue, mutation testing kept for MigQL, portable examples without an extension.
- The workflow file of `candidate`: the nightly job for the oldest PostgreSQL takes it from the PostgreSQL project now, so it no longer fails as it did since 29 November.

## What changed on the website

| Page | Change |
|---|---|
| What exists today | Install on an empty database, views, functions and triggers, `batch` and `expect-rows` are built. A fourth known defect, corrected: a step that waited for a lock could name a session of another database. |
| How MIG-Ace is tested | The numbers of 29 November, and the score of MigQL, which was not reported before. |
| Native SQL, The desired schema | The example of a native part is an index on `lower(title)`, without an extension. Extensions are created by an administrator; a run checks that they exist. |
| Data migrations | `expect-rows` together with `batch` counts the rows before the first portion. |
| Running migrations, Commands | The example of `extra_schemas` is a schema of shared tables, not the one of an extension. |

## The release list, and what was run

From [Stable state and release](../engineering/stable-state-and-release.md).

| Step | Result |
|---|---|
| `npm run lint`, `npm test`, `npm run test:generate` | pass; no generated file changed |
| `npm run test:coverage` | 1,718 tests pass; lines 99.4 %, branches 94.7 %, functions 99.7 % |
| `npm run test:server` on PostgreSQL 18.7 and 15.20, here | pass, 39 tests |
| `npm run test:java` | pass |
| Workflow on Linux, Windows and macOS for the published commit | green |
| Oldest PostgreSQL on Linux, by hand | green: PostgreSQL 15.20 from the apt repository of the PostgreSQL project, 32 tests |
| Mutation testing, full runs | `core/` 313 of 328, 95.4 %; `databases/postgresql/` 860 of 905, 95.0 %; the Java runner 115 of 119, 97 %. `migql/` 3,343 of 3,892, 85.9 %, from the full run of the same day, at `682513c`; the commits after it added tests and removed code that could not matter, which can only raise it. |
| `node tools/break-the-script.mjs` | 45 of 45 breaks noticed |
| Build of the website, every internal link and anchor | 29 pages, no broken link |
| `npm audit` | 5 moderate findings, in `minimatch` and `qs`, all through Stryker, a tool of the tests. Nothing of it is shipped. |
| `npm audit signatures` | 166 packages with verified attestations |
| Dependencies since the last release | `langium-tools` 0.5.0 (was 0.4.0), Vitest 5.1.2, Stryker 10.1.1, all for development and tests; the packages of `embedded-postgres` are gone. The only install script is the one of `esbuild`, which `main` had already. |
| A snippet keeps its meaning | the expected SQL of the catalogue only got new files and lines |
| A checksum never changes | the committed list only got new lines, apart from the one rewrite that M4.4-AC-23 decided, before the first release |
| An older ledger still works | the format went from 1 to 3, together with the code that upgrades it; tests upgrade ledgers of format 1 and 2 |
| An older runner still works | the format of the script is still 1 |
| Private words | `.private-words` does not exist in this working copy; the hook had nothing to check |
| The banner | right: nothing is released as a package |

## After the push

The workflow of the website ended without error. The published pages "What exists today", "Native SQL", "How MIG-Ace is tested" and "Data migrations" show the new text. The nightly job is listed in the workflows of the repository and starts from the file on `main`.
