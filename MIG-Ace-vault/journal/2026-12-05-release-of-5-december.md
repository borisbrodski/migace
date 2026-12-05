---
type: journal
date: 2026-12-05
milestones: [M4.8, M5.1, M5.2, M5.3, M5.4]
---

# The release of 5 December

After M5.4 the vault and the website are brought up to date, and `main` and the website are published, as the owner decided in [Answers after M4.7](../decisions/answers-after-m4-7.md). `main` moves forward from `6f051a7` (the release of 29 November) to `candidate`, without a merge commit. Like the releases before, this is a release of the website and of the state of `main`: no package is published, and the banner of the website stays.

## What `main` gets

- M4.8 Corrections after the review of M4.4 to M4.7: a native part calls only the functions that come with PostgreSQL, the part API asks questions about the schema, `expect-rows` takes named bounds, the break series works in a copy.
- M5.1 The command `mig` with `mig compile` and `mig config`, the project file `migace.yaml`, PGlite in memory.
- M5.2 `mig test`, the proof loop, with the bookshop's baseline 1.0.0.
- M5.3 Test data in the proof, the coverage rule, `mig baseline`.
- M5.4 Realistic rows of an LLM in a new baseline.
- A correction: after a character outside ASCII, a SQL file was split into statements at the wrong places.

## What changed on the website

| Page | Change |
|---|---|
| What exists today | State of 5 December. The `mig` commands of M5.1 to M5.4 are built. A fifth known defect, corrected: the splitting of SQL after a character outside ASCII. |
| Configuration | `llm.timeout`. |
| How MIG-Ace is tested | The tests and the coverage of 5 December; the break series has 47 rules. |

## The release list, and what was run

From [Stable state and release](../engineering/stable-state-and-release.md).

| Step | Result |
|---|---|
| `npm ci`, `npm run lint`, `npm test`, `npm run test:generate` | pass; the lock file and the generated files did not change |
| `npm run test:coverage` | 2,189 tests pass; lines 99.2 %, branches 94.1 %, functions 99.4 % |
| `npm run test:server` on PostgreSQL 18.7 and 15.20, here | pass, 40 tests and 1 skipped. The PostgreSQL installed here is 14, which the tests refuse; 15 and 18 were taken from the apt repository of the PostgreSQL project, their SHA-256 checked against its list of packages. |
| `npm run test:java` | pass, 59 tests |
| Workflow on Linux, Windows and macOS for the published commit | green for `25fdc7a`, on push and when started by hand |
| Oldest PostgreSQL on Linux, by hand | green: PostgreSQL 15.20 from the apt repository of the PostgreSQL project, 40 tests and 1 skipped |
| Mutation testing, full runs | **not run for this release.** On this computer the full runs of all packages take about a day; the owner decided to publish without them. The scores on the website and in the README are from the full runs of 28 and 29 November, and the pages say so. The incremental run of `databases/postgresql/` was stopped at 59 of 750 mutants. On the way, Stryker's first run of all tests took longer than its default limit of 5 minutes since the tests of `cli/`; `stryker.config.mjs` now allows 30 minutes. The weekly job on GitHub uses the same file. |
| `node tools/break-the-script.mjs` | 47 of 47 breaks noticed |
| Build of the website, every internal link and anchor | 29 pages, no broken link |
| `npm audit` | Before: 6 findings. One critical, `cross-spawn` 7.0.6 through ESLint and Stryker, corrected with `npm audit fix` to 7.1.2; with it `minimatch` of ESLint went to 11.0.10. After: 5 moderate findings in `minimatch` and `qs`, all through Stryker, a tool of the tests, as at the last release. Nothing of it is shipped. |
| `npm audit signatures` | 386 packages with verified registry signatures, 167 with verified attestations |
| Dependencies since the last release | `@electric-sql/pglite-tools` 0.4.17, Apache-2.0, by Electric DB Limited, the publisher of PGlite: it writes the dump of a baseline. `yaml` was already in the lock file; `cli/` uses it now. No new install script: only `esbuild` and `fsevents` have one, as before. `@electric-sql/pglite` is pinned to 0.5.17 now instead of `^0.5.17`. |
| Licences and `NOTICE` | every new dependency is Apache-2.0. `NOTICE` names no package of others, as at the last release; it gets them when the first package is published. |
| A snippet keeps its meaning | the expected SQL of the catalogue only got new files and lines: 16 files, 84 lines added, none removed |
| A checksum never changes | `checksums-v1.txt` got new lines, and 3 lines were written again once, as M4.8 decided (question 81): the three parts with checks. A test compares them with `checksums-v1-before-m4-8.txt`. |
| An older ledger still works | the format is still 3 |
| An older runner still works | the format of the script is still 1; `clients/contract/` did not change |
| Private words | `.private-words` does not exist in this working copy, and the hook of `tools/git-hooks/` is not installed here; nothing to check |
| The banner | right: nothing is released as a package |

## After the push

`main` moved from `d1d62a5` to `25fdc7a` without a merge commit. The workflow of the website ended without error. The published pages "What exists today", "Configuration" and "How MIG-Ace is tested" show the new text. The nightly job is listed in the workflows of the repository and starts from the file on `main`.
