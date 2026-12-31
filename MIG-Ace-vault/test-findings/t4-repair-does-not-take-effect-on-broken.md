---
type: finding
date: 2026-12-30
commit: 4322a1d
spec: t4-mistakes-and-repairs
severity: breaks an upgrade
status: corrected
---

# A repair that changes a part's text never takes effect on a broken install

## What the host sees

A database whose upgrade failed at a part cannot be moved out of its state by a
later release, whatever the release does. The repair is shipped, `mig test`
proves it, the team installs it — and every run fails at the same place again,
with the same old error.

## What I did

`tests/field/mistakes/repairs-themselves-wrong.sh`, story 4
(log `/workspace/logs/repairs-themselves-wrong-v6.log` from line 500).

1. 1.5.0 ships a snippet with two parts: `drop-correct` (a plain `do:` that
   drops `fk_review_book`) and `fk-wrong`, a `constraint-add-foreign-key` from
   `review.book_id` to **`customer`** — the wrong table — added as NOT VALID and
   then validated.
2. A review row has `book_id = 10`, which is not a customer id. The install of
   1.5.0 fails at step 2 of `fk-wrong` (the validation). Step 1 is recorded done.
   The constraint stays behind: `FOREIGN KEY (book_id) REFERENCES customer(id) NOT VALID`.
3. The repair edits **the same snippet**: same name `fk_review_book`, same uid,
   `references: book`, with a `changed:` key. It is released as 1.6.0.
4. `mig test` before the release: `broken     broken at 20261201-0900-review-fk,
   part fk-wrong: the release 1.5.0 on baseline 1.0.0   ok`, then `Not proven:
   the upgrade from the release 1.5.0 failed.` After the release: `at 1.6.0 …
   compared: A = B   ok` and `Proven with 1 baseline.`

## What I expected and why

The manual, `website/src/pages/docs/shipped-a-mistake.md` line 46:

> With the application stopped, one run of the script goes on at the part that
> failed, with the corrected text.

So the run of 1.6.0 should go on at `fk-wrong` with the new text — drop the wrong
constraint, add the right one.

## What I saw

The run of 1.6.0 (log lines 588–598):

```
20261201-0900-review-fk, part drop-correct: already done
20261201-0900-review-fk, part fk-wrong: FAILED: insert or update on table "review"
    violates foreign key constraint "fk_review_book"
```

and the constraint is still `FOREIGN KEY (book_id) REFERENCES customer(id) NOT VALID`.

The runner resumes at the failed part and runs **step 2** of it — the validation —
with the SQL the ledger recorded from the first run. The new text of step 1 never
runs, so the wrong constraint is never dropped. The checksum notice
"already done, in another version than this script has" is not printed, because
step 1 of the failed part was never *done* as a whole part: only its step 1 was.

This is the same for both constructs that add a constraint in two steps
(`constraint-add-check`, `constraint-add-foreign-key`): the first step's text is
never run again. A `column-set-not-null` with filled rows goes through, because
its text did not change — there is nothing new to run.

## What mig test says

Nothing that warns. Before the repair it says `broken … ok` and then `Not proven:
the upgrade from the release 1.5.0 failed` — the failed release is named, but the
repair is not judged against it. After the repair: `Proven with 1 baseline.` The
team gets a proof for a release that cannot free the database it was written for.

## What frees it by hand

Delete the failed part's ledger rows and drop the constraint that stayed behind,
then run the repair (log lines 615–627):

```
delete from mig_part_run where snippet_name = '20261201-0900-review-fk' and part = 'fk-wrong';
alter table review drop constraint fk_review_book;
```

The repair then runs `fk-wrong` from step 1 with the new text and the constraint
becomes `FOREIGN KEY (book_id) REFERENCES book(id)`. The schema of that database
compares identical with a fresh install of 1.6.0 (log lines 641–642).

## Story 2 shows the way out

Story 2 of `tests/field/mistakes/more-stories.sh` (log
`/workspace/logs/more-stories-s2d.log`) shows the way out of a repair written
the same way as the manual says: the repair ships a new snippet whose first
part drops the rule the failed part left behind and whose second part adds
the wider one (`do` block plus `constraint-add-check`), so the broken
installation runs to the end and the constraint ends
`CHECK ((stock >= '-10'::integer))` (log lines 48, 61, 72).

## Tried again

Tried again on 2026-12-31, commit `073e645`, product as of `b7063b8`, as a project of its own: `tests/field/mistakes/wrong-key.sh`. **Corrected**, on PostgreSQL 18 and 15: the repaired release says "starts again at its first step: it stopped before its end in another version than this script has", ends well, and the key refers to `book`. `mig test` now says "Not proven: the upgrade from the release 1.1.0 failed" for that release, which is right: a database without a review that breaks the wrong key has it for good, and the edited part does not run there again.
