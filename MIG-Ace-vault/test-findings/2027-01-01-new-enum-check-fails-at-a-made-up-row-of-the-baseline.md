---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T10
severity: stops a developer
status: in a spec
---

# From Hibernate 5 to 7, every enum stops `mig test` at a row that MIG-Ace made up itself

## What I did

A project with Hibernate 5.6 makes its first baseline and its first release. Then it moves to Hibernate 7; the entity classes stay as they are. `mig make`, `mig test`.

Hibernate 5 wrote `cover varchar(10)` for an `@Enumerated(EnumType.STRING)`. Hibernate 7 writes `cover varchar(10) check (cover in ('HARD','SOFT'))`.

## What I expected, and why

A proof. Both schemas are Hibernate's own, every row that the application wrote has a value of the enum, and `mig make` wrote the right part.

## What I saw

```text
check      migrated: stopped                                FAILED
  ✗ 20270101-0736-book, part book-add-book-cover-check failed on baseline 1.0.0
    alter table book validate constraint book_cover_check
    ERROR: check constraint "book_cover_check" of relation "book" is violated by some row

The new snippets fail on the baseline. Correct them, then run mig test.
```

The snippet is right and cannot be corrected. The row is one that `mig baseline` made when there was no check yet: `('covercover')`. Nothing says so. What a developer tries next is a data part that "repairs" the rows, such as `update book set cover = null where cover not in ('HARD','SOFT')`. That part is then shipped to every customer, for a row that only the baseline has.

Two ways work, and the message names neither:

- `mig baseline 1.0.0 --replace --rows <file>` with `row: { cover: 'HARD' }`, for each enum of the project, if the release of the baseline can still be built;
- the word in `baselines/1.0.0/1.0.0.sql` changed by hand. Then it is proven at once.

## How often

Always, for each column that gets a check which a generated value does not pass. Played with Hibernate 5.6.15 to 7.4.18, and with the two statements below.

## What I think the cause is

The baseline does not know what the schema of a later release will ask of its rows. But `mig make` knows the check, and that the rows of a baseline of `mig baseline` are generated. It can read a list of values already, as it does for the new test row. So it could name the table, the column and the value, and say that the row is its own; or offer to put a value of the list into the rows that it made.

For a walk of a rolling upgrade there is such a sentence already: "it is about a test row, not about the rows of an installation". Here it is missing.

## The scenario as data

`tests/field/first-hour/year/project-hibernate-5-to-7/` without the key `rows` of its `change.json`, or

```sql
create table book (id bigint primary key, cover varchar(10));
-- next release
create table book (id bigint primary key, cover varchar(10) check (cover in ('HARD','SOFT')));
```

**Played again on 544097e (product as of b8e28a2), 2027-01-02: a correction, and a second shape.**

*The correction.* Above I wrote that `--rows` is a way that works. For a plain table it is not, on 8cfdb90 as well as today. A given row comes **in addition**, the made-up ones are made all the same, also when the file gives both the `all` and the `required` row:

```text
mig baseline 1.0.0 --rows rows.yaml        # book: fill all, row { cover: 'HARD' }; fill required
INSERT INTO public.book VALUES (9223372036854775807, 'HARD');
INSERT INTO public.book VALUES (9223372036854775806, NULL);
INSERT INTO public.book VALUES (9223372036854775805, 'covercover');
INSERT INTO public.book VALUES (9223372036854775804, NULL);
```

So there is **one** way, the word changed by hand in `baselines/1.0.0/1.0.0.sql`. If the file gave both rows of a table, and the command then made none of its own for it, `--rows` would be the way that I took it for.

*The second shape: a text gets the type that it always had in mind.* `varchar` to `jsonb`, `date`, `integer` or `uuid`, with the conversion that `mig make` asks for, `using cast(wishes as jsonb)`:

| | as it comes | the `all` row given | both rows given | baseline edited by hand |
|---|---|---|---|---|
| to `jsonb`, `date`, `integer`, `uuid` | red | red | red | proven |

```text
✗ part reader-change-type-wishes failed on baseline 1.0.0
  ERROR: invalid input syntax for type json
```

ThingsBoard does this twice between 3.5.1 and 3.6.4: `user_settings.settings` from `varchar` to `jsonb`, and `resource.data` from base64 in a `varchar` to `bytea`. A developer who believes the message writes a conversion that swallows a value that is no JSON, and with it loses a customer's value silently.

`MIG= node tests/field/make/text-with-a-form.mjs`
