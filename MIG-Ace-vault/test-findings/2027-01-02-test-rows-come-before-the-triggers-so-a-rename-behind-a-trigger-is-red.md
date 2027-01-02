---
type: finding
date: 2027-01-02
commit: 9e1d2102
spec: T10 (renames), met at a retry
severity: stops a developer
status: in a spec
---

# A column that a trigger names in its body gets another name: the snippet of `mig make` is red, because the proof inserts its test rows before it renews the trigger

## What I did

An ordinary project, without rolling upgrades, and the same with them. `customer.mail` is written in small letters by a trigger `before insert or update`: `new.mail := lower(new.mail)`. The column becomes `email`, and `schema/` has the function and the trigger for the new name. `mig make --batch`, its one decision confirmed, `mig test`.

## What I saw

```text
✗ 20270102-1109-customer, the test row at 20270102-1109-customer.migql.yaml:14 failed on baseline 1.0.0
  ERROR: record "new" has no field "mail"
```

The line 14 is the `testdata` that `mig make` wrote itself. The release is right: on PostgreSQL 18 it goes, and a customer inserted afterwards gets small letters. All eight pairs of plain or rolling, optional or mandatory, and the trigger with its old or an empty old function say the same:

| The snippet | Proof | Server |
|---|---|---|
| as `mig make` writes it, four pairs | **red** | right |
| the function of before emptied in `schema/`, four pairs | **red** | right |
| **without `testdata`**, four pairs | green | right |
| a part `disable trigger user` before the rename, four pairs | green | right |

## What I expected, and why

The proof inserts the test rows when the database is as the customer's application will find it, with the triggers of `schema/`. It inserts them behind the snippets, while the trigger of 1.0.0 still fires, whose column is gone. No customer writes in that moment of an ordinary upgrade.

If the order has to stay, the message could say what it is: "the trigger trg_small of the release before still fires here; leave the test rows out".

## How often

Every time a trigger for inserts names the renamed column in its body. A trigger for updates alone is not met, since the test rows are inserts.

## The way out

Delete the `testdata` from the snippet. For a rename the proof asked for none in my plays. The other way, `disable trigger user`, is worse: nothing switches the other triggers of the table on again.

## The scenario as data

`MIG= RUNNER= node tests/field/make/body-of-a-trigger-names-the-column.mjs`
