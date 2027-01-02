---
type: finding
date: 2027-01-01
commit: d450c76 (product as of 417b7e4)
spec: T14, Keycloak 26.4.7 to 26.8.4, step 4; T10, key-embedded-id
severity: stops a developer
status: in a spec
---

# A key or a unique constraint that gets one column more has no way through a rolling upgrade, though it is safe

## What I did

T14 with Keycloak as a project with rolling upgrades. In 26.8 the consent of a user can have a parameter, so the key of `user_consent_client_scope` changes from `(user_consent_id, scope_id)` to `(user_consent_id, scope_id, parameter)`, with `parameter … not null default '#N A#'`. The same in `fed_user_consent_cl_scope`.

Then small, in the bookshop: `book_shelf (book_id, shelf_id)` gets `copy integer not null default 1`, and the key becomes `(book_id, shelf_id, copy)`. Once as a primary key, once as a unique constraint.

## What I expected, and why

[Zero downtime](https://migace.openbrod.org/docs/zero-downtime/) says of the changes that the old version cannot bear: "A change with **no** is still possible. It belongs in the finish phase, when the old version is gone."

And this one the old version can bear. What the old key lets in, the wider one lets in as well: two rows that differ in `(book_id, shelf_id)` differ in `(book_id, shelf_id, copy)`. An insert of the old version has the default in the new column and meets exactly the rows that it met before.

## What I saw

| The old key goes, the new one comes | The proof | Why |
|---|---|---|
| as `mig make` writes it: both in `start` | red | `The table book_shelf has the new primary key k. A write of the application may break it.` |
| both in `finish`, as the message advises | red | `The table book_shelf still has the primary key k, which schema/ does not have. A write of the new version may break it.` |
| in `start`, and in `finish` | red | `ERROR: could not create unique index "k"`; between the phases nothing holds equal rows back |

The unique constraint is the same, six plays, six red. Each message is right for a constraint in general, and the two send the developer from one phase to the other and back.

The first is the right one here, and the proof could let it pass. What is left for the developer is to change `schema/`, and so the application, or to give up the rolling upgrade for this release. An escape such as `ha.triggers.allowed`, "I have looked at it", does not exist for constraints, and [`--maintenance`](https://migace.openbrod.org/docs/status/) is not built.

## How often

Every time. It is not rare: a year in the heading of a number, a language beside a text, a tenant in every unique constraint. [T10](t10-played.md) has it as "A composite key gets a part more", no way.

## What I think the cause is

The rule `new-constraint` knows a constraint by its name and its columns, and a new one is new. It does not ask whether a constraint of the older release, which goes in the same phase, already demands more: a unique constraint or a key over a part of the same columns. A foreign key that is made again for its `on delete` passes already. A check that gets wider, `in ('A','B')` to `in ('A','B','C')`, is refused in both phases too; there the third way is open, gone in `start` and back in `finish`, because no row that came between can break it.

## The scenario as data

`node tests/field/make/wider-key.mjs`
