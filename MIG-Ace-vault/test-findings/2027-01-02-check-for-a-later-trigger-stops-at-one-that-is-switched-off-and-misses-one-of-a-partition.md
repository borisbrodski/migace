---
type: finding
date: 2027-01-02
commit: 19182d3a (with the correction bd006598)
spec: T10 (renames), a retry with more around it
severity: rough
status: corrected
---

# The look for a trigger that fires later stops at three that cannot do anything, and misses one that hangs on a partition alone

## What I did

Since bd006598 `start` and `finish` of a rename look for a trigger of the table that fires behind the one of MIG-Ace. That works for the ordinary case, see [the retry](2027-01-01-rename-and-a-trigger-of-the-application-on-the-same-column.md). Here a host has a trigger `~z`, which sorts behind it, in eleven odd places. `customer.mail` becomes `email`, and both versions write between the phases. PostgreSQL 18 and 15, the same on both.

## What I saw

| The trigger `~z` of the host | `start` | `finish` | |
|---|---|---|---|
| `before`, for each row, on the table or the parent of its partitions | stops | | right |
| `before update of name`, and it writes `mail` | stops | | right |
| `after`, or `before` for each statement | goes | goes | right |
| **switched off**, `disable trigger` | **stops** | | without need |
| **`enable replica trigger`**, for rows by replication alone | **stops** | | without need, where nothing replicates |
| **`before delete`** | **stops** | | without need |
| **`before`, on one partition alone** | **goes** | stops, 3 rows differ | found late |
| the same, on a partition that the host adds between the phases | goes | stops, 2 rows differ | found late |
| a new partition without a trigger of its own | goes | goes | right |

**No value is lost in any of them.** For a partition the comparison of the rows in `finish` is what holds. Its message names another cause, "Something wrote between the phases without the trigger that keeps them the same, as replication does", but its way goes here: `update customer set email = mail where email is distinct from mail`, and `finish` ends with 0.

## What I expected, and why

- The look asks `tgenabled` and the events of the trigger: one that is off, or that fires for deletes alone, writes nothing into the two columns. The message sends a host who switched the trigger off on purpose to rename or remove it.
- It asks the partitions too (`pg_partition_tree`), so that `start` stops as it does for the parent.

## How often

Every time. But a name behind `~` is rare: one that begins with `~` itself, or with a letter beyond ASCII, such as in German or Russian.

## The way out

For the needless stops: another name for the trigger, `alter trigger … rename to …`. I did not play it here; names before `~` go.

## The scenario as data

`MIG= RUNNER= node tests/field/values/later-trigger-in-odd-places.mjs`

**Tried again on ebe433fa, 2027-01-02, PostgreSQL 18:** right, all eleven. Switched off, for replicated rows alone and for deletes alone: `start` and `finish` go, and no row differs. On one partition alone: `start` stops and names "the trigger ~z of the partition customer_1".

Six neighbours, right as well: on a partition of a partition (stops, with its name); switched off on the one partition (goes); switched off on the parent alone, while the partitions still fire (stops); `enable always` (stops); for inserts and deletes (stops); and switched off at `start` and on again between the phases, where `finish` stops and names the trigger, and no value is lost.
