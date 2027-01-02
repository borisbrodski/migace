---
type: finding
date: 2027-01-02
commit: ebe433fa; made by the repair 37df82f9 for one of the two cases
spec: T14, a retry from a neighbour
severity: loses or damages data
status: new
---

# Where a trigger changes a value as it is written, the proof no longer asks for it, and a loss between the phases is "Proven"

## What I did

The case of the page `moving-columns.md`: `customer.mail` moves to the new table `contact`, in a project with `ha.enabled`. The team copies in the phase `start` alone, the mistake that the proof of M7.35 is there for. Version 1.0.0 has a trigger on `customer` that changes the mail a little as it is written. On the server version 1.0.0 then writes between the phases: Anna gets another mail, and Cem is new.

## What I saw

| The trigger of 1.0.0 | The loss on the server | `mig test` before, 34be1366 | `mig test` now, ebe433fa |
|---|---|---|---|
| none | both writes | red | red |
| `lower(new.mail)` | both | red | red |
| `trim(new.mail)` | both | red | red |
| `left(new.mail, 20)` | both | red | red |
| a trigger on `name` alone | both | red | red |
| **`'m:' \|\| new.mail`** | both | red | **Proven** |
| **`upper(new.mail)`** | both | **Proven** | **Proven** |

`start` and `finish` end with 0. For the word in front:

```text
customer.mail before finish:  1=m:New@Example.com  2=m:Ben@Example.com  3=m:Cem@Example.com
contact.mail after finish:    1=m:Anna@Example.com 2=m:Ben@Example.com
```

The old mail of Anna is back, Cem has none, and the column that had the right values is gone.

The repair is right in what it was made for: [`updated_at` with a trigger](2027-01-02-time-that-a-trigger-sets-can-never-be-renamed-in-a-rolling-upgrade.md) is proven now. And with the copy made again in `finish`, every line is green and no value is lost; the word in front was red there before, without need.

## What I expected, and why

Red in both lines. The journal says "So what the trigger wrote is not followed; the older version does not keep the value that was asked for either." That holds for the value that the proof wrote. But the column does hold a value after the write, the one that the application reads, and that one is lost.

The proof asks the column right after its write already. It could look for what it finds there, in place of what it wrote: `m:…` and the capitals would be found or missed like any other value, and the time of `updated_at` too, because the trigger of MIG-Ace carries it on.

## How often

Every time, for a trigger that changes the value which the proof writes. Small letters and trimmed blanks change nothing in that value and are seen. Others of the kind, which I did not play: a hash, a number brought into one form, an encrypted value, a slug.

Where the whole column is renamed with `column-rename` nothing is lost; this is about a copy that the team writes.

## The way out

The copy once more in the phase `finish`, as the page says. Nothing tells the team that it is missing.

## The scenario as data

`MIG= RUNNER= node tests/field/make/lost-behind-a-trigger.mjs`
