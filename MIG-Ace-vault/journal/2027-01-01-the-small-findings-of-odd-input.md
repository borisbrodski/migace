---
type: journal
---

# The small findings of the tester's odd input (T5)

1 January 2027, the coder. The tester pushed ten findings in `e03b420`. By the owner's word of the morning the coder repairs the simple ones and writes a question for the others. Four are repaired; six are question 181.

## Repaired

- **A table whose name begins with a digit** ([finding](../test-findings/2027-01-01-table-that-begins-with-a-digit-gets-an-unreadable-snippet.md)). `mig make` made the name of a part from the slug of the table, `2fa-token-create-table`, and MigQL reads no name of a part that begins with a digit. The name of a part that would begin with a digit gets the word `the-` before it (`partSlug` in `cli/src/make/sql.ts`), and a name from an LLM that begins with a digit is refused like one that is no slug (`isPartSlug`). Not changed: MigQL itself still answers such a name with three messages that do not name the digit, and a reference to a part (`PART_REF` in the grammar) takes a digit at the start while the name of a part does not. A case of the round-trip test holds the table.
- **"Still to decide" stayed in the `doc`** ([finding](../test-findings/2027-01-01-resolved-todo-still-says-still-to-decide.md)). `mig make` wrote the question of a `todo` into the `doc` of the part as well, since M6.1. The page tells the author to delete the `todo`, nothing looked at the `doc`, and the administrator of a customer read "Still to decide" above the part in the script and in the ledger. The `doc` has the sentence of the change alone now; the question stands in the `todo`, which the build refuses. The page *Moving columns to another table* shows the parts as the command writes them and was written again by its test.
- **A comment on a column of a view stopped the install** ([finding](../test-findings/2027-01-01-comment-on-a-column-of-a-view-stops-the-install.md)). The reader of `schema/` took `comment on column <view>.<column>` for a statement of an install, which runs before the views are made. It belongs to the view now, as `comment on view` does (`ownerOf` in `migql/generators/postgresql/schema-folder.ts`), and comes back with it. It shares the limit of finding (e) of question 181: a comment alone does not replace a view that is there.
- **The type `"char"` became `character(1)`** ([finding](../test-findings/2027-01-01-the-type-char-in-quotes-becomes-another.md)). MigQL writes a name in quotes without them where PostgreSQL reads both alike, and for this one name it does not: `"char"` is the type of one byte of the catalogs, `char` is `character(1)`. The generator keeps the quotes for it (`typeName` in `migql/generators/postgresql/expressions.ts`), and the generator of test rows has a value for the type. `"bit"` against `bit` is the same kind of pair and is not handled; nobody found it. A case of the round-trip test holds the column.

## Also in this commit

- `migql/test/server/hard-cases.test.ts`, "statement_timeout is the time a statement may take": the run of `301a902` failed there on Windows. With a limit of 200 ms a statement of the script itself had been ended in place of the part, so the message had no part in it. The test takes 1.5 seconds now. What it shows about the product: `statement_timeout` holds for the statements of the script too, not only for those of a part, so a host who sets it low can end a run at its bookkeeping on a slow server. Not changed.
- The runs of `0892d39` and `a455563` failed on Windows at the coverage limit, 98.99 % of the statements against 99 %: no test ran the warning of M7.32-AC-04 on a computer without git. `1be5f25` added that test.

# The small findings of T10, the same day

The tester pushed the first findings of T10 in `84b9589` and `b88903e`. Four are repaired; five are question 182.

- **`mig test` ended with an error of its own where a table has a column `x`** ([finding](../test-findings/2027-01-01-column-called-x-ends-mig-test.md)). The search for the values of M7.35-AC-01 called each row `x` and asked for `to_jsonb(x)`, which PostgreSQL reads as the column. The row is called `migace_row` and is named with its star (`probeValues` in `databases/postgresql/src/probe-values.ts`); a table with columns `x` and `migace_row` is a test.
- **A computed column lost its parentheses** ([finding](../test-findings/2027-01-01-computed-column-of-a-function-is-written-without-parentheses.md)). PostgreSQL gives `(net * 2)` with them and `upper((name)::text)` without. `mig make` puts an expression into parentheses unless its first parenthesis closes at its end (`inParentheses` in `cli/src/make/parts.ts`). A test of before expected the wrong statement.
- **A renamed column whose name ends in `p` ended `mig test`** ([finding](../test-findings/2027-01-01-rename-of-a-column-that-ends-in-p-ends-mig-test.md)). The reader split the arguments of a trigger, as hexadecimal digits, at `00`, and the letter `p` is `70`: in `…7000` the `00` stands one digit too early. The digits are written as bytes with a space behind each before they are split (`TRIGGERS` in `databases/postgresql/src/catalog-queries.ts`). The cause was the tester's, who predicted `step`, `shop`, `line10` and `voilà` from it; these are the cases of the test. No other place reads these arguments.
- **A key of two columns that begins with a foreign key got two equal test rows** ([finding](../test-findings/2027-01-01-key-that-begins-with-a-foreign-key-gets-two-equal-test-rows.md)): the lines of an order, the history tables of Hibernate Envers. The generator made a key another one in each row by its first column, and a column of a foreign key takes the row that is there. It takes the first column of the key that refers to nothing now (`keyColumns` in `databases/postgresql/src/test-rows.ts`). A key of foreign keys alone is what `mig make` writes named rows for, since M7.28-AC-05, and is as before.

Breaks: `tools/break-series/breaks/t5-the-small-findings-of-odd-input.json` and `t10-the-small-findings.json`, all noticed; one break of the second file showed a branch that nothing reached, which was taken out.

# The Windows job of the workflow, the same day

The full runs of `0892d39` to `1be5f25` were red on Windows alone, for three reasons, none of them a defect of the product:

- **The coverage limit.** 99 % of the statements is the limit, Linux stands at 99.03 %, and Windows runs four statements fewer, so each new statement that no test runs shows there first. A local run of the coverage named the statements; tests were added for a project without a release in `mig compile`, for an upgrade that leaves no table to the search of the probe values, and for a block of code whose delimiter the code contains. The test for a computer without git, added before, covered nothing new on Windows.
- **The folder of a temporary server** stayed in use when the watchdog removed it, and the watchdog ended with `EBUSY`. It tries for ten seconds on Windows now and names a folder that stays (`databases/postgresql/watchdog/server-watchdog.mjs`).
- **`gives-way-on-server.test.ts`:** a second and a half was too short once for the second try of a portion. The test gives three seconds.

The six findings that the tester pushed later that day are question 183.

# One more of T5: the comment on a new materialized view

[Finding](../test-findings/2027-01-01-comment-on-a-new-materialized-view-is-not-written.md), found by the tester while it retried the repairs above. `mig make` wrote the view and its indexes and not its comment, and its own check then called the difference a defect of MIG-Ace. A materialized view is made by a snippet, so the comment is written by a part behind it (`materializedView` in `cli/src/make/parts.ts`); a case of the round-trip test holds a comment on the view and on one of its columns.

# Two of T12, later the same day

Seven findings came with `b795ccf` to `0ba04e7`. Two are repaired; five are question 184.

- **Three parameters of the script took any value** ([finding](../test-findings/2027-01-01-three-parameters-of-the-script-are-not-checked.md)). `install` takes yes or no, `replace_objects` takes `all`, and `lock_attempts` a whole number; another value ends the run before it begins, as a wrong value of `dry_run` does, with the values that the parameter takes (`start` in `databases/postgresql/src/script.ts`). Before, `install=YES` was taken for no, and `lock_attempts=many` stopped the run at its first part with an error of PostgreSQL. Not changed: a schema that does not exist, and a dry run by a user who may not read the ledger (question 184 (e)).
- **`check` on a database at the first release did not say which side is newer** ([finding](../test-findings/2027-01-01-check-after-the-first-release-does-not-say-which-is-newer.md)). Such a database names no release before its own, and `MigAceCheck` took the missing row for a ledger of before the format 5. A database that names its release is of that format; a build at another release is the newer one then. M7.24-AC-12 names two cases in which the check cannot tell, a script that no release has and a ledger of before the format, and this was neither; one assertion of its test had held the wrong answer.

Breaks: `tools/break-series/breaks/t12-parameters-and-the-first-release.json`, five, all noticed. The server stage passed on PostgreSQL 14 (278).

# One of T13: the language server ended at a snippet without a name

[Finding](../test-findings/2027-01-01-language-server-ends-at-migration-without-a-name.md). `migration:` without a name is how every snippet begins. The parser mends the tree and leaves the name of the entry out, and `slugOf` of `migql/src/model/snippet.ts` asked the name for its text; the exception came out of the building of the document and ended the process. It gives no slug for such an entry now. The guard around the work on one document, which the tester also names, is question 185 (b).

# The Windows job once more: two tests at their limit

The run of `53c4908` was red on Windows alone: `hard-cases.test.ts` and `objects-on-server.test.ts` each end a run after every statement of the bookshop's script in turn, with a new database for each, and both reached their limit of ten minutes. In the last green run the first had taken 357 seconds on Windows and 55 on Linux. The script has a few statements more since M7.39, and each is one more database. On Windows these two tests take every third statement now (`EVERY_STATEMENT` in `migql/test/server/support.ts`); Linux and macOS take each, so every statement is still cut somewhere in every run of the workflow.

# Two of T13 and of the time zone, in the evening

- **A time zone that the proof knows and no server** ([finding](../test-findings/2027-01-01-time-zone-that-the-server-does-not-know-is-proven.md)), about the setting `postgresql.time-zone` that was built the same day. PGlite knows 598 names, and the official images of PostgreSQL lack 113 of them, the old names that Debian keeps in a package of its own: `US/Eastern` was proven and failed at the first run. The setting refuses a second name of a zone now and says the name of today (`nameOfToday` in `cli/src/time-zone-names.ts`, 150 names from the links of the time zone database 2026f, written by a script from `tzdata.zi`; `UTC` is the one link that is taken). Not covered: a name that is new in the database and that an old server does not have yet, of which the tester found one.
- **The quick fix for a foreign key dropped `on delete`** ([finding](../test-findings/2027-01-01-quick-fix-of-a-foreign-key-forgets-on-delete.md)). The action that the fix writes has the parameter `on-delete` now (`migql/src/actions/from-statement.ts`), and the table of the page *Actions* names the parameter, which it did not.

Breaks: `tools/break-series/breaks/t13-a-zone-and-a-quick-fix.json`, three, all noticed. The two other findings are question 187.

# A new sequence where the highest key is 0, in the night

[Finding](../test-findings/2027-01-01-start-behind-the-rows-stops-at-a-key-of-zero.md), about the part of M7.39-AC-15 that was built the same day. `setval` refuses a value below the first number of the sequence, so a table whose only row is the one for "unknown", with the key 0 or -1, stopped the upgrade, and the proof did not see it, because its rows have large keys. The part is the statement that the tester proposes: `select setval('<sequence>', max(<key>)::bigint) from <table> having max(<key>) >= <start of the sequence>`. A highest key below the start leaves the sequence as it is, which is right: its first number is free. The cast takes a key of the type `numeric`, which `setval` refused. And a table whose key is a text or a uuid is no longer taken for the table of a sequence with its name; such a sequence gets the `todo`.

Two other findings of the evening are question 189.

# A file that is not UTF-8

The finding of the night of 1 January, a file in Latin-1 whose letters reached the rows of a customer as the sign for "not readable", and the byte order mark at the start of a schema file, were repaired at once and became M7.40-AC-01 while the repair was written; see the [journal of M7.40](2027-01-01-m7-40-values-that-go-without-a-word.md). The other findings of that night are question 193.

# Two findings of T14

- **A schema that `pg_dump` wrote** ([finding](../test-findings/2027-01-01-schema-file-of-pg-dump-stops-at-restrict.md)): every `pg_dump` since August 2025 writes the lines `\restrict` and `\unrestrict`, commands of `psql`, and a schema file with them stopped at a syntax error at a backslash. A schema file is read without those two lines, as a baseline always was (`withoutRestrict`, now in `core/src/text-file.ts`); they become empty lines, so every statement keeps its line. Another command of `psql` in a schema file is a problem as before.
- **The message on an unknown function** ([finding](../test-findings/2027-01-01-message-sends-to-a-file-that-nobody-has.md)) sent the reader to `migql/functions.md`, a note of the vault that no package has. It names the page *Statements* of the manual now, under "Values and expressions". Naming the function to write in place of `left` is not built: the message has no list of such pairs.

Breaks: `tools/break-series/breaks/t14-a-schema-of-pg-dump.json`, three, all noticed. The copy of a break series has no vault, so the test file of the message, which reads a note of the vault, cannot run there; the changed test was seen to fail before the message was changed.

# Two more findings of T14: a sequence that a column owns, and a materialized view over another one

- **A table or a column with a bigserial could not be removed** ([finding](../test-findings/2027-01-01-table-with-a-bigserial-key-cannot-be-removed.md)). PostgreSQL drops a sequence with the column that owns it, and `mig make` wrote a drop of the sequence behind that, which found none. The model says now which column owns a sequence (`Sequence.ownedBy`, from the catalog), and `mig make` leaves the drop out where that column or its table goes (`goesWithItsColumn` in `cli/src/make/changes.ts`). Where the column stays and only the sequence goes, the drop is written as before. Who owns a sequence is no difference between two schemas: a sequence that `mig make` made for a default is owned by nobody, and the same schema from a `bigserial` owns it.
- **A materialized view over another one** ([finding](../test-findings/2027-01-01-materialized-view-over-another-one-is-forgotten.md)) was dropped in the order of the names, which PostgreSQL refuses when the lower one comes first, and was in no part at all when only the lower one changed. `mig make` asks now which of the views names another one in its query, as a word of its own (`builtOn`): what is built on another goes before it and comes behind it, and a view over one that changes goes and comes with it, though its own query stays (`materializedViewChanges`). The parts carry that order between snippets too, with the keys `view-gone:<name>` and `view-there:<name>`, so that two such views are one snippet where they need each other.

The rule reads the query as a text. A name that stands in it as a word and means something else, such as a column of the same name, makes one view go and come that need not; nothing is lost by it, the view is filled again.

Cases of the round trip hold both. Breaks: `tools/break-series/breaks/t14-a-sequence-that-is-owned-and-a-view-over-a-view.json`.

# A table that goes while another table goes on with its numbers

[Finding](../test-findings/2027-01-01-sequence-that-another-table-uses-stops-the-drop-of-its-owner.md): a table with a `bigserial` goes, `schema/` keeps the sequence for another table, and PostgreSQL refuses the drop of the table because the default of the other table hangs on the sequence that would go with it. `mig make` writes a part before the drop now, `alter sequence … owned by none` (change `sequence-of-its-own`, `letGo` in `cli/src/make/changes.ts`), for a column that goes as for a table. The part gives the keys that the drop of the table and of the column wait for, so the order does not rest on its place in the list. A case of the round trip holds it; the breaks are in the file of the sequence that is owned.

Four findings of the same push are not repaired yet. A materialized view that reads a view of `schema/` is question 199. A comment that is taken from a function, a function that returns the rows of a view, and a plain view over a materialized view change the script and come next.

# Three findings that change the script: what hangs on a view

- **A comment that is taken from a function or a procedure stayed** ([finding](../test-findings/2027-01-01-comment-taken-from-a-function-stays.md)). `create or replace` keeps the comment of a routine. The run takes the comment away right after it replaced a routine, and the statements of `schema/` that follow write the one that `schema/` has (`migace_object` in `databases/postgresql/src/script.ts`).
- **A function that returns the rows of a view, or takes one, blocked every change of the view** ([finding](../test-findings/2027-01-01-function-that-returns-a-view-blocks-every-change-of-it.md)). Such a function hangs on the row type of the view, or on the array of it, and `migace_using` looked only for what hangs on the relation itself. It follows the row type now, where the whole relation is asked for and not one column: a change of a column of a table does not take a function away that returns the rows of that table, because PostgreSQL does not refuse it. And where the view and the function both go, the stage that drops what `schema/` no longer has drops such a routine before the views (`dropGone`).
- **A plain view over a materialized view blocked its change** ([finding](../test-findings/2027-01-01-view-over-a-materialized-view-blocks-its-change.md)). A step of the plan named the tables that it drops, and a materialized view that a native part drops is named with them now (`materializedViewsDroppedBy` in `migql/generators/postgresql/plan.ts`), so the run takes away what is built on it before the step and brings the views of `schema/` back at its end.

The script of every project with a function or a procedure changed by one statement, so the fingerprint of the bookshop and its release files are written again. Tests: `migql/test/script/objects.test.ts`; breaks: `tools/break-series/breaks/t14-what-hangs-on-a-view.json`. The page *Views, functions and triggers* has two sentences more.

Not played: a function on the row type of a view in a rolling upgrade, where the phase `start` leaves every function that exists as the older version uses it.

# A foreign key of a partitioned table, before PostgreSQL 18

[Finding](../test-findings/2027-01-02-statement-of-postgresql-18-is-written-for-an-older-one.md), severity "breaks an upgrade": `constraint-add-foreign-key` adds the key as `not valid` and validates it in a second step, and PostgreSQL takes `not valid` for a foreign key of a partitioned table only since version 18. The proof runs on 18, so it passed, and the upgrade of a customer with 15, 16 or 17 stopped.

The build does not know which table has partitions, so the step asks the database: its first statement is a block that adds the key in one statement, checked at once, where the server is older than 18 and the table is partitioned, and as `not valid` everywhere else (`foreignKeyValidatedLater` in `migql/generators/postgresql/actions.ts`). The validation that follows finds nothing to do there. The copy of a foreign key in a rename in two phases had the same words and asks the same (`rename-in-phases.ts`). On such a server the key is checked under the strong lock of the table, which is what PostgreSQL offers there.

The generated SQL of every `constraint-add-foreign-key` changed, and with it the script and the fingerprint of every project that has one. Tests: `migql/test/server/partitioned-table-on-server.test.ts`, which this computer plays on PostgreSQL 14, where the old form fails; on a server of version 18 the tests pass with either form. Breaks: `tools/break-series/breaks/t14-a-foreign-key-of-a-partitioned-table.json`, which are noticed only on a server before 18.

The other rows of the finding are question 200: the proof does not know what an older server refuses.

# A native part under a view, the owner of what goes for a time, and a view with a star

- **A native part that changes the type of a column or drops it stopped at every view that reads the column** ([finding](../test-findings/2027-01-02-native-part-does-not-move-a-view-out-of-its-way.md)). The build read the columns that a part changes from MigQL alone. It reads a native `alter table` with the parser of PostgreSQL now, every `alter column … type` and `drop column` of the statement (`columnsChangedByNative` in `migql/generators/postgresql/plan.ts`), and the run takes the views and routines away that use them, as for MigQL. A `do` block says nothing that the build reads, and a view stays in its way there; a key at the part that names the columns would be the way, and nobody asked for it yet.
- **What a run takes away for a time came back with the user of the run as its owner** ([finding](../test-findings/2027-01-02-view-or-function-that-goes-for-a-time-has-another-owner.md)), which for a function with `security definer` means other rights. The owner of a view, a function or a procedure of `schema/` is saved with its grants and given back behind them (`migace_owner` in `databases/postgresql/src/script.ts`). Where PostgreSQL refuses that, because the user of the run is no member of the role, the run goes on and says in one notice which statement was refused. `with grant option` is still not kept: that is the older finding of 31 December.
- **A view with `select *`** ([finding](../test-findings/2027-01-02-view-with-select-star-does-not-get-the-new-column.md)) is question 201. What is built is the message: `mig make` no longer calls the difference a defect of its own, names the view, says why it keeps the columns of before and to write the columns out (`whyTheyDiffer` in `cli/src/make/views-with-a-star.ts`). The finding stays `new` until the answer.
- **Partitions that the application makes** are question 202.

Breaks: `tools/break-series/breaks/t14-a-native-part-and-an-owner.json` and `t14-a-view-with-a-star.json`.

# A column that is computed when it is read

[Finding](../test-findings/2027-01-02-virtual-column-becomes-a-stored-one.md): PostgreSQL 18 has computed columns that are not stored, `generated always as (…) virtual`, and the model read the expression alone. `mig make` wrote such a column as `stored`, which writes the whole table again under a lock, and the proof passed, because both sides read alike.

A column of the model says `virtual` now where PostgreSQL computes it when it is read (`pg_attribute.attgenerated = 'v'`); a stored one and an ordinary column say nothing, so no model of before changes. The comparison holds it as the property "computed when it is read". `mig make` writes `virtual` in `add column` and `create table`, and from stored to virtual and back it writes the `todo` of a changed expression, which says "computed when it is read (virtual)" for the first direction: PostgreSQL cannot change it in place.

Not built: the last sentence of the finding. With `postgresql.version: 15` the word `virtual` is an error of syntax at the customer, and the proof on 18 takes it; that is question 200.

Breaks: `tools/break-series/breaks/t14-a-virtual-column.json`.

# A rename in two phases on a partitioned table: the names of a foreign key on the partitions

[Finding](../test-findings/2027-01-02-indexed-column-of-a-partitioned-table-cannot-be-renamed-in-a-rolling-upgrade.md), its second half: the phase `finish` gave the copy of a foreign key its name on the table, and PostgreSQL does not carry a new name of a constraint to the partitions, so each kept `mig_n_<digits>_<name>`. The step renames the key of every partition first now, found by `conparentid` down every level, and then that of the table (`rename-in-phases.ts`). Test: `migql/test/server/partitioned-table-on-server.test.ts`.

The first half, an index or a unique constraint of such a column, which the rename builds `concurrently` and PostgreSQL refuses on a partitioned table, is question 203. The finding stays `new`.

# A foreign key that comes between the phases of a rename, and the search path of a dump

- **A foreign key that one release adds in `finish`, and the next release renames its column** ([finding](../test-findings/2027-01-02-key-added-in-finish-and-its-column-renamed-stops-who-skips-a-release.md)). Who jumps over the first release runs the `start` of both and then the `finish` of both: the copies of the foreign keys are made at `start`, when the old column has no key yet, and at `finish` the part of the first release adds the key to the old column. The `finish` of the rename then looked for a copy that nobody had made, and stopped with a name of MIG-Ace that leads nowhere. It makes the copy now where it is missing, checked at once (`rename-in-phases.ts`): the step holds the strong lock of the table anyway, because it drops the old column. Test: `migql/test/script/rename-in-phases.test.ts`. Not played on a partitioned table, and not for an index or a unique constraint that comes between the phases in the same way; those follow the description under `new-column`, which the author writes.
- **A view behind a file of `pg_dump`** ([finding](../test-findings/2027-01-02-view-beside-a-dump-can-be-written-neither-way.md)). Every dump empties the search path of its session with `select pg_catalog.set_config('search_path', '', false)`, and the files of `schema/` run in one session, so a view in a later file found no schema to be created in, while a view with `public.` is refused by the rule that an object names no schema. The reader of `schema/` leaves exactly that statement out (`EMPTIES_THE_PATH` in `migql/generators/postgresql/schema-folder.ts`): the dump names the schema of each of its own objects and reads the same without it. Any other statement about the search path stays as the author wrote it.

Breaks: `tools/break-series/breaks/t14-a-key-that-comes-late-and-the-path-of-a-dump.json`.

# A fill with one value under a unique rule, and a unique rule that comes in `finish`

- **A column of a unique constraint gets mandatory** ([finding](../test-findings/2027-01-02-fill-with-one-value-under-a-unique-rule-is-proven-and-stops.md), "breaks an upgrade"). `mig make` writes the fill of the empty rows with a `todo` for its value, the author takes the new default, the proof passes, and a customer with two rows that differ only in this column while it is empty stops at the unique constraint. Empty values are never equal, so the schema of before allowed such rows, and no row of the proof has them. The `todo` of the fill names the unique constraint or the unique index now and says why one value for all is not enough (`uniqueRuleOf` in `cli/src/make/parts.ts`, `TODO.value`); the page *Generated snippets* says the same. Not built: the second idea of the tester, a pair of such rows in the proof, which would find the mistake also where the author wrote the fill by hand; and the question of an author at a terminal, who gives the value before any `todo` is written, says nothing of it yet. The finding stays `new` for those two.
- **The new version needs the unique rule that comes in `finish`** ([finding](../test-findings/2027-01-02-new-version-needs-the-unique-rule-that-comes-in-finish.md)). The page *Zero downtime* says it below its table now, with the way of a team: the constraint in one release, the statement that needs it from the next. The note in the proof that the tester proposes is not built; the finding stays `new`.

Breaks: `tools/break-series/breaks/t14-a-fill-under-a-unique-rule.json`.

# A database that is up to date, beside the run of another schema

[Finding](../test-findings/2027-01-02-up-to-date-database-stops-beside-another-run-and-blames-a-pooler.md), "breaks an upgrade": a runner that finds the fingerprint of its script in the database sends no statement of the script but the last ones, behind `-- @migace finally`, which give the parameters of the caller back. The block among them that looks for a session in which the settings of the run stayed found the run of another schema of the same database, which holds its lock and does nothing between two of its statements, and ended with `MA007`: it told the host to end that session and to look for a pooler.

A lock counts as left behind only where it is the lock of the schema of this run now (`OWN_SCHEMA`, `LEFT_BEHIND` in `databases/postgresql/src/script.ts`). The session knows that schema from its run, or, where no statement of the script ran, from the parameter `schema` of the caller. A session that strayed and knows neither takes every lock of a run as before, because it cannot tell; so the stop for a real pooler is what it was, which the older plays of `migql/test/server/settings-of-a-run-on-server.test.ts` hold. The same expression stands in the check of every statement, so a run that finds itself in another session no longer names the run of another schema either.

Not changed: a caller that gives no parameter `schema` and finds its database up to date still sees the run of another schema. The Java runner and the library always give it.

Breaks: `tools/break-series/breaks/t14-up-to-date-beside-another-run.json`, on a server.

# A session that takes no notices

[Finding](../test-findings/2027-01-02-dry-run-is-silent-where-notices-are-off.md): a script speaks by `raise notice`, and where a database or a role has `client_min_messages = warning`, a dry run said nothing and ended with 0, a run showed no part, and a run that waits for the lock of another said nothing. "Six parts are waiting" and "nothing to do" looked the same.

The script keeps the setting of the session with the others now (`session_client_messages`) and sets `client_min_messages` to `notice` for the time of the run, only where it was `warning` or `error`: a session that asks for more keeps what it asked for. It is set behind the lock of the run and given back with the other settings, by the rule of M7.32 that a run sets something for its session only where it holds its lock, so that nothing stays in a session of a pool.

The first version set it before the lock, so that the wait for the lock of another run would be said too. The play of a pooler on a server (`settings-of-a-run-on-server.test.ts`) stopped that: a setting of before the lock can stay in a session that holds none. So one thing of the finding is not repaired: **a run that waits for the lock of another run still says nothing in such a session.** An error is said as ever.

`raise info`, the other way that the tester names, would change the word before every line of `psql` and with it every page that shows one.

Tests: `migql/test/script/behaviour.test.ts`; breaks: `tools/break-series/breaks/t14-a-session-without-notices.json`.

# A unique column whose made-up values run out

[Finding](../test-findings/2027-01-02-baseline-never-ends-with-a-unique-hash-or-enum.md): the writer of a generated row asks for the next value of a unique column until the table does not have it, and for an enum, a boolean, a `bytea` and a `jsonb` every next value was the same one. `mig baseline` and `mig test` never ended and said nothing.

A unique `bytea` and a unique `json` or `jsonb` get another value in each row now. Where the next value is the one of before, the writer stops and refuses the row with a sentence that names the table, the column and its type and says to give the value in the entry (`unique` in `databases/postgresql/src/test-rows.ts`); `mig baseline` leaves such a row out and names it, as it does for a check that it cannot read. An enum has more labels than the first, and a key of a reference and an enum could take them in turn; that belongs to what is still to do of M7.41-AC-16, "the values in turn".

The refusal has no break of its own in the series: without it the tests do not end, which the tool counts as noticed only after its limit of fifteen minutes. Tests: `databases/postgresql/test/test-rows.test.ts`, `cli/test/first-baseline.slow.test.ts`. Breaks for the two types: `tools/break-series/breaks/t14-values-that-run-out.json`.

# A rename in two phases and an exclusion constraint

[Finding](../test-findings/2027-01-02-rename-in-two-phases-takes-the-exclusion-rule-away.md), "loses or damages data": a column of an exclusion constraint, such as the rule that no room is booked twice, was renamed in a project with rolling upgrades. The rename goes by way of a second column, the description under `new-column` has no words for an exclusion constraint, the constraint went with the old column at `finish`, and the proof, which does not compare exclusion constraints, said "Proven". A new installation refused what an upgraded one took.

The first step of the rename asks the catalog now and stops at a column of an exclusion constraint, with the name of the constraint and the way that the other refusals of that step have: rename it with the application stopped, in a native part (`rename-in-phases.ts`). So the walk of `mig test` is red for such a rename, and a customer's upgrade stops at `start`, before anything changed. An exclusion constraint of other columns stops nothing. The plain rename of a project without rolling upgrades is one statement of PostgreSQL and keeps the constraint, as before.

Not built: `mig make` does not say it when it writes the rename, because the model has no exclusion constraints; the author learns it from the proof.

Tests: `migql/test/script/rename-in-phases.test.ts`; breaks: `tools/break-series/breaks/t14-a-rename-and-an-exclusion-constraint.json`.

# A replicated table after a rename in two phases, and a file that cannot be read

- **After a rename in two phases a replicated table took no update and no delete** ([finding](../test-findings/2027-01-02-rename-in-two-phases-stops-writes-of-a-replicated-table.md)). The index by which a replica finds a row (`replica identity using index`) went with the old column at `finish`, and the index of the new column, which got its name, did not get the mark. The step of the phase `finish` reads now which index of the old column has that mark, and which one the table is clustered by, before the column goes, and gives both marks to the index of that name at its end. Where the table has no index of that name then, as after a rename without a description, the run says so in a notice with what it means for a table that publishes its changes. Not built: the dry run says nothing of it beforehand, and the options of an index (`reloptions`) are not carried over.
- **A file of `schema/` that cannot be read was "an error of MIG-Ace itself"** ([finding](../test-findings/2027-01-02-file-that-cannot-be-read-is-called-an-error-of-mig-ace.md)), with a stack trace, and a folder whose name ends in `.sql` without its name. `readText` of `core/src/text-file.ts` refuses such a file as `FileNotRead`, with the file as the message names it and the reason in words (a folder; not there, as a link whose target is gone; no right to read), and a command ends with the code 2 of a mistake of the project. The error keeps the code of the system for a caller that asks whether a file is there.

Tests: `migql/test/script/rename-in-phases.test.ts`, `core/test/text-file.test.ts`, `cli/test/compile.test.ts`. Breaks: `tools/break-series/breaks/t14-marks-of-an-index-and-a-file-not-read.json`.

# Rows that differ in the two columns of a rename when `finish` comes

[Finding](../test-findings/2027-01-02-rows-that-arrive-by-replication-between-the-phases-lose-the-renamed-value.md), "loses or damages data": between the phases of a rename a trigger keeps the old column and the new one the same. Rows that arrive by logical replication, or by a load with `session_replication_role = replica` or with the triggers of the table off, do not run it, so the new column keeps the value of before or stays empty. The phase `finish` dropped the old column, and the newer values were gone for good.

The step of the phase `finish` counts the rows in which the two columns differ now, before it drops anything, and stops where there is one: with the number, what can have caused it, and what to do (`rename-in-phases.ts`). It does not choose a value, because each version of the application may have written either column. A second `finish` goes on when the rows are the same again. The count reads the whole table once, under the lock that the step holds for the drop; on a large table that is time in which writes wait, and it is the price of not losing a value.

Not built: `enable always` for the trigger at `start`, with which the difference would not arise for replication at all. It is one more statement of the step that makes the trigger, and that step is one statement today, which `psql` and the runners count; it wants a play with a publisher and a subscriber on a server first. The dry run of `finish` does not say it beforehand either. The finding stays `new` for those two.

The neighbour of the same push, a history trigger with `select old.*` that writes into the wrong columns after an upgrade, is question 204.

# A trigger that names a column which a part changes

Two findings, both "breaks an upgrade": [a column that a trigger names can neither go nor get a wider type](../test-findings/2027-01-02-column-that-a-trigger-names-cannot-go-and-no-way-is-left.md), and [a rename of such a column in a project with rolling upgrades is never proven](../test-findings/2027-01-02-rename-of-a-column-with-a-trigger-of-its-own-is-never-proven.md), where a run in one go stopped half-way. A trigger with `update of <column>` or with the column in its `when` hangs on that column in the catalog as a view does, and the run took views and routines out of the way of a step and no trigger. A native part may not drop a trigger, so no way was left.

A trigger that MIG-Ace installed, by the ledger, and that names a column of the step goes before the step now (`migace_clear_views` in `databases/postgresql/src/script.ts`), with a notice that names it and a line in the log; the stage at the end of the run makes the triggers of `schema/` that are missing, so it comes back as `schema/` has it then, or stays away where `schema/` has it no more. A trigger of somebody else stays, and the step stops with the words of PostgreSQL: a run does not know how to bring it back, and the dry run says beforehand that it would stop there.

Between the step and the end of the run the table has no such trigger. In one run that is the time of the upgrade with the application stopped; in the phase `finish` of a rolling upgrade the new version runs meanwhile, for the length of the parts that follow. The rename in two phases is played in one run; its two phases apart are not.

Not built: the dry run does not name the triggers of `schema/` that would go for a time.

Tests: `migql/test/script/objects.test.ts`; breaks: `tools/break-series/breaks/t14-a-trigger-that-names-a-column.json`.

# A database that is up to date, beside another run of the same schema

The workflow found what the repair of the morning had left: in the run of `8d18e5f` the samples on Linux failed in the rolling upgrade of the Spring Boot sample. Three runners ask for the phase `start` at once; the second waited, found the phase done and sent the last statements of the script alone, while the third held the lock of the **same** schema between two of its statements. The block that looks for a session in which the settings of a run stayed took the third runner for one, and the second ended with `MA007`. The repair of the morning had only left out the run of another schema. The test says that it failed there once before, in run 53011526614, and nothing had told why.

A first try, "a session that has the parameters of the caller and no note of a run has nothing to give back", was too blunt: the play of a pooler on a server showed a round in which it kept the run from naming the session where its settings had stayed. The runner knows what the script cannot: that it sent no statement of the script. So it says so, with `select set_config('migace.nothing_sent', 'yes', false)` before the last statements, and the block ends there without looking for a lock (`databases/postgresql/src/runner.ts`, `MigAce.java`, `script.ts`). It is a rule of the client contract now, in `clients/contract/README.md`, and the four cases of a database that is up to date have the statement. A run that did send the script is judged as before.

With that rule the filter of the morning, "only a lock of the schema of this run counts", was asked in no case that a test plays: its two breaks were no longer noticed. It is taken out again, and the case of the tester, the run of another schema, is held by the same rule as this one. A run that really strays and names the sessions in which its settings can have stayed names the run of another schema among them, as it did before today.

Tests: `migql/test/server/settings-of-a-run-on-server.test.ts`, the contract cases for both runners. Breaks: `tools/break-series/breaks/t14-up-to-date-beside-another-run.json`.

# A tree whose root is its own parent

[Finding](../test-findings/2027-01-02-tree-whose-root-is-its-own-parent-gets-no-baseline.md): a table with a mandatory foreign key to itself, the common form of a tree whose root points to itself, got no baseline, and with it no table of the project did: "No row can be the first". That is not so, since a row can refer to itself.

A foreign key of a table to itself closes no ring any more (`insertOrder` in `core/src/schema/rings.ts`), and the writer of rows gives the first row of such a table, in the columns of that key, the values of the columns that they refer to in the same row (`own` in `databases/postgresql/src/test-rows.ts`). The next rows refer to a row that is there, as every foreign key does. Where the database gives the key only with the row, an identity or a serial, the first row is refused with a sentence that asks for the value in the entry, and `mig baseline` leaves it out and names it.

The test of M6.4-AC-18 had `a: a` among the rings without an order; that line is gone. A ring of two or more tables in which no key can wait is what it was.

Tests: `core/test/rings.test.ts`, `databases/postgresql/test/test-rows.test.ts`, `cli/test/first-baseline.slow.test.ts`. Breaks: `tools/break-series/breaks/t14-a-root-that-is-its-own-parent.json`.

# Around a trigger that a run takes away

[Finding](../test-findings/2027-01-02-trigger-that-a-run-takes-away-stays-away-after-a-stop.md) of the tester, a day after the repair: three things.

- **The dry run and `status` said the opposite of the run**: "would stop" at a trigger of `schema/`, which the run now takes away and makes again. A host who followed it dropped a trigger of the product by hand. The dry run says for a trigger that MIG-Ace installed that it would go for a time and be created again, and "would stop" only for a trigger of somebody else, as before (`migace_would_take_away`).
- **After a stop the trigger is gone, and nothing said so.** A view that is away makes an error that everybody sees; a trigger that is away makes none. A run that stops, at a failed part, at a lock or in another session, names the triggers that a part took out of its way and that are not there, with "Away until a run ends well" (`migace.triggers_away`, in the last words of a run). The trigger still comes back only with the end of a run that ends well; to make it again right behind the part that needed it away is not built.
- **What the host had set on the trigger was lost**: switched off, firing always, or for a replica alone. The state is kept with the ledger row of the trigger when it is taken away and set again when it is made again (`saved_grants`, which the stage of the objects runs behind every object). A comment is what `schema/` says, as for every object.

Tests: `migql/test/script/objects.test.ts`; breaks added to `tools/break-series/breaks/t14-a-trigger-that-names-a-column.json`.

# Proven with rights that the user of a host does not have

[Finding](../test-findings/2027-01-02-proven-with-rights-that-the-user-of-a-host-does-not-have.md), "breaks an upgrade": the databases of the proof have one user, a superuser, so a release can do in the proof what an owner of the schema may not do on a server. It is question 206: as whom does the proof run. What is written is the paragraph on the host page *Rights*, which names the four things that are known and says that neither the proof of the makers nor a dry run shows them. The finding stays `new`.

# The collation of a language

[Finding](../test-findings/2027-01-02-collation-of-a-language-is-unknown-to-the-proof.md): a column sorted in German, `collate "de-x-icu"`, could not be used at all: every command that builds `schema/` stopped with `collation "de-x-icu" for encoding "UTF8" does not exist`, for a collation that every PostgreSQL built with ICU has from `initdb`. The PostgreSQL in memory has the rules of ICU, `create collation … (provider = icu, locale = 'de')` works and sorts rightly, and it lacks only the rows of the catalog.

A database of MIG-Ace makes such a collation now when a text that is sent to it names one, in the catalog schema and from the tag in its name, as `initdb` would have: `"de-x-icu"`, `"de-DE-x-icu"`, `pg_catalog."sv-x-icu"` (`collationsOfLanguages` in `databases/postgresql/src/icu-collations.ts`, used by the database of the process in `pglite-database.ts`; the thread of the editor's databases has the same rule in its own file, which loads nothing of MIG-Ace). A name that is no tag of a language is left to PostgreSQL, which refuses it as a server does. The pattern takes letters, digits and hyphens alone, because the tag is put into a statement as a text; no test can tell it from a looser one, since a statement that cannot be made is passed over, so it has no break in the series. A session that only reads, as that of a dry run, cannot make a collation: the try is passed over there, and the statement that names it says what PostgreSQL says. A tag that ICU does not know is taken by ICU as it takes any tag; a server would not have that collation, and the proof does not find that.

Tests: `databases/postgresql/test/pglite-database.test.ts`, `worker-databases.test.ts`, `cli/test/first-baseline.slow.test.ts`. Breaks: `tools/break-series/breaks/t14-the-collation-of-a-language.json`.
