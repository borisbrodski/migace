---
type: journal
date: 2026-12-28
---

# A night of answers, and a look at the open questions

By the review. The owner answered the questions 151 to 156 and 153; the answers are in [Answers after M7.5](../decisions/answers-after-m7-5.md) and became [M7.21](../specs/m7-21-a-script-that-psql-runs.md) and the [test specs](../test-specs/README.md). This note holds what was measured and looked at beside that, for the talk about the questions 162 to 165.

## Measured for the answers

- **The script of today does not run in `psql`.** `psql -f` with the bookshop's script on PostgreSQL 16 fails: statements have no end mark and are joined, guards are comments.
- **`create index concurrently` in a procedure** is refused, also after `commit` and through `execute`: `CREATE INDEX CONCURRENTLY cannot be executed from a function`. A query whose rows `psql` sends as statements builds the index.
- **A unique constraint and a primary key without holding writes up,** one million rows: in [M7.21](../specs/m7-21-a-script-that-psql-runs.md)-AC-18.
- **A dry run of a script:** a function that reads a setting and reports in place of running, and `default_transaction_read_only = on` after the functions exist, so that PostgreSQL refuses every write. `create function pg_temp.…` is refused in a read-only session.

## A look at M7.19 and M7.20

Clone of `0f0d46f`; install, build and lint pass. No full stages were run: the workflow runs them on three systems.

- The server tests that need no Java runner pass on PostgreSQL 16 (hard cases, data parts, objects: 30 tests). Five of the six tests of `waiting-for-a-run.test.ts` need the Java runner and its driver, which cannot be built here; they are known from the workflow only.
- A probe of the review with the reference runner. A run in a part of thirty seconds, its backend ended by `pg_terminate_backend`: the lock was free 5 ms later; the key `run` still said `running: …, part long`; the next run said first that the run before it ended without a word, went on at the part, and the ledger had the outcomes `interrupted`, `done` and the part once `abandoned` and once `done`. A run with a limit of three tries at a locked table ended with "Nothing is wrong with the database: start the same run again when the table is free", the key `run` was `no lock: …` and the outcome `gave up at a lock`. All as M7.19 says.
- `npm run test:change -- --list` on four pretended changes picked what one would expect: one test file for a setting, the folder of the validation for a check, the script tests for the script with the server tests named as left to the workflow.

## Something the review does wrong

Seven pushes of the review in ninety minutes, each of the vault alone, each started the whole workflow on three systems. They queue, and a push of the coder waits behind them, which is against the sense of "push, go on, look at the workflow". From now on the review collects its changes of a talk into few pushes. Whether a push that changes only the vault needs the whole workflow is a question for the owner: some tests of `tools/` read the vault (the check of the criteria did, rightly, this night), so such a push could run the tools job alone.

## Question 163, a pooler in transaction mode

Not tried here: PgBouncer is not in the packages this computer can reach. From the code and the coder's trial:

- **The start check is safe as built.** `MigAceCheck.runGoingOn` asks with one statement that takes the shared lock and gives it back. One statement is one transaction and one backend, so nothing stays behind in a backend of the pooler, and the answer is right as long as the run itself holds its lock in a session of its own. The same holds for an instance that waits, which asks in a loop.
- **What is not safe is a run through the pooler.** That is not only a host who points the runner at the wrong port: an application that calls `migrateIfRequired()`, `migrateStart()` or `migrateFinish()` on its own data source migrates through whatever that data source is, and many applications sit behind a pooler in transaction mode. This is the case to guard and to document first.
- **Two guards that do not depend on the load.** The coder's guard compares `pg_backend_pid()` of two transactions, which a quiet pooler passes. (1) Before the script takes the lock of the run, it asks `pg_locks` whether its own backend already holds that lock. A session of its own never does at that point; a backend of a pooler that another run uses does. This is exactly the case in which two runs would work at once, and it is found every time. (2) A step that finds the settings of its session gone says so in words ("this statement reached another session of the database than the one before: the connection goes through a pooler in transaction mode …") in place of `unrecognized configuration parameter`. The case with two backends then ends at the first step that lands elsewhere, with a message that helps.
- **What no guard repairs:** the lock that such a run leaves in a backend of the pooler stays until the pooler closes that backend. With "wait without a limit" an instance could wait for a run that is over. A line that helps in every case, pooler or not: while an instance waits, it says how long the session that holds the lock has been idle (`pg_stat_activity.state` and `state_change` of the holder). A run that works is not idle for minutes.
- **For the Java runner alone** there may be a sure sign in what a server says at the start of a connection, which a pooler answers itself. Not tried, and not to be built on a guess.
- **Way (c),** a script without a session, stays what the coder says: large, and not for the prototype.

## Question 165, the grammar of 15 MB

Looked at `tree-sitter-postgres` 19.0.0 from npm, unpacked in a folder of its own:

| | Bytes |
|---|---|
| The package as it is downloaded | 11,936,802 |
| The package unpacked | 207,307,507 |
| Of that, `parser.c` | 97,664,389 |
| Of that, six native files for Node, each | about 15,200,000 |
| `tree-sitter-postgres.wasm`, the one file MIG-Ace needs | 14,977,858 |
| The same file with `gzip -9` | 733,880 |
| PGlite, for comparison, unpacked | about 27,000,000 |

- Node unpacks the compressed file in 36 ms and compiles it in 13 ms.
- The package has an `install` script (`node-gyp-build`), two dependencies for a native addon and a peer dependency `tree-sitter`. As a dependency of `migace` it would bring 207 MB and run a script at install.
- Its licence is BSD with three clauses: the file may be passed on with the notice.
- It holds a grammar of PL/pgSQL (`plpgsql/grammar.js`, `parser.c` of 824,791 bytes) as source and no prebuilt file for it. For the owner's wish to colour PL/pgSQL, that file would have to be built by MIG-Ace's build.

So there is a fourth way beside the coder's three: **the build of MIG-Ace takes the one prebuilt file from the package at an exact version, checks its digest, and puts it compressed into the npm package and the extension, with the licence notice.** The language server unpacks it in memory when the first native part is coloured. Cost: 0.7 MB in every install, no script at install, no difference between editors, and nothing for a project to install by hand. The review proposes this in place of (b).

## Question 164

A mistake of the spec M8.5: it named `drop constraint`, which MigQL does not have. Corrected to the coder's reading (b). Whether MigQL gets `alter table … drop constraint` is left for the owner; without it a constraint is dropped in native SQL, which in a rolling upgrade gets no rule of phases.

## Question 162

(b) is corrected by the coder. (a), the coloured names that came twice on macOS, is open and with the coder; the review did not look into it.
