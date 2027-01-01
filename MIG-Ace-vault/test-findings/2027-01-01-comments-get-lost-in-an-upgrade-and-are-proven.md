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
