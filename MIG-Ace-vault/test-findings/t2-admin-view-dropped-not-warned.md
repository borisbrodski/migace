---
type: finding
date: 2026-12-29
commit: 687f0ad
spec: T2
severity: misleads
status: corrected
---

# A type-change part drops an administrator's view, but status and dry run do not say so

## What I did

On the small variant, a database at 1.5.0 (`bookshop_find_av`), I created an administrator's view on a column that the 1.6.0 upgrade changes:

```sql
create view v_admin_emails as select id, email from customer;
comment on view v_admin_emails is 'Admin view: customer emails, do not drop';
grant select on v_admin_emails to reporting;
```

Then I ran `status`, `migrate --dry-run`, and `migrate --yes` with the 1.6.0 script. I also ran the same script with psql in dry-run mode (`PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" psql -X -q -f migration-script-pg.sql`).

## What I expected, and why

The manual says two things about views that are not in `schema/`:

- "A view that a local administrator created is left alone, and the run lists it" (views-functions-triggers.md:174).
- "An object that is not in your schema folder, such as a view of an administrator, does not come back. The run says so, and writes its definition into the log of the ledger." (views-functions-triggers.md:145).

So I expected `status` and `migrate --dry-run` to mention the view, because the run will drop it. A developer who does the careful thing — a dry run first — would learn of the loss only when it has happened.

## What I saw

`status` says nothing about the view. It lists the three parts to run and says nothing else.

`migrate --dry-run` says:

```text
Views, functions, procedures and triggers: 0 would be created, 0 replaced, 0 dropped, 5 left alone.
Dry run: the phase start has 3 parts to run, the phase finish none. Nothing was changed.
```

The view is not mentioned. "0 dropped" is true at the moment of the dry run, but the run will drop the view.

The run says:

```text
20261229-2308-customer-2, part customer-change-type-email: the view v_admin_emails uses a column that this part changes. It is not in schema/ and does not come back; its definition is in the log.
20261229-2308-customer-2, part customer-change-type-email: the views v_admin_emails go for a time. Those of schema/ are created again at the end of the run.
20261229-2308-customer-2, part customer-change-type-email: done
...
Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 5 left alone.
```

The view is dropped. The summary line says "0 dropped" — the view is not counted as dropped because it was not installed by MIG-Ace.

`mig_log` keeps two events:

```text
view dropped | create view public.v_admin_emails as  SELECT id,
               |     email
               |    FROM customer;
               | grant SELECT on public.v_admin_emails to reporting
views dropped | v_admin_emails
```

The logged text is the `CREATE VIEW` and the `GRANT`, but **not the `COMMENT`**. The logged text can be run as it stands: it recreates the view and the grant. But the comment is lost.

The psql dry run says the same as the runner: "0 would be created, 0 replaced, 0 dropped, 5 left alone. Nothing was changed." The view is not mentioned.

The psql run says the same as the runner: the view is named, dropped, and the summary says "0 dropped".

## How often

Every time a type-change part changes a column that an administrator's view uses. The 1.6.0 upgrade changes `customer.email` from `varchar(255)` to `varchar(20)`, and any view that reads `customer.email` is affected.

## What I think the cause is

The runner and psql count only objects that MIG-Ace installed. An administrator's view is "left alone" in the sense that MIG-Ace does not manage it — but the run drops it anyway because PostgreSQL refuses the type change while a view uses the column. The summary line "0 dropped" is technically correct (MIG-Ace did not drop it), but the view is gone. The `status` and `dry-run` commands do not look at the views that depend on the columns the parts change, so they cannot warn about the loss.

The comment is not in the log because the log keeps the `CREATE VIEW` and `GRANT` statements, not the `COMMENT ON VIEW` statement. An administrator who follows the log recreates the view and the grant, but loses the comment.

## What the log keeps of a view with options, owner and a column list

The same question on a dropped column, and on a view that carries more than a name. On a fresh database at 1.5.0 (`bookshop_find_av3`) I built the view the way an administrator would, with a column list, a security barrier and another owner:

```sql
create view v_admin_emails (id, email) with (security_barrier) as
  select c.id, c.email from customer c;
comment on view v_admin_emails is 'Admin view: customer emails, do not drop';
alter view v_admin_emails owner to reporting;
```

Before the run the catalog holds owner `reporting` and `reloptions = {security_barrier=true}`. The 1.6.0 type-change part drops the view (the same message as above), and `mig_log` keeps only:

```text
view dropped | create view public.v_admin_emails as  SELECT id,
               |     email
               |    FROM customer c
```

So the logged text keeps **neither the column list `(id, email)`, nor `with (security_barrier)`, nor the owner, nor the comment** — only the bare `CREATE VIEW … AS SELECT`. An administrator who runs the logged text back gets a plain view: no security barrier, no column list, owned by whoever runs it. The grant, where there is one, is kept (the earlier case keeps `grant SELECT … to reporting`); the barrier, the list and the owner are not.

The dry run is silent here too: with the 1.6.0 script, `migrate --dry-run` says "0 would be created, 0 replaced, 0 dropped, 5 left alone" and names no view, while the run will drop it. The same silence holds for the dropped-column case (play Pe, `customer.notes`): PostgreSQL alone would refuse to drop a column a view reads, so the run taking the view away is the protection going with it, and neither `status` nor the dry run says so before it happens.

## The scenario as data

- Database: `bookshop_find_av` (small variant, 1.5.0, seeded).
- View: `v_admin_emails` on `customer.email`, with a comment and a grant to `reporting`.
- Release: 1.6.0 (`/workspace/releases/bookshop2/1.6.0/migace/migration-script-pg.sql`).
- Result: the view is dropped, the grant is kept in the log, the comment is not.
- Database `bookshop_find_av3`: the same view with a column list, `with (security_barrier)` and owner `reporting`; the log keeps only the bare `CREATE VIEW … AS SELECT`, without the list, the barrier, the owner or the comment.
## A dropped table fails on a dependent view, and the dry run says nothing

The same silence holds when a migration drops a **table** that an administrator's view reads. On the join database (`bookshop_split`, 1000 rows in `customer_profile`), an administrator's view `v_admin_profile` on `customer_profile`; a `mig make` join generated a `drop table customer_profile` part. The first run **failed**:

```text
20261230-0027-customer-profile, part customer-profile-drop-table: FAILED:
cannot drop table customer_profile because other objects depend on it
```

Unlike a column drop (where the runner drops the view, names it, and keeps the definition in the log), a table drop does **not** drop the dependent view first — the part just fails. The `mig_log` and the run's summary line did not mention the view; the dry run was silent about it too ("5 left alone"). After dropping `v_admin_profile` by hand, the second run succeeded.

The dry run is silent here too: it does not look at the views that depend on the tables the parts drop, so it cannot warn that the run will fail on them. The developer learns of the dependency only when the run has stopped.

The lost data of the join is **not** a finding: `mig make` said "! drops data" and "Removed without confirmation: table customer_profile", and the uniform 'GOLD' for all was the developer's own answer to the todo. The tool worked as designed. A developer who wants to keep the rows writes the split and the join by hand, in the right order (create, copy, then drop); see the play `tests/field/t2/table-split-join-by-hand.sh` and the finding `t2-table-split-join-by-hand.md`.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. The release
script at `/workspace/releases/bookshop2/1.6.0` is the old format (`v_format > 4`), so 1.6.0
was rebuilt with the mig of this commit into `/workspace/releases/bookshop2/1.6.0h` (ledger
format 5); fresh database `bookshop_av_retest` at 1.5.0 (19 steps), seeded, the view
`v_admin_emails` with comment and grant. **Still there:** status and dry-run name no view,
the run drops it and says so; `mig_log` keeps the bare `CREATE VIEW …` without the comment.

```text
dry-run:  Views, functions, procedures and triggers: 0 would be created, 0 replaced, 0 dropped, 5 left alone.
run:      ... part customer-change-type-email: the view v_admin_emails uses a column that this part changes. It is not in schema/ and does not come back; its definition is in the log.
after:    view count: 0     log: view dropped | create view public.v_admin_emails as  SELECT id, email FROM customer;
```

Log: `/workspace/logs/av-retest2.log`.

## Tried again on 31 December 2026

Commit `bd93ee9`, product as of `5874435`, Node 22.22.2, PostgreSQL 18 in Podman. **Corrected.** `tests/field/t2/corrected-again.mjs`, on the baseline 1.0.0 with a view of an administrator on `orders.total_cents`: `status` names the view, the part that takes it away and why, before the run; the dry run and the end of the run name it too.
