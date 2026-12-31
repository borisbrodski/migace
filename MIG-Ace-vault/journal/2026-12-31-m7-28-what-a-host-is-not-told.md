---
type: journal
date: 2026-12-31
---

# M7.28, part two: a view of an administrator that a run takes away

By the coder. Spec: [M7.28](../specs/m7-28-the-second-test-round.md), AC-04. Part one is in [What breaks an upgrade](2026-12-31-m7-28-what-breaks-an-upgrade.md).

The rule of the owner stands: a view that an administrator made in the schema of the application is the administrator's, and no upgrade carries it along. What was missing is the word before it happens, and a log that brings the view back as it was.

## What is built

- **A dry run and `status` name it, with the part.** In a dry run every step of a part that would run, or would be tried, asks the catalog what stands in the way of its columns and tables, as a run does (`migace_in_the_way` in `databases/postgresql/src/script.ts`), and says of each view, function and procedure that is not of `schema/`: `…, part …: would take away the view v_report, which uses a column that this part changes. It is not in schema/ and would not come back; …` (`migace_would_take_away`, `migace_would_go`). A part that is done and a part that its condition leaves out say nothing. `status` of the Java runner lists them behind the parts, with the part and the reason, and has them in its JSON under `taken-away`.
- **A materialized view** is not taken away by a run: the part stops. The dry run says `would stop` there, and names nothing behind it for that step. `status` shows the line, and the JSON has it under `would-stop`.
- **The same for a view of `schema/` that would be replaced.** What is built on it and is not of `schema/` goes when the run replaces the view. The spec names only parts; the silence was the same, so the dry run names these too, with `view v_totals` in the place of the part.
- **The run counts them at its end:** `Taken away, not of schema/: 2 (function report_total(), view v_report). They do not come back; the log keeps what brings each back.` Nothing is said when there is none. A dry run says `Would be taken away, not of schema/: 2.` with the sentence that the list is as the database is now.
- **The log keeps what brings the object back** (`migace_view_as_it_is`, `migace_routine_as_it_is`): the view with its options (`with (security_barrier=true)`), `alter view … owner to …`, `comment on view … is …`, and each permission, every one a statement that ends with `;`. A test runs the text of the log as it stands and holds the view against what it was: options, owner, comment, permission. The same for a function, with its `revoke`.
- **`drop table` treats a view as `drop column` does.** A step of the plan names the tables that it drops (`PlanStep.tables`; the generator sets it for the statement `drop table` of MigQL). The script gives them to the step with the columns: an entry without a dot is a table. Views and routines that read the table go first, those of `schema/` come back at the end of the run, the others are logged. Before, such a part failed with the error of PostgreSQL.

## Decisions that the review may want to see

- **The count is kept in a setting of the session,** `migace.taken_away`, not read from the log. PostgreSQL takes a setting back with the transaction that set it, so a part that fails after the drop counts nothing, as its drop is undone.
- **The owner is always written,** also when it is the user of the migration. Whoever runs the statements later may be another user.
- **Permissions on single columns of a view and comments on its columns are not kept.** The criterion names options, owner, comment and grants. They are rare on a view of a report; say so if they matter.
- **A native part that drops a table or a column is not seen.** The build does not read native SQL for this, as before for a column. PostgreSQL refuses such a part while a view reads the table, with its own words.
- **The dry run cannot see what a part before would do.** A view on a column that an earlier part of the same run adds is not in the list; a view that an earlier part would take away is named again by a later part that would meet it. The page says that the list is as good as the database at that moment.

## Tests

- `migql/test/script/objects.test.ts`, the group "A view or a function of an administrator that stands in the way of a part": the three kinds of part (a type, a drop of a column, a drop of a table), each with a view that has an option, a comment, another owner and a permission; the text of the log run again; a function; a view of `schema/` and a view on a view at a dropped table; a materialized view; the count.
- `migql/test/script/dry-run.test.ts`, the group "A dry run before a part that takes away what is not of schema/".
- `migql/test/server/objects-on-server.test.ts`: the three kinds of part on a real server, dry run and run. PostgreSQL before 16 writes the column of a view with its table before it; the expectation takes both.
- `migql/test/plan/plan.test.ts`: the step that drops a table.
- `MainCommandsTest` of the Java runner: three tests of `status`. They were written before the code and not seen failing first; the break series proves them.
- Deliberate breaks: `tools/break-series/breaks/m7-28-a-view-of-an-administrator.json`, thirty-six, all noticed. The first series had thirty-eight, and three were not noticed. Two of them showed code that could not change a result: a condition and a `case` in the lookup of what stands in the way. That code is gone, and the two entries with it. The third was a gap: no dry run had a function of `schema/` on the column, so a break that named it too went through. The dry-run tests have such a function now. One entry of `m7-15-corrections.json` had lost its text and is repaired.

## Run here

The fast tests of the core, the language package (2,975), the PostgreSQL package, the command package and the tools; `./gradlew check` of the Java runner; the whole server stage as a dry run on PostgreSQL 14 (148 tests) and the 68 tests of the scenarios on a server; `npm run test:change`.

## Pages

- [Upgrading from a command line](https://migace.openbrod.org/docs/host/command-line/): the section "A view of your own that a run takes away", with what `status` shows, the three things to know, and the query that reads the log.
- [The messages](https://migace.openbrod.org/docs/host/messages/): the section "A run takes away a view of yours", three messages held against the code.
- [Views, functions and triggers](https://migace.openbrod.org/docs/views-functions-triggers/) for the developer.
