---
type: finding
date: 2027-01-01
commit: 23414e6
spec: T12
severity: misleads
status: in a spec
---

# *Running migrations*: the check of the digest says that an untouched script was changed, and the query on the ledger fails

## What I did

Two things that the page gives an administrator to type: the digest of the script ("The fingerprint at the end"), on the script of `examples/bookshop`, and the query for failed parts ("The ledger"), on a database with a failed part.

## What I expected, and why

1. "You can check it with any tool that computes SHA-256: leave that line out and hash the rest of the file." So the digest of the line `-- @migace fingerprint`.
2. The failed parts.

## What I saw

1. Another digest:

   ```text
   $ grep -v '^-- @migace fingerprint ' migration-script-pg.sql | sha256sum
   00f928e87ba39af905468a7f5c31d6251d898887fca75247fb518c7a14237775  -
   -- @migace fingerprint s1:962fb7f91a87d0bff7df1cee868d9252a0507624a275b0bf54d1f1348468b650
   ```

   Whoever checks a script this way before production reads that somebody has changed it. That is the one thing which the check is there to find. The lines behind the fingerprint, with the release, the revision, the time of the build, the version and the releases before, are not part of the digest; *Commands* says so, this page does not. Right is:

   ```text
   $ grep -vE '^-- @migace (fingerprint|release|revision|built|migace|releases) ' migration-script-pg.sql | sha256sum
   962fb7f91a87d0bff7df1cee868d9252a0507624a275b0bf54d1f1348468b650  -
   ```

   *The desired schema* has the same sentence: "the SHA-256 digest of the file, without the one line that carries the fingerprint".

2. ```text
   select snippet, part, attempt, error_message from mig_part_run where state = 'failed' order by started_at desc;
   ERROR: column "snippet" does not exist
   ```

   The columns are `snippet_uid`, `snippet_name`, `part`, `step`, `steps`, `state`, …. There is no number of an attempt: each attempt is a row.

Everything else in the section "Run it from Java" is right, played with `tests/field/manual/api.sh`: an empty database is refused, parameters, notices, a wrong parameter; a connection comes back with its autocommit, search path, limits, time zone and without a lock or a function, also after a run that failed or was refused; eight instances at once make one upgrade, and a second schema of the same database does not wait for them.

## How often

Always.

## What I think the cause is

The lines about the release came into the script later, and so did the columns of the ledger. No test holds these two blocks.

## The scenario as data

The two commands above. For the first: `cd examples/bookshop && mig compile`.
