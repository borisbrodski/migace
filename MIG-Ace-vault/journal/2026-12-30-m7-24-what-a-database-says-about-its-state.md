---
type: journal
date: 2026-12-30
---

# M7.24, part two: what a database says about its state

By the coder. Spec: [M7.24](../specs/m7-24-answers-to-the-questions-158-to-167.md), AC-09 to AC-14. **Built: AC-09, AC-10, AC-11 and AC-14,** what the script and the commands do. **Open: AC-12 and AC-13,** what the Java check says with it, the block of `status`, and the page of the host.

## AC-09 The script says what it is

Behind its fingerprint line, inside the same text, a script has lines of the same kind:

```text
-- @migace fingerprint s1:…
-- @migace release after 1.2.1
-- @migace revision 3f2a1bc with changes that are not committed
-- @migace built 2026-12-30T04:12:00Z
-- @migace migace 0.1.0-dev
-- @migace releases 1.1.0 s1:…, 1.1.1 s1:…, 1.2.0 s1:…, 1.2.1 s1:…
```

- **The fingerprint leaves them out,** as it leaves out its own line. The library writes a script without them (`writeScript`), and `describeScript` puts them in; so everything that proves a script works with the script alone, and what a build knows comes on top. A test builds one project at two times and from two revisions and gets one fingerprint and, but for those lines, one file.
- **The release** is the release whose file has this fingerprint, the newest when several have it; for a script that no release has, `after <newest release>`; no line in a project without a release.
- **The revision** is the commit of the git repository around the project folder, in seven characters, with the words `with changes that are not committed` when `git status` lists a file. No line where the folder is in no repository, where the repository has no commit, or where the computer has no git. `--revision <text>` of `mig compile` and of `mig test` gives it where a build has no git.
- **The time of the build** is the clock, to the second, in UTC. A build that is to give the same file twice names its time in the variable `SOURCE_DATE_EPOCH`, as the builds of many tools do. That is the coder's addition; the criterion does not ask for it.
- **A criterion of before said "no time" for the script** (M7.4-AC-03: the same file byte for byte, with no time). That holds now for the script without these lines, and with `SOURCE_DATE_EPOCH` for the whole file. Its test says so.

## AC-10 What a run records

A run that ends without a failure writes into the meta table, with the fingerprint: `release`, `revision`, `built`, `migace` (the version of MIG-Ace that wrote the script), `migrated-at` (when the run ended, in UTC) and `migrated-by` (the user of the session). A key whose value the script does not know goes, so no word of an earlier script stays. With rolling upgrades they are written where the fingerprint is written: by a whole run and by the phase `finish`, not by `start`.

The row of a run has the columns `release`, `revision`, `built`, `migace` and `db_user`, written when the run starts, so a failed run has them too. **The ledger has the format 5,** and a run brings a ledger of format 4 up before anything else.

- The baseline of the bookshop was made again: its ledger has the new columns. The maker of the baseline takes the two keys of the run away, and `mig baseline` gives `migrated-at` its fixed time, as it gives every time of the ledger one: a baseline is the same every time it is made.

## AC-11 The releases before

The line `releases` of the block, and the key `releases` of the meta table: every release file of the project but the script's own, the oldest first, each with its fingerprint. An older build can find its own fingerprint in that list.

## AC-14 The fingerprint file

It has `revision` and `built` beside `release`, before `format`, which ends the file. The format stays 3: the keys are new and optional, and the reader of Java takes a file with keys that it does not know. The JSON Schema of the file has them; the schema of the client contract and the committed schemas of the bookshop and of the samples were written again.

## Tests and breaks

- `migql/test/script/fingerprint.test.ts` (nine new), `cli/test/compile.test.ts` (two new, nine with the new keys), `cli/test/revision.slow.test.ts` (two, with a real git repository).
- Run here: the fast stages of MigQL (2,915), the command package (708) and the tools (431), the slow stage of the command package (667), the whole server stage as a dry run on PostgreSQL 14 (131), the scenarios of a mistake in both stages, the acceptance tests, `./gradlew check` of the Java runner.
- The server test that holds `psql` against the two runners compared the meta tables value for value; it leaves the second of `migrated-at` out now.
- Deliberate breaks: `m7-24-state-of-a-database.json`, twenty-two, all noticed. Nine entries of older files had lost their text and are repaired.
