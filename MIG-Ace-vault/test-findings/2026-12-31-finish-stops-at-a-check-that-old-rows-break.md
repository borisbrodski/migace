---
type: finding
date: 2026-12-31
commit: 0c71893 (product as of 0bb042b)
spec: T7
severity: breaks an upgrade
status: in a spec
---

# `finish` stops at a new check that rows of the old version break, and all was proven

## What I did

A column allows another set of values from the next release on, as when a constant of an enum gets another name, `GOLD` to `PREMIUM`:

```yaml
- drop-check:
    do: alter table customer drop constraint customer_email_check
- convert:
    do: update customer set email = 'PREMIUM' where email = 'GOLD'
- new-check:
    phase: finish
    constraint-add-check: { … check: email <> 'GOLD' }
```

The old version cannot live with the new check, so it is in `finish`, as the page asks. Between the phases the old version writes `GOLD` twice more, an update and an insert.

(My column is called `email` and the checks are `<> 'PREMIUM'` before and `<> 'GOLD'` after, because the first baseline of a project cannot make rows for `in (…)`; that is a finding of its own.)

## What I expected, and why

That the proof stops me. It does so for the same pattern with a mandatory column: rows filled in `start`, `column-set-not-null` in `finish`. There the walk fails with "is violated by some row", and it is right.

## What I saw

`mig test` says "Proven". On the server `start` ends well, and then:

```text
finish: ERROR: 20270101-0900-change-1, part new-check: check constraint "customer_email_check" of relation "customer" is violated by some row
```

This happens at the point of no return, when no old instance is left. Nothing is lost: the new release starts on this database (`check` says up to date), and after the rows were converted by hand, `finish` went through. But the person at the upgrade is a host, who does not know what `GOLD` was to become.

| | `mig test` | `finish` |
|---|---|---|
| converted in `start` alone | **Proven** | **stops** |
| converted once more in `finish`, before the check | Proven | goes through, all values right |

## How often

Every time: PostgreSQL 18 (three times) and 15 (twice).

## What I think the cause is

The walk writes a row of the old version between the phases only with values that are generated or stand in the `testdata`. An empty value is among them, so the mandatory column is found. A value that the old check allows and the new one refuses is not.

The two checks are in the project. Where a part of `finish` adds a check to a column that the old release has, the walk can ask whether the old version may write what the new check refuses: it has a check of its own there, or none. For `in (…)` lists, which is what Hibernate writes for an enum, the difference of the two lists is the value to insert. Where the walk cannot tell, a note at the part would do: "rows that the older version writes until `finish` have to pass this check; convert them in `finish` too".

The value of M7.35-AC-01, which the old version writes and which is looked for afterwards, finds this only if it is one that the new check refuses.

## The scenario as data

`node tests/field/values/both-write.mjs enum-constant-renamed enum-constant-renamed-converted-again`

**Tried again on ba7c559 (M7.39-AC-10), 2027-01-01:** right for the enum constant that the finding is about, when the check is a list as Hibernate writes it, and for most of what I put beside it. My own scenario below, with `<> 'PREMIUM'` before and `<> 'GOLD'` after, is still proven and still stops at `finish`; it has the note now. Eighteen kinds of check, each healed in `start` alone and healed in `finish` too, and four that refuse nothing (`node tests/field/values/checks-later.mjs`):

- **Found by a row that the walk writes:** a value of a list that gets another name or goes, a range that gets smaller in two ways of writing it, a number above zero, a `numeric`. Healed in `finish` too, each is proven.
- **Not tried, and a note says so:** a list where there was no check, one forbidden value, another forbidden value, not empty, a length, a regular expression, `lower(s)`, a date, a boolean. The note says plainly that "the proof could not make a value of s that the release allows and the check refuses". That is enough to know where to look.
- **Silent: a check over two columns**, `s >= t`. Proven, without the note. The older version can write such a row as easily as any other.
- The note stays when the rows are healed in `finish` too, and for `length(s) <= 9` on a `varchar(9)`, where nothing can be refused. After the second release nobody reads it any more; I would be content with it where no part of `finish` changes that column before the check.
