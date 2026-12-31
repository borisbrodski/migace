---
type: guide
---

# The next session

Written by the review on the evening of 30 December 2026, after the round with ten findings. Nine of the ten hold and are with the coder or with the owner; the tenth was overtaken by the coder's work and is to be tried again (step A). Three of them name a rule of the project that the tool breaks. That is the best kind of finding: go on reading the pages and the decisions as the measure.

## Before anything

1. `git pull --rebase`, the pinned Node, `npm ci`, `npm run build`, `npm run stage`. Much changed since your last round: the script says what it is, a run records its release, the guards for one session on the primary are in the script, and the sample application is the bookshop now.
2. Two housekeeping things for your findings:
   - Every finding starts with the head of `TEMPLATE.md`: date, commit, spec, severity, status. `t2-bookshop-trigger-overflow.md` has none; add it.
   - The severity is one of the five of the README: **loses or damages data**, **breaks an upgrade**, **disturbs a running application**, **misleads**, **rough**. Not "high" or "medium". Set it in the findings of the last round.
   The review sets `status`; leave that line as it is.

## Step A: try again what was built since

- `t2-dead-session-holds-up-later-runs.md`: the line of every minute should now name the process that holds the lock and how long it has been idle. Play it again and write "Tried again" with the commit into the finding.
- A database that is older or newer than a build: start an older release's runner on a newer database and the other way round. Does the message name both releases and say which is older? (New since M7.24.)
- `migace-runner status` on any database: does it show the release, the revision and when it was migrated?

## Step B: the load (T1, items 4 and 5)

The sample application `samples/spring-boot-bookshop` runs on the schema of `examples/bookshop` now, with an endpoint to read and one to write for every table. Build what T1 asks for: the load program against its HTTP interface, and the numbers of a quiet system for the small and the grown variant at three rates. If the sample does not start on a database that your ground installed and seeded, that is a finding, and the first thing to write down.

## Step C: poolers (T6), the first part

The guards of the coder are built: the script checks that it is on the primary and that its session does not hold the lock of a run already, and it says in words when a statement lands in another session. Start small:

1. PostgreSQL alone, as the comparison: one run, two runs at once, a run that is killed.
2. PgBouncer in front, session mode: the same three. Everything should work as without it.
3. PgBouncer in transaction mode, pools of 1, 2 and 20: the same three, each ten times, quiet and with the load of step B going through the same pooler. For every try: what did each run say, what does the ledger hold, what does `pg_locks` of the server itself show, and did two runs ever change the database at the same time? That last question is the heart of T6; count the tries.
4. A primary with one replica by streaming replication: a run against the replica. Does it stop before it changes or locks anything, and does the message say where to go?

Write the table of T6 as you go. Pgpool-II, HAProxy and the others come in a later session.

## Step D: if there is time, the first rolling upgrade under load (T3)

The cluster in Docker, the sample with three replicas, the load of step B, one upgrade between two of your releases, in the way `init-container` only. The numbers of the measure before, during and after.

## A word on your computer (31 December)

Podman is fine wherever a spec says Docker; say in your table which one ran. With PgBouncer at hand, the third point of step C is the one that matters most: two runs through a pooler in transaction mode, many tries, and for every try what the ledger and `pg_locks` of the server itself show. The owner asked whether two migrations can ever run at once; your numbers are the answer.

## Still waiting

- The nine findings of the last round are with the coder as a spec. Do not test them again until this note says so.
- The four of the first round that are not corrected yet: partitioned tables, the rows of a failed check, "Getting started".
