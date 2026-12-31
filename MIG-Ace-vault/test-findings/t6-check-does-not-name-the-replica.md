---
type: finding
date: 2026-12-31
commit: 3e3b4e4
spec: T6
severity: misleads
status: corrected
---

# The check's message on a replica that is behind does not name the replica as the cause

## What I did

Setup 3 of T6 (primary on 5432, streaming replica on 5433, `tests/field/poolers/replica.sh`). Play 2f (`tests/field/poolers/rep-play-2f.sh`, log `/workspace/logs/rep-2f-verify.log`): the replica was paused with `pg_wal_replay_pause()`, database `rep_g` at 1.4.0 was upgraded to 1.5.0 on the primary while paused (the replica stayed at 1.4.0, checked twice), and the check of the 1.5.0 script was run on the replica:

```sh
migace-runner check --url jdbc:postgresql://127.0.0.1:5433/rep_g --user postgres \
  /workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
```

## What I expected, and why

T6, "What counts as a finding": "a message that does not name the pooler or the replica as the cause when it is". The advice the check gives, "Run the migration script of this build first", was already followed on this address and cannot be followed at all: the script cannot run on a replica (play 2a, the AC-01 guard refuses it). What helps is to wait until the replica has caught up. So the message neither names the replica nor gives advice that can be done.

## What I saw

```text
This database is at release 1.4.0 (s1:02c74ee7…), migrated on 2026-12-31. This build is
release 1.5.0 (s1:c9bd60a4…), which is newer. Run the migration script of this build first.
exit: 1
```

The replica is named nowhere. `status` on the same address at the same moment does name it ("A run of it would stop here … ERROR: This server only reads: it is a replica …"), so the runner knows the server is a replica — the check just does not ask.

## How often

Every time: the check asks one question (M7.22, "one select, safe everywhere") and never looks at `pg_is_in_recovery()`. One try on the replica behind, one on the primary (`rep_d` at 1.4.0, checked 2026-12-31) — the same message from both.

## Who meets it

An application, or a read-only instance of it, whose address leads to a replica and that starts right after the upgrade: the start check fails with "run the script first", which cannot be done on that address.

## What I think the cause is

A thought for the coder, not a finding: the check may make only one select (M7.24-AC-12), but `pg_is_in_recovery()` can stand in that same select, so the message could say "this server is a replica, it may be behind" — the lag is the likely reason a replica reads an older release, and the runner already knows how to read the meta table in one question.

## The scenario as data

- Logs: `/workspace/logs/rep-2f-verify.log` (the lag verified twice), `/workspace/logs/rep-2f.log`.
- Script: `tests/field/poolers/rep-play-2f.sh`.
- Databases: `rep_g` (play 2f), `rep_e` (the same state replayed for the migrate --yes variant, log `/workspace/logs/rep-2f-extra2.log`).

## Tried again on 31 December 2026

Commit `bd93ee9`, product as of `5874435`, Node 22.22.2, PostgreSQL 18 in Podman. **Corrected.** `tests/field/t2/corrected-again.mjs`: the replay on the replica is paused, the primary upgraded, and the check of the new release on the replica says first: "This server is a replica: it only reads, and it may be behind its primary. The migration script cannot run here. Wait until the replica has caught up, or look at the primary." When the replica has caught up the check passes. The same on PostgreSQL 15.
