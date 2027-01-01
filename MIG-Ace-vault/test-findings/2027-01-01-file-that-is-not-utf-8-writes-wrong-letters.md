---
type: finding
date: 2027-01-01
commit: 7595528 (product as of b268470)
spec: T5
severity: loses or damages data
status: in a spec
---

# A file that is not UTF-8 is read all the same: "Müller" becomes "M�ller" in the database of the customer, and all is proven

## What I did

A schema file and a snippet in Latin-1 (ISO 8859-1), as older editors on Windows write them and as the collected SQL scripts of an old project often are:

```sql
town varchar(20) default 'Köln' not null
```

```yaml
- name-of-the-unknown:
    do: update author set name = 'Müller' where name is null
```

Then `mig make`, `mig test`, `mig release`, `mig compile`, and the upgrade of a database with one row.

## What I expected, and why

An error that names the file and the line: a letter that cannot be read is no letter to guess at. PostgreSQL does it that way, with `invalid byte sequence for encoding "UTF8"`. Here the file never gets to PostgreSQL as it is.

## What I saw

```text
mig make writes: do: alter table author add column town varchar(20) not null default 'K�ln'
mig test: Proven with 1 baseline.
Done: 2 steps ran.
the row of the customer: M�ller, K�ln, bytes 4defbfbd6c6c6572
```

No command said a word: `make`, `test`, `release`, `compile`, the runner. `ef bf bd` is the sign for a letter that could not be read. It is the same for every such letter, so **nobody can find out from the database which letter it was**, and there is no way back but the backup.

The proof cannot see it: both sides read the same file in the same wrong way.

## How often

Every time, PostgreSQL 18. The website does not say which encoding the files of a project have; I found no mention of UTF-8.

## What I think the cause is

The files are read as UTF-8 with the default of Node, which puts U+FFFD in place of what it cannot read. A strict reading (`new TextDecoder('utf-8', { fatal: true })`) ends with an error at such a byte. Somebody who has U+FFFD itself in a file, in valid UTF-8, is not touched by that.

It concerns every file that is read: `schema/`, snippets, `baselines/`, files that `native` points at. I played the first two.

## The scenario as data

`MIG=… RUNNER=… tests/field/odd/latin-1.sh`
