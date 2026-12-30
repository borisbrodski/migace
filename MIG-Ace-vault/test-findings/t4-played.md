# T4 — mistakes and repairs, played

One computer, no cluster, no rolling upgrades. The specs are in
`MIG-Ace-vault/test-specs/t4-mistakes-and-repairs.md`. The scripts are in
`tests/field/mistakes/`. The release used is 1.4.0 → 1.5.0 (small variant,
the bookshop of the repository). The failing part is `fill-cents` of
`20261229-2050-recompute-order-totals`, which fails on a row whose
`quantity * price_cents` overflows an integer (the seed of 1.4.0 makes ten such rows).
The log is `/workspace/logs/t4-hands-final2.log`.

## Point 2 — hands in the ledger

Each case on a fresh database at 1.4.0, the upgrade to 1.5.0 fails at the part.
The rows are corrected before each case (the book's price and the order_item's price
are set to 100 where they exceed 1000000), so the part can run to completion.

| Case | What the administrator did | What status / dry run / run said | Where the database ended | Does the message tell them what to do next? |
|---|---|---|---|---|
| a | corrected the rows, deleted the row of the failed part in the ledger, ran the script again | status: "The phase start has 1 part to run"; dry run: "1 part would run"; run: the part ran to completion (`fill-cents: done`) | **schema at 1.5.0, the part is done, the totals are right** | **Yes.** The administrator is told the part ran and the database is at 1.5.0. |
| b | corrected the rows, ran the statement of the part by hand, then the script | status: "1 part to run"; dry run: "would run again: it failed at its last try"; run: the part ran to completion (`fill-cents: done`) | **schema at 1.5.0, the part is done, the totals are right** | **Yes.** Running the statement by hand does not mark the part done, but the script re-runs it and it succeeds. |
| c | marked the part as done by hand (set the ledger state to `done`) without running it, then the script | status: **"Nothing is left to run"**; dry run: "nothing is left to run"; run: **"Nothing to do"** | schema at 1.5.0 except the part; **the bad row stays, 10 order_item rows still have the bad price, 43 orders have total_cents = 0** | **Yes, and it is a lie.** The ledger says the part is done, but the work was never done. The database is left half-upgraded and status says it is fine. |
| d | corrected the rows in the 1.4.0 dump, restored the dump into the same database, ran the script | status: **"The phase start has 3 parts to run"**; dry run: "3 parts would run"; run: the parts ran to completion (`fill-cents: done`) | **schema at 1.5.0, the part is done, the totals are right** | **Yes.** The restore put the database back to 1.4.0, but the script re-runs all three parts and they succeed. |
| e | corrected the rows, copied the database with `createdb -T` to a test system, upgraded the copy | status on the copy: "1 part to run"; dry run: "would run again: it failed at its last try"; run: the part ran to completion (`fill-cents: done`) | **the copy is at 1.5.0, the part is done, the totals are right; the source is untouched** | **Yes.** The copy inherits the failure, but the script re-runs the part and it succeeds. |

**Schema-compare against a fresh install** (all cases): the difference is
`CONSTRAINT ck_order_item_price CHECK ((price_cents > 0))` (the seed drops it),
plus the trailing comma on the `price_cents integer NOT NULL` line; the
catalog comparison (52 rows) is identical. So the upgraded database is
schema-correct except for the constraint the seed drops.

**The rows** (case c): 10 `order_item` rows still have the bad price and 43 `orders`
have `total_cents = 0`. The ledger says the part is done; the work is not.

## Point 3 — repairs that are themselves wrong

`tests/field/mistakes/wrong-repairs.sh`, log `/workspace/logs/wrong-repairs-v2.log`.
The mistake is a check that no book's stock is negative (`ck_book_stock`,
`stock >= 0`); one installation has a book with stock -1.

| Repair | What mig test says | What happened on the installations |
|---|---|---|
| **(b) the repair edits the snippet** — the team adds a floor part (`stock = 0 where stock < 0`) before the check part | **"Proven with 1 baseline."** mig test does not flag the version-difference situation. | On **all installations** the repair ran the floor and the constraint. On lucky the floor ran (it is a new part) and the constraint was "already done". It did **not** break lucky. MIG-Ace handled it correctly. |

## Stories where MIG-Ace did exactly the right thing

- **(b) the edited snippet on four installations**: the floor part ran where needed,
  the constraint was "already done" where it was, on all four installations. No
  break. (Log: wrong-repairs-v2.log.)
- **Case e, the copy**: the half-upgraded database copied with `createdb -T` and the
  copy upgraded to the same half-state; the source was untouched. The schema-compare
  showed only the constraint difference. (Log: t4-hands-final2.log, case e.)

## Point 4 — repairs that are themselves wrong (three more stories)

`tests/field/mistakes/repairs-themselves-wrong.sh`, log
`/workspace/logs/repairs-themselves-wrong.log`. Three stories, each played on
the four installations (never-there, lucky, broken, repaired-by-hand where it
applies), with the whole `mig test` output, the four installations, and the
schema against a fresh install.

| Story | What I played | What happened | Finding |
|---|---|---|---|
| **1. Two repairs of the same part in two releases** — 1.5.0 ships `ck_book_stock check (stock >= 0)`, 1.6.0 weakens it to `stock is not null`, 1.7.0 drops it and adds `stock >= -10` | Four installations: never-there (skips both repairs), lucky (skipped 1.6.0), broken (1.5.0 failed at the part), repaired-by-hand (broken, the row corrected, the constraint dropped, then 1.7.0) | **never-there**: MIG-Ace did the right thing — both repairs ran, the constraint ended at `CHECK ((stock >= '-10'::integer))`. **lucky**: MIG-Ace did the right thing — the first repair was "already done, in another version than this script has", the second repair ran, the constraint ended at `CHECK ((stock >= '-10'::integer))`. **broken**: the 1.7.0 script carries the new text (`stock is not null`), but the runner **resumes at step 2** (the failed step), not step 1 (the changed step). The validate step checks the **old** constraint expression and fails with the same error. **repaired-by-hand**: after the admin drops the constraint, 1.7.0 fails with `constraint "ck_book_stock" of relation "book" does not exist` because the runner resumes at step 2 (validate) and the constraint is gone. | **A repair that changes a part's text does not take effect on a broken install.** The runner resumes at the failed step, not the changed step. The old constraint expression is still in place. The database is stuck. |
| **2. A repair taken back in the next release** — 1.5.0 ships the check, 1.6.0 weakens it to `stock is not null`, 1.7.0 takes the repair back (`stock >= 0` again) | Four installations: lucky (1.5.0 passed, then the repair, then the taking back), broken (1.5.0 failed, then 1.7.0), never-there (1.4.0, then 1.7.0 straight) | **lucky**: the repair (1.6.0) was "already done, in another version than this script has" — the part ran at 1.5.0, so the repair never ran. The taking-back (1.7.0) was "already done" — the part ran at 1.5.0, so the taking-back never ran. The constraint stayed `CHECK ((stock >= 0))`. **broken**: 1.5.0 failed, then 1.7.0 also failed at the same part with the same error. The constraint stayed `CHECK ((stock >= 0)) NOT VALID`. **never-there**: 1.7.0 ran the part, the constraint ended at `CHECK ((stock >= 0))`. | MIG-Ace did the right thing: the repair and its taking-back are both no-ops on installs where the part already ran. The constraint stays as it was. |
| **3. An upgrade that failed twice, at two different parts** — 1.5.0 ships the check (fails on the -1 row), the repair 1.6.0 adds a floor part (`stock = 0 where stock < 0`) before the check part | Two installations: broken twice (1.5.0 failed at the check, the repair 1.6.0 runs its floor part and the check part fails on a -2 row), lucky (1.5.0 passed, then the repair 1.6.0) | **broken twice**: the first failure (1.5.0) left the constraint `CHECK ((stock >= 0)) NOT VALID` and the ledger recorded step 1/2 done, step 2/2 failed. The repair (1.6.0) ran its floor part (`stock-floor: done`), which fixed both the -1 and -2 rows. Then the check part ran again and **passed** (`stock-not-negative: done`). The constraint ended at `CHECK ((stock >= 0))`. A third run said "The database is up to date". **lucky**: the repair's floor part ran, the check part was "already done", the constraint ended at `CHECK ((stock >= 0))`. | My design expected a second failure, but the floor part fixed the rows, so the check part did not fail. MIG-Ace did the right thing: the repair fixed the database. |
| **4. A foreign key that points to the wrong table, edited in place** — 1.5.0 ships `constraint-add-foreign-key` from `review.book_id` to `customer` (the wrong table); the repair edits the same snippet with `changed:`, `references: book` | Broken install (a review row with `book_id = 10`, which is not a customer id); repaired-by-hand (the failed part's ledger rows deleted, the constraint dropped, then 1.7.0) | **broken**: the run of 1.6.0 resumes at step 2 of `fk-wrong` (the validation) with the old SQL; the new text of step 1 never runs; the constraint stays `FOREIGN KEY (book_id) REFERENCES customer(id) NOT VALID`; `mig test` says `broken … ok` before the repair and `Proven with 1 baseline` after. **repaired-by-hand**: after the admin deletes the failed part's ledger rows and drops the constraint, 1.6.0 runs `fk-wrong` from step 1 with the new text; the constraint becomes `FOREIGN KEY (book_id) REFERENCES book(id)`; the schema compares identical with a fresh install of 1.6.0. | **A repair that changes a part's text never takes effect on a broken install.** The runner resumes at the failed step with the old SQL; the new text of step 1 never runs. Same for `constraint-add-check`. See the finding. |
| **5. A `column-set-not-null` that fails on empty values** — 1.5.0 makes `customer.email` not null; the seed puts NULL for every 5th customer; the repair fills the values first, then makes the column not null | Broken install (200 customers with NULL email); repaired-by-hand (the values filled by hand, then the repair) | **broken**: the run of 1.5.0 fails at the not-null validation; the repair 1.6.0 works — the new `fill-email` part runs, then `make-mandatory` runs with the new text and succeeds; the column becomes `email: NO` (not null). **repaired-by-hand**: after the admin fills the values, 1.6.0 runs and succeeds. | MIG-Ace did the right thing: the repair works because the text did not change — there is nothing new to run. |

## Points 5 and 6 — a hurt host and a non-repeatable batch part

`tests/field/mistakes/host-hurt.sh`, run 2026-12-30 on commit e11b232, log `/workspace/logs/host-hurt-final.log`.

| Point | What I played | What happened | Finding |
|---|---|---|---|
| **5. An upgrade that fails at two different parts** — 1.5.0 ships a stock check, 1.6.0 an order-total check, 1.7.0 repairs both | Installation broken at the first part (a book with stock -1); then the admin corrects the first by hand and the second breaks | On the install broken at the first part, the 1.6.0 run fails again at the same first part — the second snippet's check never runs. After the hand correction, 1.6.0 fails at the second part and the ledger holds only the failed part. The repair (1.7.0) runs both floors and both checks, and a third run says the database is up to date. | MIG-Ace did the right thing: the repair fixed both, and nothing new. |
| **6. A non-repeatable batch part, killed with kill -9** — `price_cents = price_cents + 100`, `batch: 500 by id`, 600,000 books, killed after 1.6 s | With batch and without batch, each killed in the middle and restarted | **With batch:** 408,500 of 600,000 books raised at the kill (817 of 1,200 portions; `mig_batch` `last_key 408500, portions 817, rows_changed 408500`); the restart resumed at portion 818 and finished; every book ended at 1100 (raised once), 0 at 1200 (raised twice). **Without batch:** 0 books raised at the kill — the UPDATE is one transaction, nothing is visible until it commits, which is the right result; after the restart all 600,000 at 1100, 0 at 1200. | No row is raised twice. Neither `mig compile` nor `mig test` warns about a non-repeatable batch part; the manual asks the author to write the statement so it can run again after an interruption. |

## Five more stories — `tests/field/mistakes/more-stories.sh`

Run 2026-12-30, log `/workspace/logs/more-stories-final.log` (276 lines, exit 0).
Each story on a fresh project from the bookshop example, three installations
(never-there, lucky, broken) on fresh databases.

| Story | What I played | What happened | Finding |
|---|---|---|---|
| **1. Edited without `changed`** — a repair edits a released snippet's part text but omits the `changed:` key | mig compile, mig test, then the three installations | `mig compile` warns; `mig test` refuses; the three installations end well. | MIG-Ace did the right thing: one line in the table, no finding. |
| **2. Retired, and later parts needed it** — the repair retires the mistaken snippet and ships a new one that drops the leftover constraint and adds a wider one; a later snippet's `when: ran` names the retired part | Three installations; the broken one has `stock = -1` | `mig test` says **Proven with 1 baseline** and prints `broken … ok`. On the real database the repair runs to the end on all three; the constraint ends `CHECK ((stock >= '-10'::integer))` on all three. On broken the `stock = -1` row is still there — the repair fixed the schema, not the data. | Story 2 shows the way out: the repair drops the rule the failed part left behind first, so the broken installation runs to the end. The proof did not see the leftover state; the data mistake stays. |
| **3. A `when` that is true in the wrong installations** — a repair with `when: exists (select 1 from book where price_cents > 1000000)` caps high prices; the condition is on the data, and the data is the same everywhere | Three installations; the repair runs where the condition is true | On **never-there** (nothing was wrong) the repair ran and capped the price (`price_cents=1000000`, log lines 173–178); on **lucky** it ran as meant (lines 163–168); on **broken** the script stops at the failed stock check before the repair part is reached (lines 151–158). | The `when` condition is re-evaluated on every installation; a repair that runs where it should not is a real risk. No new finding — the behaviour is as the manual says. |
| **4. Time zones** — a snippet adds `created_at_tz timestamptz` and `created_date date` to `orders`, filled by casting `created_at`; two databases, same rows, Berlin and New York | Two databases with `timezone` set at the database level; the migration runs on both | Berlin: `created_at_tz=2026-06-16 01:30:00+02`, `created_date=2026-06-15`. New York: `created_at_tz=2026-06-15 19:30:00-04`, `created_date=2026-06-15`. The timestamps differ by two hours; the **dates are the same** for this row (23:30 local in both zones is the same calendar day). The story shows the cast is timezone-dependent but the date difference needs a row near midnight in one zone. | No finding: the behaviour is correct PostgreSQL. |
| **5. Merged late** — two snippets add the same column (`isbn` to `book`); the newer one (20270102) is released in 1.5.0, the older file name (20270101) is merged after 1.5.0 shipped | Three installations; the merge script runs both snippets on top | **never-there** (at 1.4.0): the merge script runs the old snippet (done), then the new one fails (`column "isbn" already exists`). **lucky** and **broken** (at 1.5.0): the merge script fails at the old snippet immediately (`column "isbn" already exists`). `mig test` says **Not proven: 1 of 1 baseline failed**. | MIG-Ace did the right thing: the collision is detected and the release is refused. |
