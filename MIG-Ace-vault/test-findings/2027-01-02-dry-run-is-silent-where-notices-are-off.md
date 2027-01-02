---
type: finding
date: 2027-01-02
commit: 9e0fdb5 (product as of 3a6c745)
spec: T9 (an idea of my own: servers that somebody else set up)
severity: misleads
status: corrected
---

# In a database with `client_min_messages = warning` a dry run says nothing, and ends with code 0

## What I did

An administrator who does not want the notices of PostgreSQL in the logs writes

```sql
alter database bookshop set client_min_messages = warning;
```

It is in many hardening and tuning lists, for a role, a database or the server. Then a dry run of 1.5.0 on a database at 1.3.0.

## What I saw

| | Notices on | `client_min_messages = warning` |
|---|---|---|
| dry run, `psql` | 9 lines: "the phase start has 4 parts to run, the phase finish 2. Nothing was changed." | **nothing**, code 0 |
| dry run, runner | 11 lines | the line "would change the database …", and nothing behind it, code 0 |
| a run, `psql` | each part, "Done: 7 steps ran." | nothing, code 0 |
| a run, runner and library | each part, "Done" | the first line only |
| once more, `psql` | "Nothing to do." | nothing |

So "six parts are waiting" and "nothing to do" look the same. A part that takes an hour shows no progress, and a run that waits for the lock of another run does not say so. An error is still said, for it is an exception.

## What I expected, and why

*With psql*: "What the script wants to tell you comes as a `NOTICE`, and those you still see." *Running migrations*: "the notices of the database are printed when they arrive." A dry run has no other purpose than what it says.

## How often

Every time, with each of the three programs. No page names the setting.

## What I think the cause is

The script speaks by `raise notice`, and the setting of the session decides what reaches the client. The script sets `search_path`, `lock_timeout` and others for its session and gives them back at its end. `client_min_messages` could be one more of them: any user may set it. Or `raise info`, which PostgreSQL always sends to the client, whatever the setting is.

## The scenario as data

`RELEASES=<releases of releases2.sh> RUNNER= node tests/field/search/silent-server.mjs`

**Tried again on ed52a4aa, 2027-01-02:** right for what the finding is about: a dry run, a run, an installation and a second run say the same lines with `warning` as with `notice`, by the runner, `psql` and the library, and the setting of the session comes back after a run that went well and one that failed. **One piece is left, with `psql` only:** the setting is made behind the lock, so a run that waits for another one is still silent. With `notice` it says "Still waiting for the end of another run …" each time that `lock_report` is over, with `warning` nothing, for as long as it waits. The runner says it in both. Played by `silent-server.mjs`, its second half.
