---
type: journal
date: 2026-12-29
milestones: [M7.25]
---

# M7.25 The first test round, and keywords in native SQL

What was built for [M7.25](../specs/m7-25-the-first-test-round-and-keywords.md), criterion by criterion, in the order that the review set.

## AC-05 `npx mig` runs a stranger's package

- **The package has its command under two names,** `migace` and `mig` (`tools/package/package.mjs`). Through `npx`, only `migace` is safe: it is the name of the package, so `npx` can take it from nowhere else.
- **Fifteen places wrote `npx mig`:** three pages of the website, the README of the repository and of the package, the plain Java sample with its script, the tests of the package and `CLAUDE.md`. All write `npx migace` now. No message of the command named `npx`.
- **The page "Getting started" says why,** without writing the form itself.
- **The test** is `tools/commands/npx.test.ts`: it reads every text file of the repository outside the vault and fails for `npx`, with or without options, followed by `mig` as a whole word. The vault is left out, because it records what was found.
- **The test of the installed package** runs the command as `npx --no-install migace`, and one test asks for both names in `node_modules/.bin`. It ran here with the network: 22 passed.
- A sample or a pipeline that calls the command in a list of arguments, such as `['npx', 'mig']`, is not seen by the test. None exists.
- Deliberate breaks: `m7-25-npx.json`, three, all noticed. The break of the manifest of the package was seen red before the code, and has no entry: the tests of `tools/package` do not run in the copy of a series.

## AC-01 A baseline of a large schema does not return

### The cause

It is in PGlite, in the tool that runs `pg_dump` (`@electric-sql/pglite-tools`), and the newest versions have it too (PGlite 0.6.4 with its tools 0.5.4, tried on 29 December).

- `pg_dump` talks to the database through two functions of the tool: one writes bytes, one reads the answer.
- libpq, inside `pg_dump`, writes at most 8192 bytes at a time. The tool hands every piece to the database as if it were a whole message of the protocol.
- A query of `pg_dump` lists the tables of the schema. From about 600 tables on it is longer than 8192 bytes and comes in two pieces. The database answers nothing to the first piece, the read function returns 0 bytes, and `pg_dump` asks again without an end. This loop holds the whole process: not even a timer of the command runs.
- It is the number of tables, as the review saw. 1,200 tables without a key or an index hang; 600 tables with a key and an index do not.

### What MIG-Ace does

- **The pieces are joined.** `databases/postgresql/src/whole-messages.ts` gives `pg_dump` the database behind a wrapper: what is written is kept until it is whole messages, and then passed on. `wholeMessages` reads the lengths of the protocol; the first message of a connection has no type, and a length that cannot be passes everything on, so that nothing waits without an end.
- **No newer version is needed,** and none would help.
- **What was tried with the wrapper:** 1,000 tables with a key, an index and rows in every build (`cli/test/large-schema.slow.test.ts`, under five seconds); by hand 2,500 such tables, dumped in one second and loaded in three. From about 3,000 PostgreSQL says `out of shared memory`: one transaction holds a lock for every table and index, when a dump is loaded and when `pg_dump` reads. That is a message and no hang. The website says these sizes on the page "How MIG-Ace is tested", and the page of the status names the defect.

### A call that does not return says so

- A timer of the command cannot do it: the database holds the thread. `databases/postgresql/src/still-waiting.ts` starts a second thread that looks at a clock which every call of a database in memory sets. After half a minute without an answer it writes to the error output, and again every half minute: "mig: the PostgreSQL in memory has been writing the dump of the database for 30 seconds and has not answered. …". It writes with a call that does not need the first thread.
- The thread starts with the first database of a command and keeps no command alive.
- A statement of a snippet that really takes longer than half a minute in `mig test` gets the same line. That is true and harmless.

### To report to PGlite

Not reported yet: an issue in a public tracker is the owner's word. The small script:

```js
import { PGlite } from '@electric-sql/pglite';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';
const pg = await PGlite.create();
for (let i = 0; i < 1200; i += 100) {
    await pg.exec(Array.from({ length: 100 }, (_, k) => `create table t${i + k} (id bigint);`).join(''));
}
await pgDump({ pg });   // never returns; with 500 tables it returns at once
```

### Tests

`databases/postgresql/test/whole-messages.test.ts`, `still-waiting.test.ts`, `pglite-database.test.ts`, `cli/test/large-schema.slow.test.ts`. Deliberate breaks: `m7-25-large-schema.json`, thirteen. The break that takes the wrapper out of the dump has no entry: the test with a thousand tables then holds its process, which was seen before the code.

## AC-06 The kinds of `todo`

- `mig make` writes nine kinds of `todo`. Their texts stood in the code where each is written; they are in one place now, `cli/src/make/todos.ts`, each with the words that it starts with.
- The page of generated snippets has a table of the nine: the start of the `todo`, what `mig make` met, and what to do.
- `tools/website/todos.test.ts` holds the table against the code: the same kinds, by their first words. A tenth kind in the code without a row fails it. `cli/test/make/todos.test.ts` holds every text against the words of its kind.
- The copy of a break series leaves out every folder named `website`, the tests in `tools/website/` among them. So the two deliberate breaks of `m7-25-todos.json` prove the test of the texts, and the test of the table was seen red before the table was written.

## AC-08 and AC-09 Keywords in native SQL

### What is built

- **`migql/src/lsp/native-keywords.ts`:** `nativeKeywords(dialect, before)` reads the SQL up to the place with the grammar of tree-sitter and asks its tables which symbols can follow the state behind the last word (`lookaheadIterator`). The symbols of keywords are called `kw_…` in the grammar of PostgreSQL; they are the words that are offered, sorted. No statement has a case of its own.
- **Where the grammar cannot say, nothing is offered.** Two signs, both from the reading itself: the state behind the last word is 0, the state of a reading that is lost; or the last word is one that the reading put in itself to go on (`isMissing`). An error somewhere in the tree is no sign: `create ` is an unfinished statement and has one, and the list behind it is right.
- **The completion** (`getCompletion` in `migql-completion-provider.ts`): inside the SQL of a database, under `native` or in an item of `new-column`, nothing of MigQL is offered, only these keywords. The word that is being typed is cut off before the grammar is asked, and a chosen word replaces it. The place may stand behind the last word of the text, or at the start of a text that is still empty.
- **AC-08:** nothing is reported from the reading, and nothing formats.

### What it offers

| Text before the place | Offered |
|---|---|
| (empty) | 55 words that start a statement |
| `create ` | 47: `index`, `table`, `sequence`, `unique`, … |
| `alter table orders ` | 74: `add`, `alter`, `drop`, `rename`, … |
| `delete from orders where id = 1 ` | 52: `and`, `or`, `returning`, … |
| `select id from `, `… where `, `… not ` | nothing |

The lists are loose: the tables of an LR parser merge places that look alike, so `alter table orders ` also offers `select`. The owner said that a long list is fine.

### Names of tables and columns: left out

The criterion allows to leave them out if they are unreliable, and they are. The grammar can say whether a name may stand at a place (the symbol `identifier` is among what may follow), but not whether it is a table or a column, and above all: the places where an author wants a name are behind `from`, `join`, `set` and `where`, and exactly there the reading is lost or has put in a word, so nothing is known. Names would be offered behind `update ` and as an alias behind `from orders `, and not where they are wanted. To do it right needs a list for each grammar of the kinds of node that hold a table, and a way to read an unfinished piece, which is more than a small step.

### Tests

`migql/test/lsp/native-keywords.test.ts`, `migql/test/lsp/native-completion.test.ts`. Deliberate breaks: `m7-25-native-keywords.json`, thirteen, all noticed; one was not noticed at first, because the test of the order looked at a place where the grammar's own order is the alphabet.

## AC-07 The sample is the bookshop (30 December)

### The decision that was needed

The sample had a story of its own: version 1.0.0, and 1.1.0 in which a book gets a language. Three sets of tests live on that story: the upgrade of the sample, the rolling upgrade, and the cluster. The coder proposed to the owner on 29 December, in the chat: the sample itself becomes the bookshop exactly, and a folder `next-state/` holds the next version, the book with a language. The owner answered "continue implementation" and named no other way, so it is built so. The other way, the releases of the bookshop as versions of the application, would need the entity classes of every release.

### What is built

- **The project of the sample is `examples/bookshop`, file for file**, without its README: the snippets, the release files 1.1.0 to 1.2.1, the baseline 1.0.0 with its rows, and `schema/` with the views, the trigger with its function, the procedure and the first rows. One file differs: `schema/101-generated.sql` is written by Hibernate. `tools/samples/samples.test.ts` holds the copy.
- **Six entities** give the six tables. What it took to make Hibernate write the schema of the bookshop:

| In the bookshop | In the entity |
|---|---|
| one sequence `bookshop_seq`, in steps of 50 | a class `Keyed` that every entity with a generated key extends, with `@SequenceGenerator` |
| `order_status` with keys that the rows bring | an `@Id` without a generator |
| `timestamp` without a number of digits | `columnDefinition = "timestamp"`; Hibernate writes `timestamp(6)` otherwise, and the comparison sees the difference |
| a foreign key without a name (`references customer`) | the name that PostgreSQL gives it, `orders_customer_id_fkey` |
| `ck_book_price`, `uq_order_status_code` | `@Table(check = …)`, `@Table(uniqueConstraints = …)` |
| `check (stars between 1 and 5)` on the column | `@Column(check = @CheckConstraint(…))`, without a name: PostgreSQL names it `review_stars_check` in both |

- **The proof that the two are one schema** is the build of the sample: `mig test` migrates the baseline of the bookshop with the snippets of the bookshop and compares the result with `schema/`, in which the tables are Hibernate's. It says `1.0.0 migrated: 10 snippets, 22 parts` and `compared: A = B`. The order of columns differs (Hibernate sorts them by name), which the comparison does not count. The test of the sample holds both lines.
- **An address to read and one to add for every table:** `/customers`, `/books`, `/order-statuses`, `/orders`, `/order-items`, `/reviews`, each with `GET …/{id}` and `POST`. A row names another row by its key (`customerId`); a key that no row has is the answer 400. The total of an order is never sent by the application: the trigger of the bookshop writes it.
- **`next-state/`** holds four files: `Book.java` and `BookController.java` with the language, the schema file of Hibernate with the column, and the snippet `book-language`. The tests lay them over a copy of the sample.
- **The plain Java sample** is the book stall now (`bookstall`), with its one table.

### The tests

- `tests/samples/spring-boot.test.ts`: every table is written and read on a real PostgreSQL, and the total of the order is what the trigger wrote; the JAR starts on a database that the script of `examples/bookshop` installed, and on one that this script upgraded from the baseline with its rows, runs no part there, and reads and writes; the upgrade and the refusal run from the sample to its next state.
- `tests/samples/rolling.ts`: the first state is the sample with rolling upgrades switched on in a copy: the release files of before get `ha-relevant: false`, what the sample has today is released as 1.3.0, and that is the HA baseline. The second state is the next state. The cluster tests take the name of the release from there.
- `tests/samples/runner-download.test.ts` makes a project of its own from the schema of the sample, without its history, so the pages of the host keep their releases 1.0.0 and 1.1.0.
- Run here: the tests of the samples on PostgreSQL 14 (Spring Boot 11, rolling 3, download 6, plain Java 1, all passed), and the cluster tests on the Kubernetes in Docker (`npm run test:cluster:docker`: 33 passed in 16 minutes, and nothing of the run was left in Docker).

### Found on the way

- **The baseline of the bookshop leaves its sequence at 1** while its rows have the keys 1 to 5. The tools do not mind. An application that takes its keys from the sequence would collide with the rows. The test that starts the sample on the upgraded baseline sets the sequence behind the rows first, as a shop with an application would have it. Whether the baseline should do that itself is the review's to say; the dump is made by `tools/bookshop-baseline/`.
- **A request without a number:** the JSON reader of Spring Boot 4 refuses a request that leaves out a field of a plain `int`. The fields that a request leaves out (the total, the price of an item) are `Long` and `Integer` in the records.
- **A time loses digits:** Java has nine digits for the second and PostgreSQL six, so a row that is read again was not the row that was answered. The entities cut the time to six digits.
- **A test of `tools/` read two jobs as one.** The test of the samples job cut the workflow from `samples:` to `node-download:`, and the job `vscode` came between them later. A deliberate break (the samples on Linux only) was not noticed; the test reads one job now.

### The findings that these criteria came from

M7.27-AC-04. The coder reads nothing in `test-findings/`; these are the file names.

| Criterion | Finding |
|---|---|
| AC-01 | `test-findings/2026-12-28-baseline-hangs-from-453-tables.md` |
| AC-05 | `test-findings/2026-12-29-npx-mig-runs-another-package.md` |
| AC-06 | `test-findings/2026-12-29-rename-todo-not-in-the-manual.md` |
| AC-07 | `test-findings/2026-12-29-sample-does-not-fit-the-bookshop.md` |
