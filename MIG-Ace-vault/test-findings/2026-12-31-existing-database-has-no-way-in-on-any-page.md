---
type: finding
date: 2026-12-31
commit: c08a25d (product as of d8131a7)
spec: T9
severity: stops a developer
status: new
---

# A database that was in production before MIG-Ace: no page says how its rows get into one that MIG-Ace made

## What I did

I began as every user with an existing application has to: with a database that has tables and rows and no ledger. The bookshop at 1.2.1 without the tables of MIG-Ace, 2,000 orders with 6,000 items; for every tenth order somebody has changed the total by hand.

## What I expected, and why

That `--adopt` is not there yet is decided (question 66), and the script says so. The same decision names the way of the first version: "a new database is created by the script […] and data is imported afterwards". I expected to find that way on a page, or in the message.

## What I saw

The script refuses, and changes nothing, which is right:

```text
ERROR: This schema has objects and no ledger of MIG-Ace: table inventory. Adopting such a database is not available yet. This run changes nothing.
```

It says what does not work and not what does. `first-run.md`, the page for developers, shows `--adopt 1.0.0` with its output as if it worked; that it does not is on the page `status.md` alone. `host/first-install.md` proposes a schema of its own, which is the answer to another question. I found no page with the import.

So I tried it, `pg_dump --data-only` into a database that the script installed:

| How | Result |
|---|---|
| as it is | stops: `duplicate key value violates unique constraint "order_status_pkey"`. The install has brought the reference rows already |
| with `--exclude-table=order_status` | stops: the trigger of `order_item` runs for the copied rows, and in a dump its function does not find `orders`, because `pg_dump` empties the search path |
| with `--disable-triggers` too | **works:** every row, the totals that were changed by hand, the next key of the sequence |

After the third, `migace-runner check` passes, the next release runs, and its check passes too.

**The second row is lucky to stop.** A trigger whose function names its tables with their schema would run, and compute 200 totals again that somebody had changed.

## How often

Every time, on PostgreSQL 18.

## What I think the cause is

The decision has not become a page. What a page needs is little, and it can be tested as the others are:

1. Bring the old database to exactly the schema of a release. How a user finds out that it is exactly that is the open half: `mig` compares two databases of its own and offers no command for one that exists. M7.29 (`migace-runner verify`) will be the tool.
2. `migrate --install` with the script of that release, into a new database.
3. `pg_dump --data-only --disable-triggers --exclude-table=<every table with rows in schema/>`, into it in one transaction (`psql -1 -v ON_ERROR_STOP=1`). `--disable-triggers` needs a superuser, which a host in a cloud may not have.
4. `check`.

And one sentence in the message that names the page.

## The scenario as data

`tests/field/first-hour/import.sh <script of 1.2.1> <script of the release after it>`; it plays the three ways and the next release.
