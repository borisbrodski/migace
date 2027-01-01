---
type: finding
date: 2027-01-01
commit: 6bcf214 (product as of 5031f46)
spec: T10, two changes in two releases
severity: stops a developer
status: in a spec
---

# A unique constraint on a column that exists stops at the test rows that MIG-Ace wrote itself in an earlier release

## What I did

Release 1.1.0 gives `customer` a column `town`. Release 1.2.0 makes `customer.mail`, which was there from the beginning, unique. Both are written by `mig make`, and nothing is changed by hand.

```sql
-- 1.0.0
create table customer (id bigint primary key, name varchar(50), mail varchar(50));
-- 1.1.0
create table customer (id bigint primary key, name varchar(50), mail varchar(50), town varchar(20));
-- 1.2.0
create table customer (id bigint primary key, name varchar(50), mail varchar(50), town varchar(20), constraint customer_once unique (mail));
```

## What I expected, and why

"Proven". The rows are those of the tool, and *Generated snippets* says: "`mig make` tries every test row before it writes a file."

## What I saw

`mig make` ends with 0, and `mig test` is red:

```text
  ✗ 20270101-1310-customer-2, part customer-add-customer-once failed on baseline 1.0.0
    ERROR: could not create unique index "customer_once"
```

The `fill: all` row of the baseline and the `fill: all` row of the snippet of 1.1.0 have the same made-up `mail`. The message names neither the value nor the rows nor where they come from. The developer looks for two equal addresses in the own data and there are none.

**No way through it that leaves the customers alone:**

| Way | `mig test` |
|---|---|
| the unique constraint is the first change after the baseline | proven |
| as `mig make` wrote it, after a release that touched the table | **red** |
| `row: { mail: 'another@example.com' }` in the snippet of 1.1.0 | **red**, now "on a database of the release 1.1.0": the walk takes the row from the release file |
| the same, committed, and `mig release 1.1.0 --at HEAD` | **red**: the release file "keeps its snippets already" and is not written |
| a new baseline of 1.1.0, beside the old one or in its place | **red**, on the new baseline |
| `mig baseline 1.1.0 --release 1.1.0` | **red** |
| the snippet of 1.1.0 had a `mail` of its own from the beginning | proven, but nobody knew then |
| a part before it that gives equal values another one | proven, and it runs at every customer too |

So the only way is a part that changes addresses at the customers because of two rows that exist in the proof alone. Somebody may want such a part for real duplicates; then it should be their decision and not that of the test rows.

## How often

Every time. It needs no more than one earlier release with a test row for the table, which `mig make` writes for every new column. In the chains of two changes of one column (`chains.mjs`) it came behind a rule (`mandatory`), a check and an index, 3 of 3, and not where the first change altered the made-up value: `capitals`, `longer`, `rename`.

## What I think the cause is

The value of a `fill: all` row depends on the name and the length of the column and not on the row. Two rows of two snippets are therefore equal in every column without a key. If each generated row had something of its own in its texts and numbers, such as a few letters of the name of its snippet, later unique constraints would not meet it. That heals new projects; for release files that exist, the rows of the older snippets would have to be made different while the walk inserts them.

It is the sister of [one value twice into a unique column](2026-12-31-make-writes-one-value-twice-into-a-unique-column.md): there the column was unique already, here it becomes so later. In the table of T10 the line "a field becomes unique" is right, because there it is the first change after the baseline. In a real year it seldom is.

## The scenario as data

`MIG=<mig.mjs> node tests/field/stories/unique-later.mjs`, eleven ways; it needs no runner.

**A real project meets it at once, 2027-01-01, ac82f09** (T14). Spring PetClinic: 1.1.0 makes `pets.owner_id` optional, 1.2.0 makes the name of a pet unique for each owner. `mig test` of 1.2.0 is red, `could not create unique index "unique_owner_pet_name"`, at the test rows of 1.1.0. It is the third of four releases. What helped was a name of its own in the row of 1.1.0, written at the time of 1.1.0, when nobody had a reason to.

**Played again on acdd7ed, 2027-01-02:** right with M7.41-AC-16. All eleven ways of `unique-later.mjs` are proven, also the first two, the change after the baseline and the one after a release that touched the table, without a word by hand.
