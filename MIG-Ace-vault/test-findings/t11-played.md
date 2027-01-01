---
type: played
date: 2027-01-01
commit: b268470 and the four builds before it on the same day
spec: T11
---

# What is new, played

Of [T11](../test-specs/t11-what-is-new.md) the last section, "The corrections of the last two days", is played. M7.29, M7.36, M7.37 and M7.38 wait until they are built; beside them the parts of M7.39 came in during the day, and each was tried on the build that brought it.

## The corrections

| What the spec asks | Played with | What I saw |
|---|---|---|
| A refusal changes nothing | `tree/every-refusal.mjs`: 18 refusals by the runner, `psql` and the library, 49 plays, PostgreSQL 15 and 18. Catalog, rows, rights, settings, sequences and ledger before and after, then the start of the installed application, then the move that is allowed | **right in all 49.** A refused run leaves one line with the outcome `refused` in the ledger, and its words in the log. But one run that ought to be refused is not: [the script of another product](2027-01-01-script-of-another-product-says-nothing-to-do-and-locks-the-owner-out.md) |
| A migration gives way to the application | `t3/one-deadlock.mjs`, `t3/deadlocks.mjs`: 2 and 13 plays, up to 3,850 transactions a second, a row that every transaction changes | **right**: [no deadlock, no lost transaction](2026-12-31-start-and-the-application-end-in-deadlocks.md) |
| A setting reaches the session of the run alone, and the runner refuses a pooler | `poolers/every-command.sh`, `poolers/what-stays.mjs`: PgBouncer 1.24.1 in three modes, `psql` through two | **right**: [`status` leaves nothing](2026-12-31-status-through-a-pooler-makes-the-application-read-only.md). `psql` cannot be refused, and the page warns. PgCat, Odyssey, Pgpool and `--pooler-in-session-mode` were not played again |
| One try for a table lasts half a second | `t3/upgrade-under-load.sh` in the cluster, a report of 45 seconds, twice | **right**: [p99 50 and 160 ms, it was 4099](2026-12-31-start-behind-a-report-stops-the-application.md) |
| A part that the ledger does not know is a new part | `mistakes/renamed-half-done.sh`: eleven repairs of a snippet that stopped in the middle | **right**: with `former-names` nothing runs twice, without it the part runs again and a line names it. Before the release the build names the missing and the new part, and behind `changed:` `mig test` still plays the upgrade of a database of 1.1.0 and of one that is half done |
| Values that the proof writes into columns that go | `values/both-write.mjs`: 41 cases | the split is refused with the two columns in the message, renames in a row are refused; the seven that are still proven and not right are known or described on the pages |

## The parts of M7.39 as they came

| | Tried on | |
|---|---|---|
| AC-07, the zone of a time | ac9df5f | [right; the day of a moment is left](2026-12-31-converted-times-depend-on-who-runs-the-script.md) |
| AC-10, a check in `finish` | ba7c559 | [right; a check over two columns is silent](2026-12-31-finish-stops-at-a-check-that-old-rows-break.md) |
| AC-11, a delete of the older version | 662d64d | [right in eleven of fourteen forms](2026-12-31-new-table-stops-the-deletes-of-the-old-version.md) |
| AC-12, the rows of a new database | 24df3e3 | [right; `public.` before the name and a rename hide it](2026-12-31-rows-a-new-database-needs-are-missing-in-silence.md) |
| AC-14, AC-15, sequences | e05f279 to b268470 | [right without rolling upgrades](2026-12-31-new-sequence-starts-at-one-for-old-rows.md); what stopped an upgrade [is repaired already](2027-01-01-start-behind-the-rows-stops-at-a-key-of-zero.md) |

## Seen on the way

- [A table with a check such as "email or phone" cannot be changed any more](2027-01-01-no-way-through-the-proof-for-email-or-phone.md).
- The tree of T7 built anew with 46cdf25: 124 moves of 45 installations under load, none broken. With it `old-script-without-phases`, `rename-in-phases-loses-the-rights` and the findings on conditions are right (46 plays).
