---
type: spec
status: in work
---

# M7.21 A script that psql runs, and a rename that says what it builds

Decided by the owner on 28 December 2026; see [Answers after M7.5](../decisions/answers-after-m7-5.md). Two changes that belong together, because both come from the same wish: the migration script is one file whose statements are all in it, and a database administrator can run it without MIG-Ace.

## What was measured

- `psql -f` with the script of the bookshop on PostgreSQL 16 fails: the statements of the script have no `;` at their end, so `psql` joins them, and a `-- @migace guard` is a comment for it.
- `create index concurrently` inside a procedure, also after a `commit` and through `execute`: `ERROR: CREATE INDEX CONCURRENTLY cannot be executed from a function`.
- In `psql`, a query whose value decides with `\gset` and `\if` whether the next statement is sent, works for `create index concurrently`.

## Part one: the script runs in psql

- **M7.21-AC-01** `psql -v ON_ERROR_STOP=1 -f <script>` on a database brings it to the same state, with the same ledger, as the Java runner with the same script. A test of the server stage compares the two, for the bookshop from every baseline, for an empty database with the permission to install, and for a second run, which does nothing. `psql` is the one of the PostgreSQL that the tests use.
- **M7.21-AC-02** The control lines of the script are meta-commands of `psql`, and only these: `\if`, `\elif`, `\else`, `\endif`, `\gset` and `\set`. Every statement ends as `psql` needs it. A guard is a query that ends with `\gset` and an `\if` around the statement it guards. The lines `-- @migace …` that only inform (the format, the fingerprint, labels, the query of the stored fingerprint) stay comments. The script format gets a new number, and a runner refuses a format it does not know, as today.
- **M7.21-AC-03** What `finally` gives today holds in `psql` as far as `psql` can: write down in the journal what a run with `ON_ERROR_STOP` leaves behind in a session that ends with it anyway (the lock of the run ends with the connection), and what a run without `ON_ERROR_STOP` does. If the script cannot be made safe without `ON_ERROR_STOP`, its first lines set it (`\set ON_ERROR_STOP on`).
- **M7.21-AC-04** The parameters of a run are still session settings `migace.<name>`. The page for hosts shows how an administrator gives them to `psql` (`PGOPTIONS`, or `set` before `\i`), with `install` and `phase` as the examples, and a test runs what the page shows.
- **M7.21-AC-05** The Java runner, the start check that migrates, the Gradle plugin and the commands of `mig` read the new format: the part of `psql` named in AC-02 and nothing else of it. A line with another meta-command stops a runner before it sends anything. The client contract describes the part exactly, with the rules of `psql` for a variable in `\if`. No text of a snippet can be taken for a control line: a test with a part whose text has a line that starts with a backslash.
- **M7.21-AC-06** A runner still says what `psql` cannot: the label of a failed statement, the notices of a long statement while it runs, the first check with the fingerprint file. Nothing of that is lost for a runner. What an administrator with `psql` sees for a failed part is tried and shown on the host page.
- **M7.21-AC-07** The veto of `finish` and the status query keep working; the status file stays one read-only query.
- **M7.21-AC-08** The fingerprint is still the digest of the script, so every fingerprint changes once. The committed value of the bookshop changes with a line in the journal, and the release files of the bookshop are written again as M7.11 says.

## Part two: the rename says what the new column has

Today the script of a rename in two phases takes the indexes and unique constraints of the new column from the `schema/` of the day of the build. That gives a rename of an older release other steps than the release had (question 151 c, e).

- **M7.21-AC-09** `column-rename` takes, beside `table`, `from` and `to`, the description of the new column in the words that `add column` and the index statements of MigQL already have: type, mandatory rule, default, check constraints, indexes (with their columns, expression, condition, uniqueness) and unique constraints. Propose the exact form in the journal before building it, with the bookshop's `customer.mail` as the example, and keep it close to what exists; names are provisional.
- **M7.21-AC-10** `mig make` writes the description from the model of the old column when it writes a rename: every constraint and index that has the column, with the new name of the column in them and a name for each that follows the rule of names of the project. The round trip of `mig make` holds for a renamed column with each of them.
- **M7.21-AC-11** The script of a rename in two phases builds exactly what the part says and reads nothing from `schema/`. `column-indexes.ts` of the generators goes, with the rule that a part of a script with phases is done when its last step is done, where that rule existed for this reason only. The order stays: column, trigger, indexes, copy, mandatory rule; indexes without blocking writes.
- **M7.21-AC-12** A rename without a description is a plain rename, as before. In a project with `ha.enabled` it is an error of the build for a snippet that the HA baseline does not have, when the model before the part shows that the column has a constraint or an index; the message names what is missing, and the editor has a quick fix that writes the description. A snippet that the HA baseline has is left as it is.
- **M7.21-AC-13** The refusal of a column with a check constraint or a computed index (M7.17) goes: the author writes them into the description, and "by hand" is no longer needed. The refusal of a primary key, a column that a foreign key refers to, an identity and a generated column stays.
- **M7.21-AC-14** What the description says differently from the old column is a change on the way. For the prototype only what needs no conversion of values is allowed: another default, more or fewer indexes, another check constraint, and a mandatory rule where the copy can fill every row. Another type is an error with a clear text; it waits for a conversion in both directions (see `after-the-prototype.md`).
- **M7.21-AC-15** The proof is unchanged and is the judge: after `finish` the database equals `schema/`, so a description that forgot an index fails `mig test` with the name of the index. The case of question 151 (e) becomes a scenario: a release renames a column with an index, a later release drops the index, a database jumps over both, and the upgrade passes.
- **M7.21-AC-16** The released renames of the bookshop get their description, with `changed`, and the cases of `RENAMED_COLUMN_CASES` use the new form.

## Part three: the last indexes that block writes

Question 151 (f), answered on 28 December. Each holds for a `start` part of a project with `ha.enabled`; elsewhere nothing changes.

- **M7.21-AC-17** `unique` in `add column` becomes: the column, then `create unique index concurrently` as a statement of its own, then `alter table … add constraint … unique using index …`, which needs the table for a moment only. The name of the constraint is the one that `schema/` has. A run that died in the build of the index removes the invalid index and builds it again.
- **M7.21-AC-18** A primary key that a part adds is built the same way: a unique index without blocking writes, then `add constraint … primary key using index …`. Measure on a table of a million rows, with writes going on, how long the last statement keeps writes waiting when a column still has to become mandatory for it, and write the number into the journal; if it is more than a moment, the mandatory rule is proven before with a check constraint that is validated apart.
  Measured by the review on 28 December, PostgreSQL 16, one million rows, the owner's word being "as much as PostgreSQL can do": `create unique index concurrently` 370 ms, then `add constraint … unique using index` 0.6 ms. For a primary key on a column that is not mandatory yet, `add constraint … primary key using index` reads the whole table under the lock that stops reads and writes (34 ms here, and it grows with the table); with a check constraint `id is not null` added `not valid` and validated before (41 ms, writes go on), the same statement takes 0.4 ms, and the check constraint is dropped after it. So both can be built without holding writes up, and AC-18 takes the way with the check constraint from the start.
- **M7.21-AC-19** An index or a unique constraint in native SQL of a `start` part that is written without `concurrently` is a warning of the editor checks, with the text of the page it links to. The statement is generated as written.
- **M7.21-AC-20** The server tests of indexes while a table is written (M7.17) get these three cases.

## Part four: a database that reads a backslash the old way

Question 152, answered on 28 December. Built here because the script and every fingerprint change in this spec anyway.

- **M7.21-AC-21** The first statements of the script set `standard_conforming_strings` to `on` for the session, and the part after `finally` gives the value of before back, like the search path. A test on a server: the bookshop's script runs on a database with `alter database … set standard_conforming_strings = off`, with a runner and with `psql`, and a second session of that database still has `off` during and after the run.
- **M7.21-AC-22** A setting of the project in the part of `migace.yaml` for PostgreSQL, with a schema and a description (the name is provisional, for example `postgresql.native-sql.standard-conforming-strings`), `on` by default. While a native part runs, the session has the value of the project, in the proof of `mig test`, in the states of the editor and in a run on a server; behind the part it is `on` again, also when the part failed. The parts of MigQL and everything of MIG-Ace always run with `on`. Check first that PGlite and every PostgreSQL the tests use (15 to 18) take `off`; if one does not, write it into the journal and ask before going on.
- **M7.21-AC-23** A warning of the build and of the editor, with a link to the page: in a project with the setting `off`, at every ordinary text of native SQL that has a backslash (`'…\\…'` without `E`), saying that `E'…'` means the same with both values and would let the project leave the setting alone. PostgreSQL's parser, which the package has, finds the texts. With `on` there is no such warning: a backslash in an ordinary text is the standard there.
- **M7.21-AC-24** A run says once, as a notice with the link, when the value stored for the database differs from the value of the project, and what that means: native parts are read as the project says, not as the database does.
- **M7.21-AC-25** The website has the section on the host path and on the page of native SQL; a mistake scenario `backslash` in `tests/mistakes/` plays a part whose text is read the other way.

## Part five: a dry run of the script takes the place of the status query

Question 156, answered on 28 December. The fingerprint file stays as small as it is: nothing about single parts goes into it.

Tried by the review on PostgreSQL 16: a function of the script that reads a session setting and, with it, reports a part with a notice and returns "do not run"; `set default_transaction_read_only = on` after the functions exist makes PostgreSQL itself refuse every write of the session (`cannot execute INSERT in a read-only transaction`), while reads and the advisory lock still work. `create function pg_temp.…` is refused in a read-only session, so the functions come first.

- **M7.21-AC-26** The run parameter `migace.dry_run` (`yes`): the script walks through all its conditions, says for every part, every object and every step it would run that it would run it, with the phase, and changes nothing: no row of the ledger, no key of the meta table, no object of the schema. It takes the lock of the run in the shared form and waits for nothing: when a run goes on, it says so and ends. Names are provisional.
- **M7.21-AC-27** After its functions exist, a dry run sets the session read-only, so that a mistake of MIG-Ace cannot change a database in a dry run: a test puts such a mistake into a copy with the break series and sees PostgreSQL refuse it. The end of the script gives the session back as every run does.
- **M7.21-AC-28** What a dry run says is what `status` says today, for the same cases, the phases included; the tests of `status` pass with it. It says honestly what it cannot know: a part behind a part that has not run is "would be tried", and a condition about rows is asked as the rows are now.
- **M7.21-AC-29** `migace-runner status` and `--dry-run` of the commands that change a database use the dry run of the script. The file `<script>.status.sql`, `statusQuery` and what the client contract, `mig compile`, `mig test --output`, the Gradle plugin and the download say about a third file go. An administrator runs the same with `psql`, as the host page shows and a test runs.
- **M7.21-AC-30** A dry run needs what the script needs to make its functions: the right for temporary objects, and a server that is not a read-only replica. The message for each case says so. Write into the journal what a host with a user that may only read sees.

## Not in this spec

A change of the type in a rename. An index of an administrator on the old column that no part knows: it goes with the old column. The owner's rule of 28 December: an administrator does not change the schema in a way that means something, or takes the change away before a migration and adds it again after it. The host page says so.
