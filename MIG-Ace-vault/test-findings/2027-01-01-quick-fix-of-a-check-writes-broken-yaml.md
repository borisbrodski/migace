---
type: finding
date: 2027-01-01
commit: 4cb41ac (product as of d26ea15)
spec: T13
severity: rough
status: in a spec
---

# The quick fix for a check writes YAML that cannot be read, when the condition has a colon, a `#` or begins with a quote

## What I did

The quick fix "Use the action "constraint-add-check"" on three statements that are right and proven:

```sql
alter table book add constraint book_title_ck check (title <> 'a: b')
alter table book add constraint book_title_ck check (title <> 'a # b')
alter table book add constraint book_title_ck check ('a' <> title)
```

## What I expected, and why

A part that is as right as before.

## What I saw

`check: title <> 'a: b'` on the line of its key, and then two errors: `The action "constraint-add-check" needs the parameter "check"` and `YAML does not allow ": " inside a value that stands on the line of its key. Use a literal block`. The next quick fix, "Move the value into a literal block", repairs it, and the result is proven. So two fixes instead of one, and in between an error that the developer did not make.

One more of this kind, with rolling upgrades: "Move the part to the phase finish" on the first of two parts leaves the second one in `start` behind it, which is an error at the second part. It says well what is wrong, but no fix is offered for it.

## How often

Always with such a condition.

## What I think the cause is

The fix writes the value as it is. `mig make` chooses a literal block where YAML needs one.

## The scenario as data

`node tests/field/editors/fixed.mjs 'a check'`.
