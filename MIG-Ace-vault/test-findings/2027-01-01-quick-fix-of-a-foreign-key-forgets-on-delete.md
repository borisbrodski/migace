---
type: finding
date: 2027-01-01
commit: 4cb41ac (product as of d26ea15)
spec: T13
severity: misleads
status: corrected
---

# The quick fix for a foreign key drops `on delete cascade`, and the warning calls it "the same result"

## What I did

Each quick fix applied, and `mig test` as the judge, with the schema that the statement was meant for.

```yaml
  - a:
      do: alter table orders add constraint orders_book_fk foreign key (book_id) references book (id) on delete cascade
```

## What I expected, and why

The warning at this part, in the editor and in `mig compile`: "It checks all rows while nobody can change the table. The action "constraint-add-foreign-key" has the same result without that."

## What I saw

The fix "Use the action "constraint-add-foreign-key"" writes

```yaml
      constraint-add-foreign-key: { name: orders_book_fk, table: orders, columns: book_id, references: book, referenced-columns: id }
```

The statement was proven, and the action is not: `foreign key orders.orders_book_fk: on delete: expected cascade, actual no action`. So `mig test` catches it, if `schema/` is written already. Who corrects the schema after the snippet instead has an application whose deletes fail from then on.

The action can do it: `mig make` writes `on-delete: cascade`. The table of parameters in *Actions* does not have `on-delete`, so nobody finds the way by reading either.

## How often

Always, in a project with and without rolling upgrades.

## The scenario as data

`node tests/field/editors/fixed.mjs 'cascade'` with `MIG=<path of mig.mjs>`, and `HA=1` for rolling upgrades.

Proven after their fix: `column-set-not-null`, a foreign key without `on delete`, a check, a `#` and a colon in a value, a snippet without a uid, `former-names`. Not so good is one more: [[2027-01-01-quick-fix-of-a-check-writes-broken-yaml]].

**Tried again on 23414e6 (repair efc77e4), 2027-01-01:** right. The action written by the quick fix keeps `on delete cascade`, and `mig test` proves it against the `schema/` that has the rule; *Actions* has the parameter `on-delete` in its table now.
