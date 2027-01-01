---
type: finding
date: 2027-01-01
commit: 4cb41ac (product as of d26ea15)
spec: T13
severity: misleads
status: corrected
---

# With rolling upgrades, the editor checks no name behind a `column-rename`, in that snippet and in all later ones

## What I did

A project with `ha.enabled`, and a snippet with an ordinary rename, as `mig make` writes it. Behind it a part with a wrong column:

```yaml
  - rename-mail:
      column-rename: { table: customer, from: mail, to: email }
      new-column:
        - alter table customer add column email varchar(100)

  - fill:
      do: update customer set aeg = 2 where age is null
```

## What I expected, and why

*Editor support*: "a table or a column that does not exist when a part runs is an error at its name while you type". Without rolling upgrades it is: "The table customer has no column aeg when this part runs. Did you mean age?"

## What I saw

No error. At the rename stands an information:

```text
The names in the parts behind this part are not checked: this part fails in the database of the editor: invalid transaction termination
```

and every snippet that comes after this one says

```text
The names of this snippet are not checked: 20270101-0900-one, part first fails in the database of the editor: invalid transaction termination.
```

So from the first rename on, the best help of the editor is off for everybody, until the next baseline holds the rename. The text gives no hint what to do, and there is nothing that a developer could do: the part is right, and `mig test` runs it.

## How often

Always, with the list `new-column` and without it. I tried eight other kinds of parts in front of the mistake, with and without rolling upgrades: an `update` with `batch`, an index, one with `concurrently`, a unique constraint, a dropped column, `column-set-not-null`, `constraint-add-check`, an ordinary `update`. Behind all of them the names are checked.

## What I think the cause is

The editor runs a part and takes it back, in a transaction. The rename in phases ends transactions of its own, for its copy, and PostgreSQL does not allow that there. The plain rename would bring the editor to the same names.

## The scenario as data

`node tests/field/editors/behind.mjs` with `MIG=<path of mig.mjs>`.

**Tried again on 92dd9a0, 2027-01-01:** right. Behind each of nine kinds of parts the wrong column is found, in the same snippet and in the next one, with and without rolling upgrades, 36 of 36.

Then the editor against `mig test` behind a rename in a project with rolling upgrades, `tests/field/editors/agree.mjs`: the new name, the old one, both, in a condition, in native SQL, in an index, in either phase, in the same snippet and in the next. In 16 of 18 both say the same of the name. In the other two a column of the old name is added again in `finish`: there `mig test` is red for the order of the phases and for a missing test row, which the editor does not look at.
