---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T12
severity: rough
status: corrected
---

# Three parameters of the script take any value, where the others are checked

## What I did

*Running the script with psql*: every parameter with a right value, a wrong one, and with `yes` in other spellings.

## What I expected, and why

What `dry_run`, `decide_again` and `phase` do: "The parameter dry_run is "true". It takes yes or no.", before the run touches anything. So nobody runs for real who meant to ask.

## What I saw

| Given | What happens |
|---|---|
| `install=YES`, `install=maybe` | Taken for no. The run says "allow the install: the parameter install=yes", to somebody who has just given it. |
| `lock_attempts=many` | The run begins, and stops at the first part: `invalid input syntax for type integer: "many"`. The next run says "The run before this one ended without a word". |
| `replace_objects=maybe` | Taken for no value at all, without a word. |
| `schema=nowhere` | `schema "nowhere" does not exist`, followed by the text of a PL/pgSQL expression. |

One more of the same page. "A user that may only read your tables is enough" for a dry run: that is so if the user may read the tables of the ledger too. Without that right the answer is `permission denied for table mig_meta`, followed by 80 lines of the script.

## How often

Always. Nothing was changed by any of them.

## What I think the cause is

The check of the values was written for the parameters that came later.

## The scenario as data

`PGOPTIONS="-c migace.parameters=<name> -c migace.<name>=<value>" psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql`

Everything else on that page was played and is so: the exit codes 0 and 3; a name given in one of the two places only; the two phases; the dry run, also of a user who may only read and of one without the right for temporary objects; a session that stays open, in which search path, time limits, settings, locks and temporary functions are as before after an install, a dry run and a run; a `.psqlrc` that goes on after errors, without `-X`.

**Tried again on a3dfa99, 2027-01-01:** corrected (53c4908) for `install`, `replace_objects` and `lock_attempts` with a word, a negative number and a fraction; `schema=nowhere` is question 184. One value still passes the check: `lock_attempts=99999999999` stops at the first part with `value "99999999999" is out of range for type integer`, and the next run says "The run before this one ended without a word".
