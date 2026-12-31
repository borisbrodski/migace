---
type: finding
date: 2026-12-31
commit: 404907f (product as of e4461cf)
spec: T8
severity: misleads
status: in a spec
---

# PostgreSQL names the row at which a part failed, and the output leaves it out

## What I did

The bookshop at its newest release on PostgreSQL 18.7 (Podman), with two customers who have the same email address. Then a script with one more snippet: `alter table customer add constraint uq_customer_email unique (email)`. With the runner and with `psql`.

Then the same for 21 kinds of parts that an old row can break, in a project without rolling upgrades and in one with them (`tests/field/search/bad-rows.mjs`, 42 plays).

## What I expected, and why

T8, P12: "Where a real row breaks a part, the message names the part and the rows." The page `host/upgrade-failed.md` tells the administrator to send the lines from `FAILED` on, because "they hold the step and the error of the database", and to "add the rows that the statement met".

## What I saw

The runner and `psql`:

```text
ERROR: 20261231-0900-one-email, part one-email: could not create unique index "uq_customer_email"
```

The ledger, in the same moment:

```text
error_message | could not create unique index "uq_customer_email"
error_detail  | Key (email)=(ada@example.org) is duplicated.
```

So the administrator searches for a row that PostgreSQL has named. Neither the output, nor `status`, nor the page says that `mig_part_run.error_detail` has it.

| What the row breaks | PostgreSQL names the row | Printed | In the ledger |
|---|---|---|---|
| Foreign key, by statement and by action | yes | no | yes |
| Unique constraint or index, one transaction | yes | **no** | yes |
| Unique constraint or index in a project with `ha.enabled` (built outside a transaction) | yes | yes | **no** |
| A check that stands already; null for a mandatory column | yes | no | yes |
| `insert` with a key that is there; `delete` of a row that is still used | yes | no | yes |
| A text that is no number | yes, its value | yes | yes |
| New check, `not null`, shorter type, value too long, division by zero, native SQL | no | no | no |
| The same division in a part with `batch` | no | no | the portion: `id > 2 and id <= 900001` |
| `verify-before`, `verify-after`, `expect-rows` | no | no | no; for the checks see [the finding of 28 December](2026-12-28-failed-check-names-no-rows.md) |

The part was named in 42 of 42 plays. After the row was repaired by hand, the same script came to its end in 42 of 42.

## How often

Every time. In 8 of the 21 kinds PostgreSQL gives the row in the detail of its error. In 14 of these 16 plays the output leaves it out, in the other 2 the ledger does.

## What I think the cause is

The error is caught in the script, which keeps `pg_exception_detail` in the ledger and raises a new error with the message alone at the end. For a statement outside a transaction the runner sees the error of PostgreSQL itself and prints it whole, but tells the script only its code and its message (`tellTheError`), so there the ledger lacks the detail.

A detail can hold values of customers, as the address here. If it is left out of the output for that reason, a sentence that says where it stands would do: the ledger has it.

## The scenario as data

`tests/field/search/bad-rows.mjs`; with `SHOW=1` it prints what was said and what the ledger holds.
