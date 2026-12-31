---
layout: ../../layouts/Doc.astro
title: Conditions
description: Running a part only when it is needed.
lead: Not every database is in the same state. A condition lets a part run only where it is needed.
audience: developer
---

## When you need a condition

Most snippets need none. A part that already ran is skipped anyway, and the action [`column-ensure`](/docs/actions/#column-ensure) handles a column that may already exist.

You need a condition when the right action depends on the state of that one database. The bookshop has three stores on three different releases, so this happens.

## A condition on a part

Release 1.4.0 removes the old free-text column `orders.status`. Before that, one last copy of unusual values is saved, but only if the column is still there.

```yaml
  - keep-odd-values:
      when: column orders.status exists
      do: |
        insert into order_status_legacy (order_id, old_status)
        select o.id, o.status from orders o
        where o.status_id = (select id from order_status where code = 'UNKNOWN')
```

If the condition is false, the part is skipped and recorded as skipped. That is not an error.

## What you can test

**The current schema**

```yaml
      when: table order_status_legacy exists
```

```yaml
      when: column orders.status exists
```

```yaml
      when: not index ix_orders_customer exists
```

The questions about the current schema:

| Question | True when |
|---|---|
| `table review exists` | the table exists |
| `column book.isbn exists` | the column exists |
| `index book_title_idx exists` | the index exists |
| `constraint book.book_price_positive exists` | the table has a constraint of that name |
| `sequence book_seq exists` | the sequence exists |
| `column book.isbn is nullable` | the column may be empty; `is not nullable` for the opposite |
| `column book.price has type numeric(10,2)` | the column has that type; `int` and `integer` are the same type |
| `table review has rows` | the table has at least one row |

They look at the schema that the run migrates, never at another schema of the database. A question about a table or a column that does not exist is false. Write `not` in front for the opposite. They can also stand in `verify-before`, `verify-after` and inside a statement.

**The data**

```yaml
      when: exists (select 1 from orders where ship_by is null)
```

**The history of this database**

```yaml
      when: ran order-status.link-status from 1.2.0
```

This is true if this database ran the part `link-status` in the version that release 1.2.0 shipped. The snippet is named without the date and time at the start of its file name. The reference therefore still works after the snippet was [moved](/docs/fixing-mistakes/). It is how a [repair](/docs/fixing-mistakes/) finds the databases that need it.

Three rules keep such a reference clear:

- **It names one part, never a whole snippet.** A snippet can have a part that failed and parts that did not run yet, so "the snippet ran" has no clear meaning.
- **It can name a part that was [retired](/docs/fixing-mistakes/#a-part-that-should-never-run-again) or [renamed](/docs/fixing-mistakes/#renaming-a-part-or-a-snippet).** The reference stays true on the databases where that part ran.
- **It cannot name a part that comes later.** The build reports it. A part that waits for a later one would run out of order.

You can combine conditions with `and`, `or` and `not`.

## Prefer the state over the history

A condition on the current state works no matter how the database got there:

```yaml
      when: column orders.status exists
```

Use a condition on the history only when the state cannot tell you what you need to know, as in a repair.

## Name a condition: `let`

If you use a condition more than once, give it a name at the top of the snippet.

```yaml
let:
  has_old_status: column orders.status exists

parts:
  - keep-odd-values:
      when: has_old_status
      do: |
        insert into order_status_legacy (order_id, old_status)
        select o.id, o.status from orders o
        where o.status_id = (select id from order_status where code = 'UNKNOWN')

  - drop-old-status:
      when: has_old_status
      do: alter table orders drop column status
```

## A condition belongs to one part

There is no `when` for a whole snippet. Every part decides for itself, once, just before it starts.

The reason: an early part often changes the very thing the condition tests. A snippet that copies values out of `orders.status` and then drops the column would switch off its own later parts if one condition were asked again for each of them.

When several parts need the same condition, name it under `let` and use the name on each part. A [repair](/docs/fixing-mistakes/) looks like this:

```yaml
repair: 20260622-0900-repair-order-status
uid: 01JG8T3B6X9D2F5H7K1M4Q0W8Z

let:
  ran_wrong_link: ran order-status.link-status from 1.2.0

parts:
  - relink:
      when: ran_wrong_link
      do: |
        update orders o
        set status_id = (select s.id from order_status s
                         where s.code = upper(trim(o.status)))
        where o.status_id = (select id from order_status where code = 'UNKNOWN')
```

## Decided once

The condition of a part is decided before the part starts, and not again.

This matters for an [action](/docs/actions/) that runs several statements. If `column-set-not-null` stops at its second statement, the next run continues there. It does not ask the condition again, because a part that has started must be finished.

## A condition is decided once

A part that ran is done for good. A part that its condition left out is decided too: **a script decides a condition once for a database.** A later run of the same script does not ask again, and says so:

```text
20260622-0900-repair-order-status, part relink: left out by its condition, decided on 2026-06-25
```

The reason is that every way to run a script must come to the same result. An application that starts sends nothing to a database that holds the fingerprint of its script. If `psql`, or a second run by hand, asked the condition again and found it true by now, the same release would have run a part on one database and not on another, depending on who started what, and when.

A skipped part is not unfinished work. It is a part that had nothing to do on this database, and the run counts as complete. `status` and a dry run count it among what is done.

**The next release decides again.** Its script has another fingerprint, and it asks every condition of a part that has not run. So a repair that was not needed for this release still runs with the next one if the database then needs it.

**A person can ask again,** for the same script: `migace-runner migrate --decide-again`, the parameter `decide_again=yes` with `psql`, and `migrateDecidingAgain()` in Java. The run asks the conditions of the parts that were left out once more and runs those that have become true. It is a word at a command line, for the day on which you repaired the data by hand and want the part after all. No application does it at its start, and the Helm chart has no value for it.

### When a later release takes the column away

A condition on the data names a column. Releases later, the column may be gone, while the part with the condition is still in the script. Say release 1.1.0 has a repair with `when: exists (select 1 from book where stock < 0)`, which nearly every installation leaves out, and release 1.2.0 drops `book.stock`. The script of 1.3.0 has another fingerprint and asks again, and PostgreSQL cannot answer: `column "stock" does not exist`.

A script judges this itself. **A part that an earlier script left out by its condition, and whose condition now asks for a column or a table that does not exist, stays left out.** What the condition asked for is gone, so there is nothing to repair. The run says it in one line, and a dry run and `status` say the same:

```text
20260302-0900-repair, part repair: left out as before: its condition asks for something that is gone (column "stock" does not exist): exists (select 1 from book where stock < 0)
```

Only these two errors count, a column and a table that do not exist, and only for a part that was left out before. For a part that no script has decided yet on this database, the error stays an error and stops the run: there a name that does not exist is most likely a typing mistake, and you should see it.

`mig compile` tells you when a condition of a released part gets into this state, as a note at the part, with the snippet that takes the column away. Nothing is to do. You may archive the snippet with [`mig archive`](/docs/releases-and-branches/#archiving-old-snippets) when the baseline has it.

## Do not repeat the statement

A condition should not say what the statement already says.

```yaml
  # Not needed: the condition repeats the statement
  - note-column:
      when: not column orders.note exists
      do: alter table orders add column note varchar(500)
```

```yaml
  # Better
  - note-column:
      column-ensure: { table: orders, column: note, type: varchar(500) }
```

## Every branch is tested

A condition creates two paths, and an untested path is a risk. After the proof loop, MIG-Ace reports for each condition whether it was seen both true and false across all tested releases.

```text
conditions
  20260622-0900-repair-order-status   when   true on 1.2.0, false on 1.1.0 and 1.1.1   ok
```

If one side was never seen, the build warns you.
