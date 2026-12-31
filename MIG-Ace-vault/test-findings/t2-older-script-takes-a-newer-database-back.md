---
type: finding
date: 2026-12-30
commit: 3e3b4e4
spec: T2
severity: breaks an upgrade
status: corrected
---

# An older script takes a newer database back, and says nothing

## What I did

On 2026-12-30, in databases of my own, with the runner `/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner` and the released scripts `/workspace/releases/bookshop2/{1.4.0,1.5.0}/migace/migration-script-pg.sql`. Log: `/workspace/logs/stepa-back.log`.

**back1 — the two releases.** Installed 1.5.0 (`migrate --install --yes`), then ran the 1.4.0 script on it:

```
status with 1.4.0:  It is finished at s1:c9bd60a4…. The script … is 1.4.0 (s1:02c74ee7…). Nothing is left to run.
migrate --yes 1.4.0:  Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 5 left alone.
                      Nothing to do.        exit 0
check with 1.5.0:  This database is at release 1.4.0 (s1:02c74ee7…), migrated on 2026-12-30. This build is
                   release 1.5.0 (s1:c9bd60a4…), which is newer. Run the migration script of this build first.   exit 1
check with 1.4.0:  The schema of the connection is up to date: s1:02c74ee7…   exit 0
```

The database calls itself 1.4.0 afterwards (mig_meta `fingerprint`, `release`, `phase`; two rows of mig_run — the install and the downgrade; the fingerprint that ran last without a failure now names the older script). The 1.5.0 check says "Run the migration script of this build first" — good advice, but only after the newer instance has already found the database taken back.

**back2 — what the older script does to objects the newer release added.** Two builds of the same project, only `schema/110-views.sql` differing: the newer has a changed `v_top_customers` and a view `v_new_in_this_release` that the older has not. Installed with the newer build, then `migrate --yes` with the older:

```
view v_top_customers: replaced
view v_new_in_this_release: dropped
Views, functions, procedures and triggers: 0 created, 1 replaced, 1 dropped, 4 left alone.
Done: 2 steps ran.        exit 0
```

So the older script replaced the newer view and dropped the view that only the newer release has, and the migration of the database went back. Check with the newer build after: exit 1; with the older: exit 0, "up to date".

## What I expected, and why

M7.24-AC-12 tells an older build to start "release 1.5.0 or a later one", and AC-11 stores the fingerprints and names of the releases that came before, so the script can know that it is the older one. A script that knows it is older could refuse a newer database, as the check now does. The journal 2026-12-27-m10-1-three-pages-of-the-host.md (question 159) says of an older build on a newer database "its script changes nothing there" — the play shows that it does: it takes the database back and says nothing. **No criterion forbids it in words** — this is the gap, and it is new.

## Who meets it

An application that migrates at its start (`migrateIfRequired()`, as `samples/spring-boot-bookshop/.../DatabaseAtStart.java` does) and of which an older instance starts once more after the upgrade — a rollback, a second pod not yet updated, a container image pinned to the older tag. **Played on 2026-12-30** (Claude played it; I read the log): script `tests/field/t2/older-instance-play.sh`, log `/workspace/logs/older-instance-play.log`. The Spring Boot sample 1.3.0 (`bookshop.database=migrate`, the default) on a database upgraded to the sample's own next state (`samples/spring-boot-bookshop/next-state`) with one more view, `v_books_with_language`. The older instance starts:

```
2026-12-30T22:46:03.786Z  INFO 25580 --- [           main] org.openbrod.migace.MigAce               : view v_books_with_language: dropped
2026-12-30T22:46:03.786Z  INFO 25580 --- [           main] org.openbrod.migace.MigAce               : Views, functions, procedures and triggers: 0 created, 0 replaced, 1 dropped, 5 left alone.
2026-12-30T22:46:04.696Z  INFO 25580 --- [           main] shop.BookshopApplication                 : Started BookshopApplication in 1.906 seconds (process running for 2.093)
```

The view is gone after the start (the log's own list of views shows `v_order_totals` and `v_top_customers` only), the column `book.language` stays. The newer build's check afterwards is refused: "the database holds the fingerprint s1:2864427c…, and this build has s1:156d8587…. Which of the two is the newer one, they do not say."

## The way out

Run the newer script again. Played in both databases after the above: the 1.5.0 script re-ran on back1 (the fingerprint and the release go back to 1.5.0, a third row in mig_run); the newer build's script on back2 rebuilt the views (`v_new_in_this_release: created`, `v_top_customers: replaced`) and the check with the newer build then passed. The database is whole again, though the runs of the older instance stay in the ledger as runs of its own release.
## Tried again on 31 December 2026

Commit `bd93ee9`, product as of `5874435`, Node 22.22.2, PostgreSQL 18 in Podman. **Corrected.** `tests/field/t2/corrected-again.mjs`: the script of 9.0.0 on a database at 9.1.0 is refused by the runner, in a dry run, by `psql` and by `status`, with the words "This database is at release 9.1.0 […]. This script is release 9.0.0, which is older […] This run changed nothing." Schema, rows and the state in the meta table are the same as before, and the newer application starts. The random walks ask the same of every older release of two trees, 1,375 walks: no older script changed a newer database.
