---
type: finding
date: 2026-12-30
commit: 284dc1a
spec: T2
severity: rough
status: corrected
---

# A split or join as a developer with MIG-Ace: the order of the snippets makes the copy hard to place

## What I did

Built a project with a 1.5.0 baseline (now a committed fixture, `split-join-dev/baselines/1.5.0/`).
Changed schema/ to split customer into customer
and customer_profile (moving loyalty_level and notes). Ran `mig make --from 1.5.0
--no-llm --batch`. Edited the generated snippets to add the copy parts. Ran `mig test`,
`mig compile`, `mig release`, then ran the migration on a seeded database. Checked the
checksum of (id, loyalty_level, notes) before and after.

## What I expected and why

I expected mig make to generate the snippets in a sensible order (create the target table
before dropping the source columns), and I expected mig test to pass.

## What I saw

**The order of the snippets is wrong for a split.** mig make generated two snippets:
`20261230-0150-customer` (drop the index and the two columns) and
`20261230-0151-customer-profile` (create the table, add the FK, add the index). The
customer snippet (which drops the columns) comes BEFORE the customer_profile snippet
(which creates the table). For a split that preserves data, the copy must stand between
the create and the drop. The developer must manually reorder the snippets and add the
copy parts.

**The developer must add the copy parts by hand.** mig make writes `! drops data` for
the column drops. The developer must add a part like:
```yaml
- customer-copy-to-profile:
    doc: Copies id, loyalty_level and notes from customer into customer_profile.
    native:
      postgresql: insert into customer_profile (id, loyalty_level, notes) select id, loyalty_level, notes from customer
```
before the drop parts. This is not mentioned in the manual.

**mig test fails** on the customer_profile test data: "The table customer has no row for
the column id of customer_profile. Add a row for it first." (log
/workspace/logs/split-join-test.log). This is the known FK/pkey problem (see
`t2-migmake-testdata-fk-pkey.md`).

**The split preserves the data.** The migration ran with "Done: 8 steps ran" (log
/workspace/logs/split-dev-run.log). The checksum of (id, loyalty_level, notes) was the
same before and after: `1000|0ba744686c0d544f80434240c396069b` (checked against the
database bookshop_split_dev after the play). The loyalty distribution
(BRONZE 324, GOLD 329, SILVER 347) is the same throughout. customer_profile has 1000 rows.

**The join also preserves the data, played with MIG-Ace.** The old version of this
finding said the join preserved the data but proved it with plain SQL (alter table,
update … from, drop table), not with MIG-Ace. The join is now played the way the
developer would play it: a baseline of the split state, `mig make --from` against the
joined schema, the developer fills the copy parts (loyalty_level and notes come back
from customer_profile before the table is dropped), `mig compile`, run (log
/workspace/logs/split-join-dev-run.log). The checksum of (id, loyalty_level, notes) after
the join matches the checksum before the split: `1000|0ba744686c0d544f80434240c396069b`,
and the joined schema equals a fresh 1.5.0 install (catalog comparison, 52 rows). The
whole round trip — split then join — is in `tests/field/t2/split-join-dev.sh`, built from
the committed fixtures beside it.

## What this means

A developer who wants to split a table while keeping the data must:
1. Run mig make and get the snippets in the wrong order.
2. Manually reorder the snippets (create before drop).
3. Add the copy parts by hand (insert-select between create and drop).
4. Work around the mig test failure (the known FK/pkey problem).

The manual does not show how to do this. `data-migrations.md`, `generated-snippets.md`,
`complete-example.md` (closest: a column-to-table move), `developer/index.md`,
`native-sql.md`, `zero-downtime.md`, `fixing-mistakes.md` — none shows a split or a join
with data preservation.

The order of the snippets (one per table) makes the copy hard to place: the copy must
stand between two snippets, but mig make puts them in the wrong order for a split.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. The split and
the join played with `mig make` on a fresh `bookshop_split_dev`, with the runner rebuilt
after the last play. **Still there:** the split runs "Done: 8 steps ran" and the join runs
"Done: 10 steps ran"; the checksum of (id, loyalty_level, notes) is the same before and
after the round trip, `1000|0ba744686c0d544f80434240c396069b`, and the joined schema equals
a fresh 1.5.0 install. The committed baseline fixture is an old-format ledger dump, so the
replay installs 1.5.0 from the release script before running the split.

```text
Done: 8 steps ran.                       (sj-run5.log, the split)
join run: Done: 10 steps ran.            (sj-join2-out.log, the join)
before: 1000|0ba744686c0d544f80434240c396069b
after join (customer): 1000|0ba744686c0d544f80434240c396069b
MATCH: the join preserved the data — full round trip
```

Logs: `/workspace/logs/sj-run5.log`, `/workspace/logs/sj-join2-out.log`.

## Tried again on 31 December 2026

Commit `bd93ee9`, product as of `5874435`, Node 22.22.2, PostgreSQL 18 in Podman. **Corrected.** The part that creates stands before the part that drops, both tables come in one snippet, and a `todo` proposes the copy; the values arrive: `tests/field/make/moves.mjs`, [ten shapes](t9-played.md). What the proposal leaves out is [a finding of its own](2026-12-31-proposed-copy-leaves-out-the-key-of-the-new-table.md).
