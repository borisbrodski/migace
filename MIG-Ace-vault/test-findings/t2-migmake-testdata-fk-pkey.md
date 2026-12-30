---
type: finding
date: 2026-12-30
commit: a8e6217
spec: T2
severity: medium
status: in a spec
---

# mig make writes testdata that cannot prove a new table whose primary key is a foreign key

## What I did

I split the bookshop `customer` table into `customer` and `customer_profile` (the new table's primary key is `customer_id`, a foreign key to `customer`, not a sequence id). `mig make --from 1.5.0` generated the two snippets, including testdata for the new table:

```yaml
testdata:
  - table: customer_profile
    fill: all
  - table: customer_profile
    fill: required
```

Then `mig test --project .`.

## What I expected, and why

`mig test` proves the migration by running it on a baseline and inserting the test rows. For a table with an `id` from a sequence, the two fills (`all` and `required`) get different ids from the sequence, so both rows insert cleanly. I expected the same for `customer_profile`.

## What I saw

`mig test` failed:

```text
✗ 20261230-0025-customer-profile, the test row at …:32 failed on baseline 1.5.0
  insert into "public"."customer_profile" ("customer_id", "loyalty_level", "notes")
  values ($1::bigint, 'l'::character varying(10), null) returning *
  ERROR: duplicate key value violates unique constraint "customer_profile_pkey"
```

Both fills generate the same `customer_id` (there is no sequence to draw a different one from), so the second insert collides on the primary key.

Adding a distinguishing `row: { customer_id: 900001 }` / `row: { customer_id: 900002 }` moves the failure one step further: the foreign key to `customer` is violated, because those ids do not exist in `customer`:

```text
ERROR: insert or update on table "customer_profile" violates foreign key constraint "customer_profile_customer_id_fkey"
```

So the generated testdata for a foreign-key primary key cannot prove the migration as written. The developer must hand-write test rows that reference rows which already exist in the parent table, which `mig make` does not do.

## How often

Every time `mig make` generates a new table whose primary key is a foreign key column (a profile, a detail, or an extension table). The generated testdata fails `mig test` with a duplicate key, and the obvious fix (a distinguishing row) fails with a foreign key violation.

## What I think the cause is

`mig make` writes two testdata entries (`fill: all`, `fill: required`) for every new table, the way it does for a table with a sequence id. For a sequence id the two fills differ automatically. For a foreign-key primary key there is no sequence, so both fills produce the same key. `mig make` does not add a `row:` with a distinguishing value, and does not add a parent row to satisfy the foreign key.

## The scenario as data

- Project: `/workspace/scratch/bookshop-split-join` (baseline 1.5.0, schema/ splits customer).
- Snippet: `migrations/20261230-0025-customer-profile.migql.yaml`, part `customer-profile-create-table`.
- `mig test --project .` fails with `duplicate key value violates unique constraint "customer_profile_pkey"`.

## The way out is in the manual

The manual (`test-data.md`, "Refer to other rows") shows how to name a row with `as` and refer to its columns:

```yaml
testdata:
  - table: customer
    as: maria
    fill: all
    row: { name: 'Maria Example', loyalty_level: 'GOLD' }
  - table: customer_profile
    fill: all
    row: { id: maria.id, loyalty_level: 'GOLD', notes: 'Maria profile' }
```

I tried this with two customers (maria and john) and a customer_profile that references
`maria.id` and `john.id`. `mig test` passed: "Proven with 1 baseline." (log
/workspace/logs/c3b-test8.log; the earlier failures are in c3b-test.log through
c3b-test7.log). The FK constraint
was satisfied because the testdata for customer_profile references named customer rows.

The finding is smaller than it was: **what mig make writes does not pass, and the way out
is in the manual.** The developer must hand-write test rows that reference named rows in
the parent table. `mig make` does not do this, but the manual shows how.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. Fresh project
`/workspace/scratch/fk-pkey-retest` (baseline 1.0.0 from examples/bookshop, schema adds
`customer_profile` whose primary key `id` is a foreign key to `customer`). `mig make --from
1.0.0 --no-llm --batch` wrote the snippet with the testdata as the finding describes. **Still
there:** `mig test` failed with `duplicate key value violates unique constraint
"customer_profile_pkey"`; both `fill: all` and `fill: required` generate the same `id`. Hand-
writing testdata with a named customer row and a `row:` that references its `id` made
`mig test` pass.

```text
✗ 20261230-1905-customer-profile, the test row at …:24 failed on baseline 1.0.0
  insert into "public"."customer_profile" ("id", "loyalty_level", "notes") values ($1::bigint, 'l'::character varying(10), null) returning *
  ERROR: duplicate key value violates unique constraint "customer_profile_pkey"
```

Log: `mig test` output above; the project is `/workspace/scratch/fk-pkey-retest`.
