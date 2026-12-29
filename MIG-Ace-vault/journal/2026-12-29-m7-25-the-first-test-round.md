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
