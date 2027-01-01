---
type: finding
date: 2027-01-01
commit: ac82f09
spec: T14, the sample of JHipster
severity: rough
status: corrected
---

# The message on an unknown function sends the reader to `migql/functions.md`, a file of the repository of MIG-Ace

## What I did

A type gets shorter, and the `todo` asks for the conversion "as using <expression>". I wrote `using left(principal, 50)`.

## What I expected, and why

The message of MigQL, which is good as far as it lists what there is. And an address that a user can open, as other messages have it (`https://migace.openbrod.org/docs/…`).

## What I saw

```text
error: Unknown function "left". A snippet may call: coalesce, count, days, length, lower, max, min,
substring, sum, trim, upper. They are described in the MigQL notes, migql/functions.md. Anything else
belongs in a native part.
```

`migql/functions.md` lies in the vault of the project, not in the package (`npm pack` has no such file) and not on the website. The page with the list is *Statements*. `left(x, 50)` is what one writes here, for a type that gets shorter; "write `substring(x, 1, 50)`" in the message would end the search.

## How often

Every time, for every unknown function.

**Tried again on eab04e0, 2027-01-01:** right. "They are described on the page Statements of the manual, under Values and expressions." Seen for `left`, `replace`, `now` and `concat`.
