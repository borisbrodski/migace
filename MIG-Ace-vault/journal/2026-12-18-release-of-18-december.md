---
type: journal
date: 2026-12-18
milestones: [M5.5, M5.6, M6.1, M6.2, M6.3, M6.4]
---

# The release of 18 December

After M6.4 the owner asked to push everything and chose the short release list: every check that takes minutes, without the full mutation runs. `main` moves forward from `61fc4c4` (the release of 5 December) to `candidate`, without a merge commit. As before, this is a release of the website and of the state of `main`: no package is published, and the banner of the website stays.

## What `main` gets

- M5.5 and M5.6: descriptions (`doc`) of snippets and parts as comments of the script and in the notice of a failed part; texts for administrators for every construct.
- M6.1 `mig make`: snippets generated from a changed schema, with their test data.
- M6.2 and M6.3: the questions of `mig make`, and realistic values of an LLM for the test data of generated snippets.
- M6.4 Corrections: `current_date` and `current_timestamp` as values of MigQL, test rows that pass check constraints, and rings of foreign keys (a reference in a ring waits, empty or deferred).

## The release list, and what was run

From [Stable state and release](../engineering/stable-state-and-release.md).

| Step | Result |
|---|---|
| `npm run lint`, `npm test`, tests of `tools/`, acceptance tests | pass |
| `npm run test:coverage` | 2,938 tests pass; statements 99.17 %, branches 95.36 %, functions 99.48 %, lines 99.18 % |
| `npm run test:server` on PostgreSQL 15 and 18, here | pass, 59 tests and 1 skipped, and 7 |
| Workflow on Linux, Windows and macOS for `e1ad905` | green on push, and green again when started by hand |
| Oldest PostgreSQL on Linux, by hand | green |
| Mutation testing, full runs | **not run for this release**, as the owner chose. The scores on the website are from the full run of 8 December, and the page says so. The new code of M6.4 was proven by 49 deliberate breaks, all noticed. |
| Build of the website | 29 pages, no error |
| `npm audit` | 5 moderate findings in `minimatch` and `qs`, all through Stryker, a tool of the tests, as at the last release. `npm audit --omit=dev`: none. The website: 4 moderate findings in its build tools; nothing of them is served. |
| `npm audit signatures` | 167 packages with verified attestations, no error |
| Dependencies since the last release | none new; only scripts of `package.json` changed |
| Licences and `NOTICE` | unchanged |
| A snippet keeps its meaning | the expected SQL of the catalogue got one new file, nothing removed. The expected script of the bookshop changed where M5.6 decided it: the comments of `doc` and the notice of a failed part. |
| A checksum never changes | `checksums-v1.txt` got one new line, none changed. `doc:` of a part does not count for the checksum; a part could not have `doc` before M5.6, so no released checksum moves. |
| An older ledger still works | the format is still 3 |
| An older runner still works | the format of the script is still 1; `clients/contract/` got two new cases (33, 34), which both runners pass, as M5.6-AC-06 requires |
| The banner | right: nothing is released as a package |

## After the push

`main` moved from `61fc4c4` to `6eb5072` without a merge commit. The workflow of the website ended without error. The published pages "What exists today" and "How MIG-Ace is tested" show the state of 17 December. The nightly job starts from the file on `main`.
