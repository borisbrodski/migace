---
type: journal
date: 2026-11-28
milestones: [M4.5]
---

# M4.5 Former names

What was found and chosen while [M4.5](../specs/m4-5-former-names.md) was built.

## The key

- **`former-names`** takes one name or a list in square brackets, on the line of its key, on a part and on a snippet. The lexer reads the names as words, like the name of a snippet; a literal block is refused with a message.
- **The checks** name the other place: the name of another part, a name that two parts claim (an error at both), the present name, the slug or a former slug of another snippet. The slugs of other snippets come from the index, as for the check of a unique slug.
- **The checksum** leaves out `former-names` and `retired`. `retired` had counted since M4.4; no example had it, so no line of the committed list changed. A property test adds, removes and changes both keys and the name of the part.
- **Completion** offers `former-names` in both places, and `retired` on a part. It no longer offers `when` on a snippet, which M4.4 had left out.

## Conditions

The index holds every combination: `<slug>.<part>` for the present and every former slug, with the present and every former name of the part. The linker needed no change. The rule that `ran` names an earlier part holds for a part found by a former name, because the reference leads to the same part.

## The ledger

- **Every lookup of a part asks for all its names**: the done steps, the tries that did not end, a retired part, and `ran`. `ran` now takes a list of names, `pg_temp.migace_ran(uid, array[…])`; a condition in another snippet lists the names of the part it names. The rows are never renamed.
- **The log line `renamed`** is written at the first step of the part when rows under an old name exist and no such line exists yet.
- **A part that cannot be placed:** one statement per snippet, `migace_known`, before its first part. It asks for done rows whose part is no name of the script. It stops only when a part that can run (not retired) has not run. The check adds one statement per snippet and one function: the bookshop script has 108 statements now instead of 98.

## Found on the way

- **Tests gave two snippets the same uid.** The helper of the tests numbers the snippets of each script from `UID1`, so a snippet of an earlier run and a different snippet of the next run shared a uid. Two tests met the new check for that reason; the helper now takes a uid that a test gives, and one fixture lists both snippets.
- **The random-input test found a crash** in the export of names: a `uid:` without a value, in a file that parses only in part, made Langium throw. It was older than M4.5; the test met it now because the website examples for `former-names` joined its list. Missing names and uids are left out of the export.
- **The break series lost a step when it was stopped.** It was stopped during its first break, because it restores `migql/test` with git and the work of this spec was not committed. The break stayed in `script.ts` and the stored script had been rewritten with it; both were put back by hand. The series now refuses to start with changes in `migql/test` or the script that are not committed, and restores both when it is stopped.

## Checks at the end

| Step | Result |
|---|---|
| `npm run lint`, `npm test`, `npm run test:generate` | pass, no change |
| `npm run test:coverage` | pass: lines 99.2 %, branches 94.2 % |
| `npm run test:server` on PostgreSQL 18.7 and 15.20 | pass |
| `node tools/break-the-script.mjs` | 24 of 24 noticed, the three new ones by the tests on PGlite |
| Mutation testing of `databases/postgresql/` | 719 of 765, 94.0 %. One new survivor: the empty list of former names of a retired part, replaced by a list with one invented name. It changes nothing unless a part has that name |
| The workflow | green on Linux, Windows and macOS. The first run failed on Linux because Maven Central answered HTTP 429; the workflow now keeps the Gradle dependencies in its cache |

The mutation results of `migql/` are not used, see question 70.
