---
type: finding
date: 2026-12-31
commit: 073e645 (product as of b7063b8)
spec: T9
severity: misleads
status: in a spec
---

# Rows that every new database needs are missing in one, and the check that the page names is not built

## What I did

A release brings a table `genre`, and a part inserts its two rows, as the bookshop does with `order_status`. Then an upgraded database and a new one, both at that release.

## What I expected, and why

*New and existing databases*, "Rows a new database needs": the same rows also belong in `schema/`, the table goes under `reference-tables` in `migace.yaml`, and "If the snippet and the schema file ever disagree, the build fails and shows the rows that differ."

## What I saw

| | `mig test` | The upgraded database | A new one |
|---|---|---|---|
| the rows are in the snippet alone | **Proven, no word** | two rows | **none** |
| the rows are in `schema/` too, and nothing in `migace.yaml` | Proven | two rows | two rows |
| as the page says, with `reference-tables` | `the setting "reference-tables" is not built yet` | | |

So who forgets the second place ships a release whose new installations have an empty table, where the application expects its rows. The page and *Configuration* offer the check for that as if it were there.

## How often

Every time; PostgreSQL 18.

## What I think the cause is

That the setting does not exist is known (M5.1). What is new here is how it meets a user: the pages do not say so, and without it nothing notices the difference.

A smaller help than the setting would do for a start: `mig test` has both databases side by side, the migrated one and the installed one. Where a snippet inserts rows into a table with fixed values, and that table is empty after the install, a note can say so and name the page.

## The scenario as data

`tests/field/conditions/reference-rows.sh forgotten`, `… not-listed`, `… as-the-page-says`; three more ways are there for the day on which the setting is built.

**Tried again on 24df3e3 (M7.39-AC-12), 2027-01-01:** the case of the finding is right: `mig test` warns, and the warning says what to write and where. *Configuration* and *New and existing databases* no longer promise `reference-tables`. I asked it 23 times (`tests/field/values/rows-of-a-new.mjs`):

| | |
|---|---|
| **Warns, and should** | rows by MigQL and by `native`, into a new and into an old table, `on conflict do nothing`, a name in quotes |
| **Silent, and should be** | the rows are in `schema/` too, or some of them; copied from a table of the application; a table that goes again; a helper table; the words in a comment or in a text |
| **Silent, and the new database has no rows** | `insert into public.state`; `INSERT INTO STATE` in capitals; `insert … select 'new', 'New'` and `select * from (values …)`; `merge`; a `do` block; `create table … as`; **a table that a later part renames** |
| Warns without need | rows that a later part deletes again; an insert with a `when` that is false in a new database |

The two that a careful developer meets: the schema in front of the name, which is what one writes in `native`, and the rename. In both the sentence of the page, "inserts rows with fixed values into a table", is fulfilled and the warning stays away.
