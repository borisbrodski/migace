---
type: spec
status: done
milestone: M7.15
---

# M7.15 Corrections after the review of M7.11

## Goal

The findings of the [review of M7.11](../journal/2026-12-23-review-of-m7-11.md) are corrected. Build this before M7.12 goes on.

## Acceptance criteria

Objects that use a column:

- **M7.15-AC-01** Before a part that changes or drops a column, the script clears every function and procedure whose body PostgreSQL keeps as a dependency (written with `begin atomic`, or `return`), as it clears the views, and creates those of `schema/` again at its end, with the permissions they had. A test of the server stage: the older release has such a procedure on a column, the newer one changes the type of the column; the upgrade from a database at the older release runs, and the result equals an installed database. The same for a column that is dropped and a procedure that is gone. Other kinds of object that PostgreSQL ties to a column are looked for in the catalog (a generated column, a default with a function, a rule, a policy); what is found and not handled is written to the journal as a question.
- **M7.15-AC-02** **The proof starts at the newest release too.** `mig test` of a project with release files of format 2 makes, after the upgrade from every baseline, one more upgrade: from a database as the newest release left it, built from the release files with its objects, to the working tree, compared with `schema/`. The report names it. The probe of the review (a type change under `cancel_open_orders`) is a test: it fails without M7.15-AC-01 and passes with it. **[direction]**: the owner wanted the release files so that different migrations are tested more realistically; this is the first of them.
- **M7.15-AC-03** With `ha.enabled`, a part that takes a view, function or procedure away for a time fails the proof of rolling upgrades, in both phases: the message names the part and the objects, and says that an application that runs during the upgrade would miss them. `mig compile` reports it as an error with `ha.enabled`, where it is a warning today. **[direction]**

Release files:

- **M7.15-AC-04** A release file records a digest of the text of each entry of `objects` and of each entry of `snippets`, with every project, and a file whose text does not give it is reported as edited, like a copy with another checksum. So a change of a statement of an object, of a `doc` or of a comment in a release file is noticed.
- **M7.15-AC-05** The digests that the proof of rolling upgrades needs (`definitions`) are taken from `objects` when a release file has no `definitions`; the note "not checked" then appears only for a file of the form before.
- **M7.15-AC-06** The message for a key that a release file does not have names the keys of format 2.
- **M7.15-AC-07** When the last view, function, procedure or trigger leaves `schema/`, the script still removes what the ledger records as installed. A script of a project that never had an object stays byte for byte what it was; whether a project had one is read from its release files. (Question 126.)

## What to write down

Which other objects PostgreSQL ties to a column, and what the script does with each.
