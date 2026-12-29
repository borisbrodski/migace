---
type: test-spec
status: open
---

# T2 Upgrades with the application stopped

## Goal

To know that a full run of a migration script brings every database that a user can have to the state of an installed one, whatever the data holds and wherever the run is interrupted, and to find every case where it does not.

## The rule for every scenario

After the upgrade, compare the database with one that the same release installed fresh: tables, columns, types, constraints, indexes, views, functions, triggers, sequences, the ledger, and the rows that the scenario follows. Then run the script once more: it must find nothing to do. Any difference is a finding.

## Scenarios to start with

**Paths.** Every release to every later one, in one jump and step by step. An empty database with and without the permission to install. A database that is older than the baseline. A database that somebody changed by hand: an extra index, a dropped index, an extra column, a column that an administrator widened, a view of their own on a table of the bookshop, rights given to another role.

**Changes.** For each kind of change that MigQL has and that `mig make` writes, on the grown bookshop: add, drop, rename, a change of a type, a mandatory rule, a default, a unique and a check constraint, a foreign key, an index, a table split in two, two tables joined, a data part in portions, a part with `expect-rows`, a part with a `when`. Where the data of T1 makes the part fail, that is the scenario: does the message name the part and the rows, can the upgrade go on after the rows are corrected.

**Interruptions.** In every part of an upgrade, one at a time: the process of the runner is killed so that it cannot react; the connection is cut by the server; the server is stopped and started again; the computer of the runner loses the network for a minute; the disk of the database is full. Then the same script is started again. Where does it go on, what does it say, is anything done twice or not at all?

**Two at once.** Two, five and twenty runners started in the same second, with the same script and with scripts of two releases. A runner started while another has run for a minute.

**Time.** A part that takes ten minutes: what does a person who watches see, and when? An upgrade left unfinished for a day and continued.

**The command of the host.** Everything above through `migace-runner` as the page "Upgrading from a command line" shows it: `status` before and after, `--dry-run`, the questions, each way to give a password, a wrong password, a user without the rights, a schema that is not the default.

**With psql.** Since 28 December the migration script is a file that `psql` runs alone, as the page "Running the script with psql" shows. Play every path and every interruption above a second time with `psql` in place of the runner. What `psql` leaves behind after an error is said on that page; hold the page against what you see. A database that the runner and `psql` bring to different states, or a ledger that differs in more than the page says, is a finding.

## What to write down

The table of what was played. Every finding. And once, at the end of a round: which kinds of change and which interruptions never showed a problem, so that the next round goes elsewhere.
