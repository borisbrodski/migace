---
type: finding
date: 2027-01-01
commit: eab04e0
spec: M7.41-AC-04, retry of 2027-01-01-options-of-a-constraint-are-lost-and-proven
severity: rough
status: in a spec
---

# `mig make` writes `on-delete: set default`, and MigQL does not read it

## What I did

The bookshop. A book points to a publisher, `publisher_id bigint default 1`. The schema file gets `on delete set default` at the foreign key. Then `mig make`.

## What I expected, and why

A part that compiles. [Actions](https://migace.openbrod.org/docs/actions/) lists four values of `on-delete`: `cascade`, `set null`, `restrict`, `no action`. `set default` is not one of them, so I expect a native part, as `mig make` writes it since eab04e0 for `on delete set default (b)`, the form with a column. That one is right.

## What I saw

```text
      constraint-add-foreign-key:
        name: fk_book_publisher
        table: book
        columns: publisher_id
        references: publisher
        on-delete: set default
```

```text
check      the new snippets compile                         FAILED
  ✗ the written snippets do not compile; this is a defect of MIG-Ace. Please report it.
migrations/20270101-2036-book.migql.yaml:18:24: error: Expected "null", but found "default".
```

`mig make` ends with code 3. Good: it sees it itself, at once, and says whose mistake it is. Nothing is proven and wrong. But the message about the value does not name the four that are allowed, and a developer has to find out alone that a native part is the way.

## How often

Every time, with one column and with two. Not when `set default` is taken away or becomes `cascade`.

## What I think the cause is

The list of options that make a part native has `set default` with columns and not the plain one; or the action lacks the value. `on-update` may have the same gap, I did not look.

## The scenario as data

`node tests/field/make/set-default.mjs`, the third of its four plays.
