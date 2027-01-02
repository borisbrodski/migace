---
type: finding
date: 2027-01-02
commit: 6c646d2a (product as of 9ff06c15)
spec: T6, T9 (an idea of my own)
severity: loses or damages data
status: in a spec
---

# With `force row level security` a run sees no row, changes none, drops the old column and ends well: every value is gone

## What I did

One database for many tenants, as it is often built. Each session names its tenant, and PostgreSQL shows it the rows of this one, **also to the owner of the table**:

```sql
alter table book enable row level security;
alter table book force row level security;
create policy own on book using (tenant = current_setting('app.tenant', true));
```

The user that migrates is the owner of the tables and no superuser, as the page on rights has it. Three books of two tenants. Then an upgrade, with the runner, on PostgreSQL 18.

## What I saw

The run names no tenant, so the policy shows it no row. PostgreSQL gives no error for that.

| The release | The proof | The run | After it |
|---|---|---|---|
| **`isbn` becomes `code` in two phases** | green | `start` 0, `finish` 0 | **`code` is empty in every row, `isbn` is dropped** |
| **`code` is filled from `isbn`, and `isbn` goes** | green | 0 | **the same** |
| `update book set isbn = upper(isbn)`, in one statement or with `batch` | green | 0 | nothing is changed, and the part counts as done for good |
| empty values are filled, then the column is mandatory | green | 1, "contains null values" | stopped, nothing lost |

The new look of `finish` whether the two columns differ (9ff06c15) does not help: it does not see the rows either.

**`verify-after` does not help either.** The copy with `verify-after: - none: book.code is null and book.isbn is not null`, as the page on moving columns advises, ends with 0 and loses the values: the check sees no row, so none is wrong. A developer who did everything right has no protection.

With `enable row level security` alone, without `force`, the owner sees every row, and all are right.

## What I expected, and why

That a run reaches every row or stops. A green proof and the code 0 twice, and the values of all tenants are gone; only a backup brings them back.

## How often

Every time, for each table with `force row level security` and a user that is neither superuser nor has `bypassrls`. The policy may come from a native part of the project or from the host. The proof cannot see it: its database belongs to a superuser.

## The way out, and what I think the repair is

PostgreSQL has a setting for this, and `pg_dump` uses it for the same reason: with `row_security = off` a statement whose rows a policy would hide ends with an error. I gave it to the role (`alter role shop set row_security = off`) and played all of them again:

```text
ERROR: query would be affected by row-level security policy for table "book"
  Hint: To disable the policy for the table's owner, use ALTER TABLE NO FORCE ROW LEVEL SECURITY.
```

All stop before anything is lost. So one line more where the script sets its session would turn the loss into a sentence. With `alter role shop bypassrls`, which a superuser gives, all are right. The page of the host about rights names neither.

Until then a host with such tables has to set one of the two before a run.

## The scenario as data

`MIG= RUNNER= node tests/field/values/rows-that-the-owner-does-not-see.mjs`: six changes under four settings.
