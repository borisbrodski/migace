# Scenarios of a release with a mistake

A release shipped a part that fails on the rows or on the configuration of some installations. A later release repairs it. Each folder under `scenarios/` is one such story, written as data. One runner plays every folder: no scenario has code of its own.

What is played, on a real PostgreSQL, with the built `mig` and the Java runner:

| Installation | What it is |
|---|---|
| `never-there` | at the release before the mistake |
| `lucky` | upgraded to the release with the mistake, and the part did not fail there |
| `broken` | the upgrade failed at the part, and nobody repaired anything |
| `repaired-by-hand` | the upgrade failed, an administrator changed the rows and ran the same script to its end |
| `skips` | still at the release before the mistake, with the rows on which the part would have failed |

For each of them: the upgrade to the repair in two phases, or its refusal and then the run in one go; the start check of the version that still serves; the schema, compared with a database that the repair installed; the rows that the scenario names; a second run.

## Run them

```sh
npm run test:mistakes:slow     # what mig test says about the mistake and about the repair; no server; part of npm run test:slow
npm run test:mistakes:server   # the installations, on the PostgreSQL installed here; needs a JDK; part of npm run test:server
MISTAKES_ONLY=divide-by-zero npm run test:mistakes:server   # one scenario; several with commas between them
```

What was typed and printed is in `build/mistakes-report/<scenario>.txt`, one section for each installation. Read it when a scenario fails, and when you write a new one.

## Add a scenario in ten minutes

1. **Copy a folder** that is close to your case: `divide-by-zero` for a data part, `mandatory-price-class` for a part of the phase `finish` with a new snippet as repair, `foreign-key-language` for a project without rolling upgrades.
2. **Write the mistake** under `mistake.write`: the snippet as the release ships it, with its test data. Under `mistake.change`, the lines of `schema/` that it changes. Under `mistake.fails`, the snippet, the part and a piece of the error of PostgreSQL.
3. **Write the rows** on which it fails, under `rows`, as SQL. Use ids from 900000 on, which the bookshop does not have.
4. **Write the repair** under `repair`, as the team would ship it, and its kind under `repair-kind`.
5. **Say what each installation gets** under `installations`. Every one of the five needs an entry, or `not-played` with the reason.
6. **Run it** with `MISTAKES_ONLY=<name>`, both commands. Read the transcript.

The project of a scenario is the bookshop with two releases more: 1.3.0, and 1.4.0 with one harmless snippet. Your mistake is released as 1.5.0. With `ha: true`, rolling upgrades are on from 1.3.0.

## The form

```yaml
about: One sentence. It is the first line of the transcript.
kind: data            # mandatory-rule, unique, check, foreign-key, type, data, expect-rows, configuration, lock, lost-session or backslash
place: middle         # first, middle, start, finish or without-phases
repair-kind: edited   # edited, retired, rows-first, two-releases-later or next-release
ha: true              # a project with rolling upgrades

mistake:
  write:              # files of the project, by their path
    migrations/20261201-0900-book-copies.migql.yaml: |
      ...
  change:             # one line of a file of the project gets another text
    - file: schema/101-generated.sql
      from: "  language    varchar(2),\n"
      to: "  language    varchar(2),\n  copies_for_100 integer,\n"
  fails: { snippet: 20261201-0900-book-copies, part: fill-copies, message: division by zero }
  options: []         # options of the runner for the run that fails, such as a short limit for a lock
  loses-session: false  # true: the server ends the session of that run while its part waits for the lock of holds

rows:                 # SQL that makes the part fail; an installation that is not lucky has run it
  - insert into book (id, title, author, price_cents, stock) values (900001, 'A free leaflet', 'The bookshop', 0, 100)

holds: []             # SQL of a session that stays open while the release with the mistake runs: a lock
by-hand:              # what an administrator does for repaired-by-hand
  - update book set price_cents = 1 where id = 900001

between:              # optional: a release between the mistake and the repair, with write and change
repair:               # write and change, as in mistake; empty for next-release
  write: {}

installations:
  never-there:
    start: runs       # with ha: whether the phase start of the repair runs or is refused
  lucky:
    start: runs
    rows:             # a query and its rows, as texts
      - { query: "select copies_for_100::text from book where id = 1", gives: [["10"]] }
  broken:
    start: refused
    says: []          # texts that the upgrade to the repair must print
  repaired-by-hand:
    start: runs
  skips:
    not-played: The reason, in a sentence.
```

A key that the form does not know, and an installation without an entry, stop the runner before anything is played (`scenario.ts`; its tests are in `tools/mistakes/`).

## What the proof must say

`proof.slow.test.ts` asks three things of every scenario, with no server:

- **The proof of the release with the mistake passes.** A scenario whose mistake the proof has learned to find since says so with the key `found-by-the-proof` and a piece of what `mig test` says; its proof must then fail with those words. Such a scenario stays, because installations got the release from a version whose proof did not find it. Otherwise the team would have seen the mistake. `mig test` inserts two rows into every table that a snippet changes: one with a value in every column and one with the mandatory columns only, with the number 1, a text made of the name of the column, and the date 2000-01-01. Your mistake must hide from these and from the rows of the baseline.
- **The proof of the repair passes,** without a warning about the snippets of the scenario.
- **The proof of the repair upgrades a broken database:** its report has the steps `broken at <snippet>, part <part>` for the part of `mistake.fails`. A scenario with `repair-kind: next-release` has no repair and no such steps.

## A stop that is no mistake

Two scenarios have no mistake of the team in them, and their installation `broken` is not broken (M7.19): `lock-held`, where the run gives up at a lock after the tries that the host allowed, and `session-lost`, where the server ends the session of the run in the middle of a part. In both, the phase `start` of the next release runs on that installation and goes on at the part that stopped. An installation is broken only by a part whose statement the database refused with an error of its own.

## The pages of the guide

Two pages of the website show one scenario: `website/src/pages/docs/shipped-a-mistake.md` for developers and `website/src/pages/docs/host/upgrade-failed.md` for hosts. A block of code that a scenario stands behind has a comment before it:

```md
<!-- scenario divide-by-zero: broken -->
```

After the colon stands `the mistake` or `the repair` (the block is the snippet of the scenario, word for word), `the proof of the repair` (lines that `mig test` prints), or the name of an installation (commands and lines of the runner, in the order of the transcript). A line `…` stands for lines that the page leaves out. Times, the digits of fingerprints and checksums, and the connection of the runner may differ. The slow test checks the first three, the server test the installations.
