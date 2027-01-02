---
type: finding
date: 2027-01-02
commit: 57ed5861 (product as of 270fec6e)
spec: T10, a scenario of my own (settings of the host)
severity: loses or damages data
status: in a spec
---

# With `psql` every letter beyond ASCII in the script arrives wrong where the session is not in UTF-8: "BÃ¼cher", code 0, and the check is content

## What I did

A release with three texts that are not ASCII: a data part `update category set name = 'Bücher' where id = 1`, a default `'für später'`, and a comment `'Größe des Regals'`. `mig test` is green. The script is a file in UTF-8. It went to databases on PostgreSQL 18 and 15 with the command of the page *With psql*, `psql -X -q -o /dev/null -d … -f …`, and with the runner.

## What I saw

| Where the character set of the session comes from | Runner | `psql` |
|---|---|---|
| a database in UTF8, no terminal | right | right |
| **a database in `LATIN1`**, nothing set | right | **BÃ¼cher, fÃ¼r spÃ¤ter** |
| **a database in `LATIN9`**, nothing set | right | **BÃŒcher** |
| UTF8, **a terminal with `LC_ALL=de_DE.ISO-8859-1`** | not played | **BÃ¼cher** |
| UTF8, `PGCLIENTENCODING=LATIN1` or `WIN1252` | not played | **BÃ¼cher** |
| a database in `SQL_ASCII` | right | right |

Every wrong line: code 0, no warning, and **`check` of the new release ends with 0**. The fingerprint is stored, so a later run with the runner has nothing to do. The default goes on writing wrong words into every new row.

A `where name = 'Bücher'` in a script read like this would find no row, which follows from the above; I did not play it.

## What I expected, and why

One line at the start of the script, beside the two that are there for `psql`:

```text
\set ON_ERROR_STOP on
\set AUTOCOMMIT on
\encoding UTF8
```

The script knows what it is written in, and `psql` cannot know it. MIG-Ace already takes care that a file of the *project* is UTF-8 and stops at the first other byte ([the finding](2027-01-01-file-that-is-not-utf-8-writes-wrong-letters.md)); here the same letters are lost on the last step. A dump of `pg_dump` says its character set itself, with `SET client_encoding`.

## How often

Every time, in each line of the table, on both versions. It needs a letter beyond ASCII in the script: a value, a default, a comment, a name. Databases in `LATIN1` or `WIN1252` are found where an application is old. On Windows `psql` takes the character set of the system for its session; I had no Windows, and the line with `WIN1252` is its setting and not its play.

## The way out

`PGCLIENTENCODING=UTF8 psql …`: played with a database in `LATIN1`, right. Or the runner. Afterwards there is no way but to repair the texts by hand.

## The scenario as data

`MIG= RUNNER= node tests/field/values/letters-by-psql.mjs`
