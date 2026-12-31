---
type: finding
date: 2026-12-31
commit: da76377 (product as of e4461cf, with AC-05 of M7.28)
spec: T5
severity: misleads
status: in a spec
---

# `mig make` writes the same value into both test rows where a check gives the value and the column is unique

## What I did

The bookshop with one more table in `schema/`, then `mig make new-table --single-snippet --batch --no-llm` and `mig test`:

```sql
create table customer_address (
  customer_id bigint not null,
  kind        varchar(10) not null,
  street      varchar(100),
  primary key (customer_id, kind),
  constraint fk_a foreign key (customer_id) references customer,
  constraint ck_kind check (kind in ('home', 'work'))
);
```

## What I expected, and why

`generated-snippets.md`: "`mig make` tries every test row before it writes a file." And M7.28-AC-05, new in this product, has just made the rows of such tables differ where the key is a foreign key.

## What I saw

`mig make` ends with code 0 and says that the new snippets reach `schema/`. It wrote:

```yaml
testdata:
  - table: customer_address
    fill: all
    row: { kind: 'home' }
  - table: customer_address
    fill: required
    row: { kind: 'home' }
```

`mig test`: `duplicate key value violates unique constraint "customer_address_pkey"`. With `'work'`, the other value of the check, in the second row, everything is proven.

## How often

Every time. Sixteen shapes of a table, each in a project of its own:

| Shape | Result |
|---|---|
| key of a reference and a kind with a check | **the same value twice** |
| key `name` with a check of a list, no reference | **the same value twice** |
| `unique (code)` with a check of a list | **the same value twice** |
| `unique (no)` with `check (no between 1 and 9)` | **the same value twice** |
| one column that refers to two tables, `customer` and `book` | `mig test` fails at the second foreign key: the row points to a new customer, and no book has that number |
| two references to `customer` and `check (customer_id <> friend_id)` | `mig make --batch` names the check and writes no file, as its page says |
| a key of a reference and a kind without a check, or a boolean; a unique index for some rows only; `nulls not distinct`; a chain of three keys; a composite reference; three references; a reference to a reference table, or to a unique column that is no key; a tree in one table | proven |

## What I think the cause is

The value comes from the check, "the first value of a list, a number at the bound of a range", for each row alone, and each row seems to be tried alone too. AC-05 leaves out a key with a column that is no foreign key, because its generated values differ; a check takes that difference away.

## The scenario as data

The table above, added to `examples/bookshop/schema/`. All sixteen: `node tests/field/make/shapes.mjs`.
