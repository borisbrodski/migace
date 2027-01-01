---
type: finding
date: 2027-01-01
commit: a3dfa99
spec: T12
severity: misleads
status: in a spec
---

# Thirteen kinds of comment reach a fresh install and no upgrade, and the proof does not say so

## What I did

While I retried [[2027-01-01-comment-on-a-new-materialized-view-is-not-written]], the comment on a *column* of the view had no part. So I took a schema with one object of each kind and added a comment to everything that can have one, 21 comments, and nothing else. Then one database was installed at 1.0.0 and upgraded to 1.1.0, and another one was installed at 1.1.0.

## What I expected, and why

*The desired schema* lists "Comments on tables and columns" under *Compared*. The comments on other objects are in neither column of that table. So I expected either a part for them, or a line `not compared: …` as for a composite type: "They are not compared, so the proof cannot see a difference in them. `mig compile` and `mig test` say so".

## What I saw

The fresh install has all 21. The upgraded database has three: the table, the column of the table, the materialized view.

| The comment is on | After the upgrade | What `mig make` and `mig test` say |
|---|---|---|
| a table, a column of a table, a materialized view | there | a part, proven |
| a view, a function, a procedure | missing | `comment: expected c-view, actual nothing`; this is [[2027-01-01-comment-on-an-old-view-has-no-way]], a function and a procedure too |
| a composite type and its column | missing | `not compared: composite type dims` |
| a column of a materialized view, an index of a materialized view | missing | nothing |
| a column of a view | missing | nothing |
| a trigger | missing | nothing |
| an index, a check, a unique constraint, a foreign key, a primary key | missing | nothing |
| a sequence, an enum, a domain, extended statistics | missing | nothing |

A release with only the thirteen comments of the last five rows was played too. `mig make`: "Nothing to generate: the snippets reach schema/." `mig test`: "compared: A = B", "Proven with 1 baseline."

## How often

Always. Nothing but the comments is different, so no application notices it. Somebody does who reads the comments with a tool, and then only at the customers that have upgraded.

## What I think the cause is

The model keeps a comment for some kinds of objects and not for the others, and nothing says which ones it has passed over. A fresh install runs the files of `schema/` as they are, so they get there. Either the model learns them, or one line `not compared: comment on an index, …` names them, and the table of the page does too.

## The scenario as data

`tests/field/odd/comments/base.sql` is `schema/` of the release 1.0.0; `base.sql` and `comments.sql` together are `schema/` of 1.1.0. `mig make`, `mig test`, both releases compiled. Afterwards in both databases: `select description from pg_description where description like 'c-%' order by 1`.

**Played again on 417b7e4 (M7.41-AC-08), 2027-01-01,** although the status is still "in a spec". `tests/field/make/comments.mjs`, 18 kinds, each new, changed, taken away, with a new object, and beside a rename of the table, 102 plays, all comments of the upgraded database against those of a new one. The text has an apostrophe, a double quote, `--`, `$$`, an `ä` and two lines.

Right in every play: a table, a column, a primary key, a unique constraint, a check, a foreign key, an index, a sequence, a materialized view, an enum, a domain. 75 plays. A rename of the table keeps the comments of all of them.

Red, and so not silent: a view, a function, a procedure, a trigger that are there already, 14 plays; this is [[2027-01-01-comment-on-an-old-view-has-no-way]] and M7.41-AC-09. One more red one is the play itself, which takes a `todo` away without an answer.

**Proven, and different still:** the columns of a view, which the journal names as open; and two kinds that neither this finding nor the journal has:

| | New, changed, taken away |
|---|---|
| `comment on constraint ck_isbn on domain isbn13` | the upgraded database keeps what it had, "Proven"; with a new domain too |
| `comment on schema public` | the same |

**Played again on 42e6958, 2027-01-01:** the comments of view columns, triggers, functions and procedures are right now, but for one that is taken away from a function, [[2027-01-01-comment-taken-from-a-function-stays]]. Still proven and different: the comment of a constraint of a domain, new, changed and taken away.
