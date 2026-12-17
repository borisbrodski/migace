---
type: spec
status: open
milestone: M5.3
---

# M5.3 Test data

## Goal

The rows that a snippet brings are used. The proof loop inserts the rows of `testdata-before` before a snippet runs and the rows of `testdata` after it. It fills the columns that the author left out. After every snippet it checks that each table the snippet touched has a full row and a minimal row.

From then on a later snippet never meets an empty table in the proof, and a missing row is a failure of the build.

The same generated rows make the first baseline of a project: `mig baseline` installs the schema of now with its ledger, gives every table its rows, and writes the dump.

The entries are parsed since M1. Until now nothing reads them.

## Non-goals

- **Rows in the migration script.** Test data never reaches a real database.
- **Values that satisfy a check constraint.** A generated value that a constraint refuses is a failure with a hint, see M5.3-AC-22.
- **Rows for a baseline that is built from a release.** M7.
- **The quick fix of the editor** that writes the skeleton of an entry. M8.
- **Random values.**
- **Rows from an LLM.** They are [M5.4](m5-4-llm-rows.md).
- **Test data for a snippet whose parts depend on a condition.** The rows of a snippet are inserted whenever the snippet is new, whatever its conditions said.

## Builds on

- [Snippets](../architecture/snippets.md), section Test data: nothing is inserted without an entry; two modes; columns that are not given are generated; the coverage rule. **[decided]** Which tables count as affected is **[direction]**.
- [No test rows without a testdata entry](../decisions/no-test-rows-without-a-testdata-entry.md).
- [M5.2](m5-2-proof-loop.md): the proof loop, in which the rows are inserted.
- [M1](m1-migql-parser.md), M1-AC-22: the entries.
- [Answers after M4.7](../decisions/answers-after-m4-7.md): questions 75 and 77, the first baseline and the generated values. **[decided]**
- The page [Test data](../../website/src/pages/docs/test-data.md) of the website.

## Choices of this spec

Each is **[direction]**. The owner confirmed plain generated values for the proof with question 77.

1. **The script is not changed.** The loop sends the script statement by statement, as every runner does. Between the last statement of one snippet and the first of the next it sends the rows.
2. **A generated value is plain and always the same.** A text has the full length of its column in a full row and one character in a minimal row. A number is 1. The table in M5.3-AC-16 has the rest. The rule that an author can rely on: a full row finds a column that became too short, a minimal row finds a column that became mandatory.
3. **A generated key counts down from the largest value of its type.** Hibernate takes the key of a new row from a sequence in the application, so most tables have no default for it. A generated key must not meet a value that a sequence gives later. A sequence starts low, so the keys of test rows start at the top.
4. **Coverage is judged by the rows that are in the table**, not by which entry inserted them. A full row is a row without an empty column. A minimal row is a row in which every column that may be empty is empty. A row of the baseline counts like a row of an entry.
5. **`fill` must be written.** An entry without it is an error.

## Order of work

1. The checks at build time.
2. One entry to one `insert`: given values, then `any` and named rows.
3. Generated values, type by type.
4. When rows are inserted, in the proof loop.
5. The coverage rule and its report.
6. `mig baseline`.
7. The bookshop and the examples of the website.

## Acceptance criteria

### At build time

- **M5.3-AC-01** An entry needs `table` and `fill`. Without one of them it is an error that names what is missing.
- **M5.3-AC-02** A name given with `as` is used once in a snippet, over both lists. A second use is an error at the second place.
- **M5.3-AC-03** A value of a row is a literal, an expression of MigQL without a column, the word `any`, or `<name>.<column>` for a row with that name. The row must be named earlier: in `testdata-before`, or above in the same list. Any other name in a value is an error.
- **M5.3-AC-04** A column is given once in a row.
- **M5.3-AC-05** Test data changes neither the script nor a checksum. A test compiles a project with and without its test data and compares both.

### When rows are inserted

- **M5.3-AC-06** A snippet is new for a baseline when the ledger of the baseline has no part of it as done, before the script starts.
- **M5.3-AC-07** For a new snippet the rows of `testdata-before` are inserted before its first statement, and the rows of `testdata` after its last, in the order of the entries.
- **M5.3-AC-08** For a snippet that is not new, nothing is inserted. When only some of its parts are done in the baseline, the report says that its test data was left out.
- **M5.3-AC-09** Nothing is inserted during a second run and during an install.
- **M5.3-AC-10** The script that runs is the file that `mig compile` wrote, byte for byte. After the run the session is as the script expects it: the criteria of M4.4 on the session hold for a run with test data.
- **M5.3-AC-11** The triggers of a table fire for a test row, as they do for a row that an older application writes during an upgrade.

### From an entry to a row

- **M5.3-AC-12** Every entry becomes one `insert` into the table of the entry in the schema of the run. Names are exact. A given value is written by the generator of statements, as in an `insert` of a part.
- **M5.3-AC-13** `any` as the value of a column with a foreign key takes the key of the row of the referenced table that has the smallest key. On a column without a foreign key it is an error that names the column. When the referenced table is empty, it is an error that names the table and says: add a row for it first.
- **M5.3-AC-14** `<name>.<column>` is the value that the named row has in that column in the database, also when the database or a trigger gave it.
- **M5.3-AC-15** Columns that are not given:

  | Column | `fill: all` | `fill: required` |
  |---|---|---|
  | has a default, or is an identity column | left to the database | may be empty: empty. Mandatory: left to the database |
  | computed by the database (`generated always as`) | left to the database | left to the database |
  | has a foreign key | as `any` | may be empty: empty. Mandatory: as `any` |
  | any other column that may be empty | generated | empty |
  | any other mandatory column | generated | generated |

  "Empty" is written as `null` in the statement, so a default does not fill it.
- **M5.3-AC-16** Generated values:

  | Type | `fill: all` | `fill: required` |
  |---|---|---|
  | text with a length | as many characters as the length | one character |
  | text without a length | 30 characters | one character |
  | whole numbers, `numeric`, floating point | 1 | 1 |
  | `boolean` | true | false |
  | `date` | 2000-01-01 | 2000-01-01 |
  | time stamps, with and without zone | 2000-01-01 00:00:00, UTC | the same |
  | `time` | 00:00:00 | the same |
  | `uuid` | built from the number of the row | the same |
  | `json`, `jsonb` | `{}` | `{}` |
  | `bytea` | one byte | one byte |
  | an enum | its first label | its first label |
  | an array | one generated element | no element |

  A generated text is made of the name of the column, repeated or cut to the length, so a reader of a failed row sees where a value came from.
- **M5.3-AC-17** A column that alone is a primary key or unique gets a value that no row of the table has. A whole number counts down from the largest value of its type. A text ends with a number. A `uuid` has the number in it. For a key of several columns, the first column that is generated makes the row different.
- **M5.3-AC-18** A foreign key of several columns takes all its columns from the same row of the referenced table.
- **M5.3-AC-19** A column of a type that the table above does not have is an error that names the table, the column and the type, and says: give a value in the entry.
- **M5.3-AC-20** Two proofs of the same project give the same rows. A test compares the content of the tables. No value depends on the time, on the computer or on chance.

### Failures

- **M5.3-AC-21** A row that PostgreSQL refuses fails the proof of this baseline. The report has the snippet, the file and line of the entry, the statement and the message of PostgreSQL.
- **M5.3-AC-22** When a check constraint refused a generated value, the report adds the column and says: give this column a value in the entry.
- **M5.3-AC-23** An entry for a table or a column that does not exist at that moment fails with the name and the moment: before the snippet or after it.

### The coverage rule

- **M5.3-AC-24** After a new snippet and its `testdata`, every affected table must have a full row and a minimal row, as in choice 4. A table in which no column may be empty needs one row.
- **M5.3-AC-25** Affected are: a table that the snippet created; a table of which a column was added, removed or changed in type, length or whether it may be empty, found by comparing the model before and after the snippet; a table that a data statement of MigQL or an action wrote. A snippet with a native part that changes data affects every table. A table that the snippet dropped is not affected.
- **M5.3-AC-26** A snippet that only adds an index, a constraint or a replaceable object affects no table.
- **M5.3-AC-27** A table without the row fails the proof of this baseline. The report names the table, the kind of row that is missing, the columns that stand in the way, and the snippet that needs the entry:

  ```text
  test data
    ✗ review has no row with a value in every column
      missing: review_text
      Add a testdata entry with "fill: all" to 20260309-1400-review-table.
  ```

  For a minimal row it lists the columns that are never empty.
- **M5.3-AC-28** The rule is checked for every baseline, for the snippets that are new for it.
- **M5.3-AC-29** The report of `mig test` has a line for the test data of a baseline, with the tables that got rows.

### The bookshop and the website

- **M5.3-AC-30** The snippets of the bookshop have the entries that the coverage rule needs, written as the website writes them. `mig test` in the bookshop passes with the rule.
- **M5.3-AC-31** The examples of the page Test data run: the two rows of `review`, the chain of `maria`, `first_order` and the order item, and the two rows of `testdata-before` with untidy status values. Each is a test on the bookshop.
- **M5.3-AC-32** The story of the page Fixing mistakes is a test. With the first, wrong form of the part that links the status of an order, the order of the row `'shipped '` of `testdata-before` ends with the status `UNKNOWN`, and the proof passes: the mistake is silent. With a `verify-after` that says that no order with a known status ends as `UNKNOWN`, the proof fails for the wrong form and passes for the corrected one. Test data makes a mistake visible; a check makes the build fail.
- **M5.3-AC-33** A broken copy of the bookshop without the `fill: all` entry of `review` fails with the report of M5.3-AC-27.
- **M5.3-AC-34** The status page of the website says that test data and the coverage rule are built. The journal lists where the tool and the page Test data differ.

### The first baseline

- **M5.3-AC-35** `mig baseline <name>` makes the folder `baselines/<name>/` with one file `<name>.sql`. A name that a baseline has already is an error with exit code 2, unless `--replace` is given.
- **M5.3-AC-36** It reads the project as `mig compile` does and runs the script on an empty PGlite database. The result is the install of M4.6: the schema of now, and a ledger in which every snippet is recorded as included.
- **M5.3-AC-37** It gives every table of `postgresql.schema` a full row and a minimal row, with the generated values of this spec. A table in which no column may be empty gets one row. The ledger gets no rows.
- **M5.3-AC-38** (changed by [M6.4](m6-4-corrections.md): a reference in a ring is set at the end, and a mandatory ring works when a key is deferrable) The tables get their rows in the order of their foreign keys. A foreign key that may be empty and points to a table that gets its rows later stays empty. A ring of mandatory foreign keys is an error that names the tables.
- **M5.3-AC-39** It writes the database with `pgDump`, as in M5.1-AC-26. The file loads with M5.2 and passes `mig test`.
- **M5.3-AC-40** The same project gives the same file, byte for byte, on Linux, Windows and macOS. The command prints the file, the tables and the number of rows.
- **M5.3-AC-41** A test makes a baseline of the bookshop, then adds a snippet to a copy, and `mig test` migrates the baseline with only that snippet.

## Open points

- Simple check constraints, such as a list of allowed values or a lower bound, could be read and obeyed by the generator. Not in the first version.
- A project could name the sequence of its keys in a setting, so that a generated key comes from it, as the website says. Not in the first version.
- Question 4: the spelling of the shortcut for "some row of the referenced table". This spec uses `any`, as the website does.
- Question 3: the values of a row are expressions with the quotes of SQL, as the grammar reads them since M1.
