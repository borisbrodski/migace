---
type: finding
date: 2027-01-02
commit: d1fccef (product as of eeb550e)
spec: T14, T7
severity: misleads
status: corrected
---

# A function with `security definer` that a run takes away for a time comes back with the owner of the run, and runs with that one's rights

## What I did

An administrator gave three objects of `schema/` to a role with few rights, which is how a function with `security definer` is meant to be used:

```sql
create role keeper;
alter view cheap owner to keeper;
alter function named(text) owner to keeper;      -- security definer, returns setof cheap
alter function counted() owner to keeper;        -- security definer, begin atomic
```

The next release makes a column of the table longer. The run drops the view and the functions before it and creates them again.

## What I expected, and why

*Views, functions and triggers* promises the permissions: "creates it again at the end of the run, with the permissions it had". For an object that is **not** in `schema/` the log keeps "its options, its owner, its comment and its permissions". So I expected the owner here too, or a line of the run that it is another one.

## What I saw

```text
before   cheap keeper,   counted keeper (security definer),   named keeper (security definer)
after    cheap postgres, counted postgres (security definer), named postgres (security definer)
```

The run says that the three go for a time and come back. It does not say that the owner changed. Until then a caller of `named` got the rights of `keeper`; now of the user that migrates, who owns every table, and where the script is sent by a superuser, of that one. A view reads its tables with the rights of its owner as well.

| | kept |
|---|---|
| the rights of other roles | yes |
| `with grant option` on them | **no**, as in [[2026-12-31-log-of-a-taken-view-does-not-bring-all-back]] |
| the owner | **no** |
| a comment, a `cost` or `rows` that the administrator set | no, `schema/` decides, which is right |

A view or function that is replaced without being dropped keeps its owner, so it depends on the release whether an installation has this.

*The desired schema* lists "Owners and permissions" as not compared, so the proof is silent by design. This is about what the run does to a database.

## How often

Every time that such an object goes for a time. It was so for views before. Since eeb550e it meets functions that return the rows of a view too, for which the upgrade stopped until then.

## What I think the cause is

The run reads the grants before the drop and writes them again, and not `pg_class.relowner` and `pg_proc.proowner`. `alter … owner to` at the end needs that the migrating user is a member of that role; where it is not, it could not have dropped the object either, unless it owns the schema. Then a line in the output would do.

## The scenario as data

`MIG= RUNNER= node tests/field/make/owner-after-a-run.mjs`, and the rights in `function-comes-back.mjs`.

**Tried again on 8a5d3ab, 2027-01-02:** right. The view and both functions come back to `keeper`. `with grant option` was lost in the first play because the owner changed; the rights of `shop_app` and `auditor` come back, and for `auditor` still **without the grant option**: `auditor=X*/keeper` before, `auditor=X/keeper` after.

I tried the trap in it: a user that owns the schema may drop what belongs to `keeper`, and may not give it back unless it is a member of that role (`owner-without-the-right.mjs`, PostgreSQL 15 and 18). The run goes through and says `The owner is not given back, and the object belongs to shop now: alter view public.cheap owner to keeper was refused. Run it as a member of that role.` That is what a host needs. One word of it is wrong in one case: where the user is a member, and `keeper` lacks `create` on the schema, the advice does not help; the reason that PostgreSQL gave is not shown.
