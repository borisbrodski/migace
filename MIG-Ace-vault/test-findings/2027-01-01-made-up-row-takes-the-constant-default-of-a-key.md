---
type: finding
date: 2027-01-01
commit: eab04e0
spec: T14, Keycloak 20.0.5
severity: stops a developer
status: in a spec
---

# A made-up row takes the constant default of a key or of a unique column, so the second row collides

## What I did

T14 with Keycloak. Its tables `user_attribute`, `group_attribute` and `resource_attribute` have a key with a constant default: `id varchar(36) default 'sybase-needs-something-here' not null`. The application always gives an id, the default is a leftover of 2016. `mig baseline`, and four releases later `mig make` for a change of `user_attribute`.

The same in small, as `tests/field/make/constant-default.mjs`: a key with `default 'x'`, and a unique column with `default 'x'`.

## What I expected, and why

Two rows with two keys. [Rows that `mig baseline` cannot make](https://migace.openbrod.org/docs/proof-loop/#rows-that-mig-baseline-cannot-make) names what is beyond the command: a check that compares two columns, or that calls a function. A default is not among them, and without the default the command makes two different keys.

## What I saw

| | `mig baseline` | the next `mig make` and `mig test` |
|---|---|---|
| the key has a constant default | one row in place of two, `duplicate key value violates unique constraint` | red, the same message at the test row |
| a unique mandatory column has one | right, one row | red, `t_n_key` |
| a unique optional column has one | right | red, `t_n_key` |
| the key has `gen_random_uuid()` | right | proven |

`mig baseline` names the table and the way, `--rows <file>`. In the snippet the developer has to write `row: { id: 'one' }` into the entries that `mig make` has just written. Both are found in some minutes, so it is rough and no more. At Keycloak it was three tables in the baseline and one snippet of eleven parts.

The reference has the same: `publisher_id bigint default 1 references publisher` takes the 1, there is no publisher 1, and the baseline lacks the full row of `book`. From then on each snippet that changes the foreign key is red with `book has no row with a value in every column`, also one that only takes `on delete cascade` away.

## How often

Every time.

## What I think the cause is

A made-up row leaves a column with a default to the default. That is right for most columns. For a column that is a key, unique, or a reference, a constant is the one value that cannot be right twice.

## The scenario as data

`node tests/field/make/constant-default.mjs`; for the reference `node tests/field/make/set-default.mjs`, the second and the fourth play.

**Added the same day, with Mastodon, and the severity raised from rough:** in a Rails project this is the rule and no leftover. `t.string :username, null: false, default: ''` with a unique index stands at 19 tables, among them `accounts` and `users`, to which nearly all others refer. Every made-up row of them beyond the first collides, and with it the row of the table that refers to it. In `mig baseline` seven tables stayed without a second row or without any. See [[2027-01-01-made-up-rows-do-not-see-a-unique-index]], which comes on top.
