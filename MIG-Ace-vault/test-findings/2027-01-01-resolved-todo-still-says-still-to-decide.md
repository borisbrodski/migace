---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: misleads
status: corrected
---

# A resolved `todo` leaves "Still to decide" in the script that the customer reads

## What I did

An optional column becomes mandatory, `mig make --batch`, and then what the page *Generated snippets* says: "Replace the `?`, delete the `todo` line, and the build passes."

```sh
node cli/bin/mig.mjs make --no-llm --batch    # price integer -> price integer not null default 1
# the `?` becomes 1, the line `todo:` goes
node cli/bin/mig.mjs test && node cli/bin/mig.mjs release 1.1.0 && node cli/bin/mig.mjs compile --output 1.1.0.sql
```

## What I expected, and why

No word about an open decision: the decision is made. The `doc` of a part is written for the administrator.

## What I saw

`mig make` writes the question twice, into the `todo` and into the `doc`. The page names the `todo` alone, and no command looks at the other. `mig test` is "Proven", `mig release` makes the release, and the migration script has

```text
--   Fills the empty rows of the column book.price. Still to decide: Choose a value for the rows of book that exist.
```

as the comment above the part, and the same text goes into the ledger of the customer's database. The administrator reads before the upgrade that somebody has not decided something about their rows. For a dropped column it is "Still to decide: Copy the rows first if their values move", which is worse to read: it sounds as if values were about to be lost.

## How often

Every time, for every `todo` of `mig make` without `--doc`, and with `--doc full`. One page knows it: *Moving columns to another table* says "delete the `todo` line, and with it the sentence in the `doc` that repeats it". *Generated snippets*, which every `todo` leads to, says only "delete the `todo` line", nine times in its table.

## What I think the cause is

`cli/src/make/parts.ts` appends `Still to decide: …` to the `doc`. Either leave it to the `todo`, or let the build refuse a `doc` with these words as it refuses the `todo`.

## The scenario as data

`node tests/field/odd/odd.mjs 'names plain'` with `KEEP=<folder>`; the line is in `<folder>/0-names-plain/1.1.0.sql`.

**Tried again on c956427, 2027-01-01:** corrected. A rename, a changed type and a new mandatory column: the question stands in the `todo` alone, in none of the `doc` lines and not in the head.
