---
type: finding
date: 2027-01-02
commit: 34be1366 (with the correction 5b63899a)
spec: T10, a retry with more around it
severity: misleads
status: in a spec
---

# A trigger that a host switched off is on again when a release replaces it, without a word

## What I did

The host has `alter table book disable trigger keep_price`, or `enable always`, or `enable replica`. Release 1.1.0 changes the trigger in `schema/`, from `after update of price` to `after update of price, title`. No part needs it out of its way: the release only adds a column. PostgreSQL 18, the runner.

## What I saw

| The host had | After the upgrade |
|---|---|
| off | **on** |
| always | **ordinary** |
| for a replica alone | **ordinary** |

Code 0 and a green proof. The dry run says "trigger keep_price on book: would be replaced", and nothing of the state.

Since 5b63899a the same host keeps all three where a part takes the trigger away for a time, also when the release changes it as well: 15 of 15 ([the retry](2027-01-02-trigger-that-a-run-takes-away-stays-away-after-a-stop.md)). Where only the function of the trigger changes, nothing is lost either, 3 of 3. So the host is right in two of three ways to the same new trigger.

## What I expected, and why

The same as in the other way, where the state is kept with the row of the ledger and set again. Or a word in the dry run: "it is switched off now, and would be on".

Where a product changes the trigger on purpose, somebody may want it on again. But a host who switched off a history or a mail, and finds it on after an upgrade that said nothing, learns it from the rows or the mails.

## How often

Every time.

## The way out

Before and after an upgrade: `select tgname, tgenabled from pg_trigger where not tgisinternal and tgenabled <> 'O'`.

## The scenario as data

`MIG= RUNNER= node tests/field/make/what-the-host-set-on-a-trigger.mjs replaced`
