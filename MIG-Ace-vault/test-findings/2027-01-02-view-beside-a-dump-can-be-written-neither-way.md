---
type: finding
date: 2027-01-02
commit: 8a5d3ab (product as of c6eb588)
spec: T14 (a year with Keycloak)
severity: rough
status: corrected
---

# Behind a file of `pg_dump` a view can be written neither with `public.` nor without it

## What I did

`schema/101-schema.sql` is the file of `pg_dump --schema-only`, which MIG-Ace takes as it is. Months later the team adds its first view, in the style of that file, and then in a file of its own, `schema/201-views.sql`.

## What I saw

| The view is called | The dump as it is | Without its line `set_config('search_path', '', false)` |
|---|---|---|
| `public.dear` | `the view public.dear names a schema. A run puts its objects into the schema of the migration; write the name without it.` | the same |
| `dear` | `PostgreSQL refused this statement: no schema has been selected to create in` | goes |

So whoever follows the first message meets the second, which says nothing of the dump. Each `pg_dump` writes the line `SELECT pg_catalog.set_config('search_path', '', false);` near its top, and it is in force in all files behind it too.

The way out is to delete that line. All tables of the dump name their schema, so nothing else changes.

## What I expected, and why

*The desired schema*: a file of `pg_dump` is taken since the correction of [[2027-01-01-schema-file-of-pg-dump-stops-at-restrict]], and it is the first `schema/` of every team that comes with a database.

## How often

Every time, with tables of the project or of others.

## What I think the cause is

The files run in one session, one after the other. MIG-Ace could set the path again before each file, or at least in front of each object that it puts into the schema itself; or the second message could name the line.

## The scenario as data

`schema/101.sql`: `SELECT pg_catalog.set_config('search_path', '', false); CREATE TABLE public.book (id bigint NOT NULL, title character varying(40));` and `schema/201.sql`: `CREATE VIEW dear AS SELECT id FROM public.book;`, then `mig baseline 1.0.0`.

**Tried again on 04c66bf, 2027-01-02:** right. Behind the line as `pg_dump` writes it, a view, a function, a table and a type go without a schema name, in a file of their own and in the same file (`tests/field/make/behind-a-dump.mjs`). The same line by hand, `set search_path = ''` or `select set_config(…)`, still ends in "no schema has been selected to create in"; no dump writes it so.
