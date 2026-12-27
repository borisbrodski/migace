---
type: journal
date: 2026-12-27
milestones: [M8.5]
---

# Tree-sitter grammars for SQL: the look before the code (M8.5-AC-07, M8.5-AC-07a)

The owner's idea of 27 December: tree-sitter inside the language server, so that native SQL gets colours in every editor. The spec asks for a look first, written here before any code.

**How this note came about.** The coder gave the search and the measurements to a research run of its own, with the task written out: which grammars exist for PostgreSQL, MySQL and MariaDB, Oracle with PL/SQL and SQL Server, each with its licence, how alive it is, how it loads in Node as WebAssembly, its size, and how many real statements it reads. Its report follows from "Result in short" on, as it was written. The statement sets and the scripts are in [attachments/tree-sitter/](attachments/tree-sitter/); the downloaded and built grammars are not kept, they are 180 MB. The coder checked one thing itself: the grammar of PostgreSQL loads in Node 22 with `web-tree-sitter` and reads the six schema files of the bookshop without an error, and it reports an error for a mistyped keyword. Everything else is as the research run reported it; what it could not verify, it marks.

## What follows for MIG-Ace

1. **PostgreSQL can be built as the spec says.** `gmr/tree-sitter-postgres` is generated from PostgreSQL's own grammar, has a BSD licence, a prebuilt `.wasm` on npm, loads in the stock `web-tree-sitter`, and read all 180 statements, the 123 of this repository among them. Its query for colours needs one pattern rewritten.
2. **Its file has 15 MB.** That is the one fact that needs the owner: the npm package of MIG-Ace and the extension would carry it, or fetch it. Question 165.
3. **PL/pgSQL is a second grammar** of the same repository, 135 KB, with no prebuilt file: the project would build it once and keep the file.
4. **Oracle and SQL Server have a grammar that read every statement of the sets,** 37 of 37 and 40 of 40, procedures included. Both are young, five months and three days, with one maintainer each, and neither has a prebuilt file. **MySQL and MariaDB have none that is good** with the stock runtime: 20 and 16 of 37.
5. **The cost of all four** is about 52 MB of grammars, three of the five files built and hosted by the project.

## A proposal for the owner, not built (M8.5-AC-07a)

Under the decisions of 27 December: a permissive grammar is fine; whatever such a reading finds is a warning, never an error; a comment in the native text switches one finding off, by its code, for the statement that follows.

**Which findings.** One kind only, to begin with: a statement of a native part that the grammar of its database cannot read. The warning stands at the first place that the grammar could not read, and says: "MIG-Ace cannot read this statement as <database>. The database decides whether it is right." Its code is `native-syntax`. Nothing about names, types or meaning is reported from this reading.

**The comment.** A line comment of SQL directly before the statement:

```sql
-- migace: allow native-syntax
merge into book b using new_books n on (b.id = n.id) when matched then update set b.title = n.title;
```

It holds for the one statement that follows, and it names the code, so that a second kind of finding later is not switched off with it. A comment that switches off a finding which is not there is itself a hint, so that such comments do not stay behind for ever.

**For which database it is worth it.**

| Database | Colours | The warning `native-syntax` | Why |
|---|---|---|---|
| PostgreSQL | yes | no | The parser of PostgreSQL itself reads every native part today and reports an error. A second reading with a grammar adds nothing but disagreement. |
| Oracle | yes, when Oracle comes | yes, as a warning | MIG-Ace has no parser of Oracle, and the grammar read 37 of 37, PL/SQL included. It is five months old: pin a commit, and the comment is the way out. |
| SQL Server | yes, when it comes | later | The grammar read 40 of 40, but it is three days old and has no query for colours. Colours from a list of keywords first; the warning when the grammar has a history. |
| MySQL, MariaDB | yes, when they come | no | The best grammar with the stock runtime reads 20 of 37 statements. A warning would be wrong for nearly every second statement. |

**What it would cost.** The warning needs nothing beyond what the colours need: the same grammar and the same reading. So the order is: colours for PostgreSQL now (M8.5-AC-07), and the warning with the first database that has no parser of its own in MIG-Ace.

# The report of the research run

Date of all facts and runs: 2026-12-27. Node v22.22.2, `web-tree-sitter` 0.27.3. Folder of all files named below:
`attachments/tree-sitter/`.

## Result in short

| Dialect | Grammar that read most | Read without error | Prebuilt `.wasm` | Stock `web-tree-sitter` | `highlights.scm` |
|---|---|---|---|---|---|
| PostgreSQL | `gmr/tree-sitter-postgres` | 180/180 (106/106, 17/17, 57/57) | yes, 14 977 858 bytes | yes | yes, runs after one pattern is rewritten |
| PL/pgSQL bodies | `plpgsql` grammar of the same repository | 9/9 bodies, 61/61 SQL pieces inside them | no, built here: 135 122 bytes | yes | yes, runs as shipped |
| MySQL/MariaDB | `@willbooster/tree-sitter-sql` (mysql) | 34/37, 6 of them through a catch-all rule | yes, 115 887 bytes | **no**, needs the fork `@willbooster/web-tree-sitter` | none |
| MySQL/MariaDB, stock runtime | polyglot mysql / mariadb; DerekStride | 20/37; 16/37 | no (built here); yes through a third-party collection | yes | polyglot: not loadable as published; DerekStride: yes |
| Oracle, PL/SQL | `njank/tree-sitter-plsql` | 37/37 | no, built here: 4 765 280 bytes | yes | yes, runs as shipped |
| SQL Server, T-SQL | `grammar-grove/tree-sitter-tsql` | 40/40 | no, built here: 19 135 278 bytes | yes | none (a generated keyword query ran) |

Only two dialect grammars can be had without building: PostgreSQL (gmr) and the three WillBooster grammars, and the
WillBooster ones do not load in the stock `web-tree-sitter`.

## What differs from the task as written

- The generated files are in `migql/constructs/*/generated/postgresql/*.sql`, one folder deeper than the task names.
  All `.sql` files below `generated/` were taken: 70 files, 106 statements.
- The splitter also keeps `begin atomic … end;` together (one procedure in the bookshop schema). Without that the rule
  "split at a `;` that ends a line" cuts this one statement into two pieces. Leading comment lines stay with their statement.
- Six grammars have no prebuilt `.wasm`. `tree-sitter-cli` 0.27.3 builds one without docker and without emscripten:
  it downloads wasi-sdk 34 (183 MB) and binaryen 132 (111 MB). I built them. **This took the downloads to about
  340 MB, over the limit of about 300 MB**: I had expected the wasi-sdk only. The cache went into the scratch folder
  (`XDG_CACHE_HOME`), nothing into the home folder, and was deleted after the build (953 MB). Rows marked "(built)" come from these builds.
- The build reads `grammar.js` of the cloned repositories (it fails when the file is absent). Whether it evaluates the
  file was not verified.
- One `npm init -y` of mine ran with the repository as its working folder and rewrote
  `<the repository>/package.json`; the session that asked for the look restored the file. After that every npm and node
  call ran from the scratch folder, and `git status --short package.json package-lock.json` in the repository printed nothing after each npm command.

## A. The grammars found

Where the facts come from: GitHub search `https://api.github.com/search/repositories?q=<name>+in:name,description`;
for each repository `https://api.github.com/repos/<owner>/<repo>` (created, stars, licence, open issues),
`…/releases` (dates, files), `…/commits?per_page=1` (last commit on the default branch), `…/issues?state=all&per_page=30`
(newest issues), `…/git/trees/HEAD?recursive=1` (files in the repository); for npm `https://registry.npmjs.org/<package>`
(version, date, licence, scripts) and `https://data.jsdelivr.com/v1/packages/npm/<package>@<version>?structure=flat` or
`https://unpkg.com/<package>@<version>/?meta` (files and sizes in the package). "Pushed" is the last push to any branch.

### Generic SQL

| Grammar | npm | Licence | Last commit / release | How alive | Prebuilt `.wasm` | Bytes |
|---|---|---|---|---|---|---|
| [DerekStride/tree-sitter-sql](https://github.com/DerekStride/tree-sitter-sql) | [`@derekstride/tree-sitter-sql`](https://registry.npmjs.org/@derekstride/tree-sitter-sql) 0.3.13 | MIT | commit 2026-12-16; release v0.3.13 2026-11-10 (v0.3.11 was 2025-10-01) | since 2021, 249 stars, two releases in the last 12 months. 61 open issues and pull requests; the 10 newest issues (2026-11-12 to 2026-12-26) are all open, 9 without a comment | Not in the npm package (native addon; its install script runs `tree-sitter generate && node-gyp-build`). Not in the GitHub release (only a `.tar.gz`). Yes in third-party collections: [`tree-sitter-wasm`](https://registry.npmjs.org/tree-sitter-wasm) 2.0.5 (`out/sql/tree-sitter-sql.wasm`, built from `^0.3.13`) and [`@lumis-sh/wasm-sql`](https://registry.npmjs.org/@lumis-sh/wasm-sql) 0.26.8 | 13 368 217 (`tree-sitter-wasm`); 13 371 732 (`@lumis-sh/wasm-sql`, not downloaded) |
| [m-novikov/tree-sitter-sql](https://github.com/m-novikov/tree-sitter-sql) (PostgreSQL-flavoured) | not found under its own name. [`tree-sitter-sql`](https://registry.npmjs.org/tree-sitter-sql) 0.1.0 of 2021-06-03 names no repository: not verified which grammar it is | MIT | pushed 2024-03-06; no release | 127 stars, 40 open issues and pull requests, no push for 33 months | Yes, in the repository: `docs/tree-sitter-sql.wasm`. **Does not load** in `web-tree-sitter` 0.27.3 (see C) | 303 447 |
| [RelativelyUnknown/Tree-sitter-sql-polyglot](https://github.com/RelativelyUnknown/Tree-sitter-sql-polyglot) (ANSI base and 22 dialects, each its own parser; fork of DerekStride) | [`@relativelyunknown/tree-sitter-sql-polyglot`](https://registry.npmjs.org/@relativelyunknown/tree-sitter-sql-polyglot) 0.1.0 of 2026-08-30 (the repository is at 0.1.2). The packages `@relativelyunknown/tree-sitter-sql-polyglot-dialect-*` 0.0.1 (22 seen in the npm search) are name reservations | MIT | commit 2026-12-19; release v0.1.1 2026-10-02 | since 2026-08-28, 2 stars. Of the 20 newest issues 15 are open, 13 without a comment | No. Native addon, 380 MB unpacked; `parser.c` is in the package compressed with brotli. Must be built | built here from npm 0.1.0: postgres 2 627 366, mysql 2 302 669, mariadb 3 958 247, oracle 3 510 290, tsql 5 316 408 |
| [tjdevries/tree-sitter-sql](https://github.com/tjdevries/tree-sitter-sql) | not found | none stated | pushed 2021-04-06 | dormant | not found | – |
| [takegue/tree-sitter-sql-bigquery](https://github.com/takegue/tree-sitter-sql-bigquery) | [`tree-sitter-sql-bigquery`](https://registry.npmjs.org/tree-sitter-sql-bigquery) 0.8.0 of 2024-05-26 | MIT | pushed 2025-03-28 | BigQuery only, outside the four dialects | not in the npm package | – |

Collections of prebuilt grammars that hold **no** SQL grammar (file lists checked): [`tree-sitter-wasms`](https://registry.npmjs.org/tree-sitter-wasms) 0.1.13,
[`@repomix/tree-sitter-wasms`](https://registry.npmjs.org/@repomix/tree-sitter-wasms) 0.1.20, [`@vscode/tree-sitter-wasm`](https://registry.npmjs.org/@vscode/tree-sitter-wasm) 0.3.1.

### PostgreSQL and PL/pgSQL

| Grammar | npm | Licence | Last commit / release | How alive | Prebuilt `.wasm` | Bytes |
|---|---|---|---|---|---|---|
| [gmr/tree-sitter-postgres](https://github.com/gmr/tree-sitter-postgres), folder `postgres/`: generated from `gram.y` and `kwlist.h` of PostgreSQL 19.0 | [`tree-sitter-postgres`](https://registry.npmjs.org/tree-sitter-postgres) 19.0.0 of 2026-11-20 | BSD-3-Clause | commit on `main` 2026-11-28, pushed 2026-12-25; release v19.0.0 2026-11-20 | since 2026-03-27, 17 stars, 15 npm versions in 9 months. 5 open issues and pull requests; the 2 newest issues are closed | Yes: file `tree-sitter-postgres.wasm` of the [GitHub release v19.0.0](https://github.com/gmr/tree-sitter-postgres/releases/tag/v19.0.0) and the same size in the npm package. The npm package is 207 MB unpacked (six native prebuilds, a `parser.c` of 97 MB) and has the install script `node-gyp-build`: take the release file instead | 14 977 858 |
| same repository, folder `plpgsql/`: PL/pgSQL, written by hand, with a scanner in C | in the same npm package as source only | BSD-3-Clause | as above | as above | **No**: the release and the npm package hold the one `.wasm` of the SQL grammar. Must be built | built here: 135 122 |
| [WillBooster/tree-sitter-sql](https://github.com/WillBooster/tree-sitter-sql), `postgresql/` (PostgreSQL 18) | [`@willbooster/tree-sitter-sql`](https://registry.npmjs.org/@willbooster/tree-sitter-sql) 18.0.0 of 2026-12-27 | MIT | commit and release v18.0.0 2026-12-27 | since 2026-11-09, 0 stars, 40 npm versions in 7 weeks and now at major version 18; the 30 newest entries of its tracker are all pull requests, no issue among them | Yes, in the npm package: `tree-sitter-postgresql.wasm`. Needs [`@willbooster/web-tree-sitter`](https://registry.npmjs.org/@willbooster/web-tree-sitter) ≥ 56.0.0, a fork of tree-sitter | 127 445 |
| polyglot `postgres/` | see above | MIT | see above | see above | no, must be built | 2 627 366 (built) |
| [tenebras/tree-sitter-postgresql](https://github.com/tenebras/tree-sitter-postgresql) | not found | MIT | pushed 2025-01-02 | 1 star, `grammar.js` of 12 KB | not found | – |
| [latchbio/tree-sitter-plpgsql](https://github.com/latchbio/tree-sitter-plpgsql) | not found | Unlicense | pushed 2023-10-28 | 0 stars, no `parser.c` in the repository | not found | – |
| [chrde/tree-sitter-plpgsql](https://github.com/chrde/tree-sitter-plpgsql) | not found | none stated | pushed 2021-09-02 | 4 stars, dormant | not found | – |

Not found on npm: `tree-sitter-plpgsql`, `tree-sitter-pgsql`, `tree-sitter-postgresql`.

### MySQL and MariaDB

No repository of its own was found (GitHub search for `tree-sitter-mysql` and `tree-sitter mariadb`; npm `tree-sitter-mysql`
and `tree-sitter-mariadb`: not found). The two that exist are parts of a set:

| Grammar | npm | Licence | Prebuilt `.wasm` | Bytes |
|---|---|---|---|---|
| WillBooster `mysql/` (MySQL 8.4) | `@willbooster/tree-sitter-sql` 18.0.0 | MIT | Yes, `tree-sitter-mysql.wasm`, fork runtime only | 115 887 |
| polyglot `mysql/` and `mariadb/` | `@relativelyunknown/tree-sitter-sql-polyglot` 0.1.0 | MIT | no, must be built | 2 302 669 and 3 958 247 (built) |

### Oracle and PL/SQL

| Grammar | npm | Licence | Last commit / release | How alive | Prebuilt `.wasm` | Bytes |
|---|---|---|---|---|---|---|
| [njank/tree-sitter-plsql](https://github.com/njank/tree-sitter-plsql) (PL/SQL, SQL, SQL\*Plus) | not found (`tree-sitter-plsql` is not on npm; `package.json` says 0.1.1) | MIT | commit 2026-12-26; releases v0.1.0 2026-12-16, v0.1.1 2026-12-26, without files | since 2026-07-14, 4 stars; one issue ever, closed | No. `parser.c` is committed; the README names `npx tree-sitter build --wasm`. Must be built | built here: 4 765 280 |
| WillBooster `oracle/` (Oracle 23ai) | `@willbooster/tree-sitter-sql` 18.0.0 | MIT | see above | see above | Yes, `tree-sitter-oracle.wasm`, fork runtime only | 169 731 |
| polyglot `oracle/` | see above | MIT | see above | see above | no, must be built | 3 510 290 (built) |
| [andreasmaierde/tree-sitter-plsql](https://github.com/andreasmaierde/tree-sitter-plsql) | not found | MIT | pushed 2023-02-17 | 14 stars, dormant, no `highlights.scm` | not found | – |
| [iliasaz/tree-sitter-sql-orcl](https://github.com/iliasaz/tree-sitter-sql-orcl) | not found | MIT | pushed 2026-05-10 | 0 stars | not found | – |
| [vinicius-toshiyuki/tree-sitter-plsqloracle](https://github.com/vinicius-toshiyuki/tree-sitter-plsqloracle), [HrushikeshPawar/tree-sitter-oracle_plsql](https://github.com/HrushikeshPawar/tree-sitter-oracle_plsql), [zerabba/tree-sitter-plsql](https://github.com/zerabba/tree-sitter-plsql) | not found | none, none, MIT | pushed 2026-02-19, 2026-07-17, 2025-01-14 | 0 or 1 star each; seen in the search only, not examined | not verified | – |

### SQL Server and T-SQL

| Grammar | npm | Licence | Last commit / release | How alive | Prebuilt `.wasm` | Bytes |
|---|---|---|---|---|---|---|
| [grammar-grove/tree-sitter-tsql](https://github.com/grammar-grove/tree-sitter-tsql) (fork of Crary-Systems with its history) | not found; the README says it is published to no registry | MIT, and BSD-2-Clause for the part from upstream | commit 2026-12-26; v0.1.0, v0.2.0, v0.3.0 all on 2026-12-25, without files | repository created 2026-12-24, 0 stars; 3 open issues of 2026-12-25, 2 without a comment. The README says it is "maintained by AI agents" | No. `parser.c` (53 MB) is committed. Must be built | built here: 19 135 278 |
| [Crary-Systems/tree-sitter-tsql](https://github.com/Crary-Systems/tree-sitter-tsql) | not found | BSD-2-Clause | pushed 2025-05-26; release 0.0.1 2024-11-05 | 5 stars, no push for 19 months | not found | – |
| polyglot `tsql/` | see above | MIT | see above | see above | no, must be built | 5 316 408 (built) |
| [osmant/tree-sitter-tsql](https://github.com/osmant/tree-sitter-tsql), [krixgris/tree-sitter-tsql](https://github.com/krixgris/tree-sitter-tsql) | not found | none stated | pushed 2025-07-16, 2025-06-08 | 0 stars; seen in the search only | not verified | – |

WillBooster has no T-SQL grammar. Not found on npm: `tree-sitter-tsql`, `tree-sitter-t-sql`, `@grammar-grove/tree-sitter-tsql`.

## B. Measurements

Script: `measure.mjs` (run: `cd <the folder of the attachments> && node measure.mjs`).
It writes `results.json` and `results.md`. A statement counts as read when `tree.rootNode.hasError` is false.

Statement sets:

| Set | File | Statements |
|---|---|---|
| pg-repo-constructs | `sets/repo-constructs.json` (written by the script from the 70 files below `migql/constructs/*/generated/`) | 106 |
| pg-repo-bookshop | `sets/repo-bookshop.json` (from the 6 files of `examples/bookshop/schema/`) | 17 |
| pg-general | `sets/postgres-general.sql` | 57 |
| mysql | `sets/mysql.sql` (4 of the 37 are MariaDB only: `create or replace table … with system versioning`, `create sequence`, `next value for`, `insert … returning`) | 37 |
| oracle | `sets/oracle.sql` | 37 |
| sqlserver | `sets/sqlserver.sql` | 40 |
| pg-plpgsql-bodies | `sets/plpgsql-bodies.json`: the text between the dollar quotes of every `do` block and `language plpgsql` routine of the three PostgreSQL sets | 9 |
| negative | `sets/negative.sql`: 8 broken statements. Here a low number is good | 8 |

In the hand-written `.sql` files a line `--#` separates the statements.

Three things the plain count does not show, so the script counts them too:

- **Opaque bodies.** `gmr-postgres`, `willbooster-postgresql` and `polyglot-postgres` read a `$$ … $$` body as one string
  ("0 of them with nodes inside the body"). "No error" then says nothing about the PL/pgSQL inside.
- **Catch-all rules.** The WillBooster grammars have a rule `generic_statement` that takes any run of names, numbers and
  strings, keywords included: `(generic_statement (identifier) (identifier) …)`. A statement read this way has no error
  and no structure, and its keywords are `identifier` nodes. The table shows these as "(n by catch-all)". `njank-plsql`
  has `other_ddl_statement`, `grammar-grove-tsql` has `object_statement`; neither was used by a statement of its own dialect.
- **Broken statements.** Every grammar flags at least 7 of the 8. DerekStride, gmr and the five polyglot grammars let
  `select from where;` pass (`where` read as a name); WillBooster postgresql and mysql let `selct * from t;` pass
  through the catch-all rule; njank lets `alter table t add add column x int;` pass. WillBooster oracle and
  grammar-grove flag all 8.

### All grammars against all sets

Bold: the grammar claims this dialect, or is generic. `@wb-runtime` means run with `@willbooster/web-tree-sitter` 60.0.4.
Polyglot was built from npm 0.1.0 of 2026-08-30; the repository is two patch versions further (not measured).

| grammar | runtime | wasm bytes | ABI | pg-repo-constructs (106) | pg-repo-bookshop (17) | pg-general (57) | mysql (37) | oracle (37) | sqlserver (40) | pg-plpgsql-bodies (9) | negative (8) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| derekstride-sql | web-tree-sitter | 13368217 | 15 | **69/106** | **13/17** | **35/57** | **16/37** | **12/37** | **7/40** | 0/9 | 1/8 |
| m-novikov-sql | web-tree-sitter | 303447 | – | load failed at `Language.load`: `Error` without a message, from `failIf` in `web-tree-sitter.js:1949` |
| gmr-postgres | web-tree-sitter | 14977858 | 15 | **106/106** | **17/17** | **57/57** | 3/37 | 13/37 | 7/40 | 0/9 | 1/8 |
| willbooster-postgresql | web-tree-sitter | 127445 | – | load failed: setLanguage: Incompatible language version 1463943190. Compatibility range 13 through 15. |
| willbooster-mysql | web-tree-sitter | 115887 | – | load failed: setLanguage: Incompatible language version 1463943190. Compatibility range 13 through 15. |
| willbooster-oracle | web-tree-sitter | 169731 | – | load failed: setLanguage: Incompatible language version 1463943190. Compatibility range 13 through 15. |
| willbooster-postgresql@wb-runtime | @willbooster/web-tree-sitter | 127445 | 1463943190 | **106/106** | **17/17** | **57/57 (10 by catch-all)** | 12/37 (7 by catch-all) | 26/37 (10 by catch-all) | 20/40 (11 by catch-all) | 9/9 (8 by catch-all) | 1/8 (1 by catch-all) |
| willbooster-mysql@wb-runtime | @willbooster/web-tree-sitter | 115887 | 1463943190 | 73/106 (3 by catch-all) | 14/17 (3 by catch-all) | 30/57 (19 by catch-all) | **34/37 (6 by catch-all)** | 23/37 (13 by catch-all) | 13/40 (9 by catch-all) | 4/9 (4 by catch-all) | 1/8 (1 by catch-all) |
| willbooster-oracle@wb-runtime | @willbooster/web-tree-sitter | 169731 | 1463943190 | 89/106 | 14/17 (1 by catch-all) | 33/57 (11 by catch-all) | 9/37 (3 by catch-all) | **37/37 (6 by catch-all)** | 14/40 (4 by catch-all) | 0/9 | 0/8 |
| gmr-plpgsql (built) | web-tree-sitter | 135122 | 15 | 0/106 | 0/17 | 0/57 | 0/37 | 1/37 | 0/40 | **9/9** | 0/8 |
| njank-plsql (built) | web-tree-sitter | 4765280 | 15 | 83/106 | 14/17 | 19/57 (2 by catch-all) | 5/37 | **37/37** | 7/40 | 0/9 | 1/8 |
| grammar-grove-tsql (built) | web-tree-sitter | 19135278 | 15 | 43/106 | 12/17 | 4/57 | 3/37 | 9/37 | **40/40** | 0/9 | 0/8 |
| polyglot-postgres (built) | web-tree-sitter | 2627366 | 15 | **77/106** | **12/17** | **39/57** | 3/37 | 12/37 | 8/40 | 0/9 | 1/8 |
| polyglot-mysql (built) | web-tree-sitter | 2302669 | 15 | 70/106 | 11/17 | 26/57 | **20/37** | 12/37 | 8/40 | 2/9 | 1/8 |
| polyglot-mariadb (built) | web-tree-sitter | 3958247 | 15 | 70/106 | 11/17 | 28/57 | **20/37** | 12/37 | 8/40 | 2/9 | 1/8 |
| polyglot-oracle (built) | web-tree-sitter | 3510290 | 15 | 67/106 | 11/17 | 26/57 | 2/37 | **16/37** | 7/40 | 3/9 | 1/8 |
| polyglot-tsql (built) | web-tree-sitter | 5316408 | 15 | 67/106 | 12/17 | 24/57 | 1/37 | 13/37 | **19/40** | 1/9 | 1/8 |

Procedural statements only (`procedural.mjs`; those with `BEGIN`/`DECLARE` or a dollar-quoted body):

| Grammar | mysql (4) | oracle (6) | sqlserver (8) | pg-general (5) |
|---|---|---|---|---|
| derekstride-sql | 0/4 | 0/6 | 0/8 | 1/5 |
| gmr-postgres | – | – | – | 5/5 (bodies opaque) |
| willbooster, the dialect's grammar | 4/4 (2 by catch-all) | 6/6 (2 by catch-all) | no grammar | 5/5 (bodies opaque) |
| njank-plsql | – | 6/6 | – | – |
| grammar-grove-tsql | – | – | 8/8 | – |
| polyglot, the dialect's grammar | 1/4 (mysql and mariadb) | 0/6 | 1/8 | 1/5 |

### PL/pgSQL with the two grammars of gmr together

`plpgsql-chain.mjs`, the way the injection queries of the repository mean it: the statement with `postgres`, the body
with `plpgsql`, every `sql_expression` node of the body with `postgres` again.

- bodies read by `plpgsql` without error: 9/9
- `sql_expression` pieces in them: 61; read by `postgres` as they are: 22; read only after `select ` is put in front
  (they are expressions, not statements): 39; not read: 0
- The body must be handed over **without** the `$$` or `$tag$` delimiters: with them 0 of 6 bodies of the repository sets
  parse, without them 6 of 6. The shipped `postgres/queries/injections.scm` captures the string with its delimiters.
- That query has patterns for `CREATE FUNCTION`/`PROCEDURE` only. It has none for `DO` (no `DoStmt` in the file), so the
  server has to pick `do` bodies itself.

### Failures per grammar and set

Lists are given where the grammar claims the dialect of the set; at most 10 each, cut to 120 characters. Backticks of
MySQL names are shown as `'`. The text in brackets is where the first `ERROR` or `MISSING` node starts.

#### derekstride-sql

- pg-repo-constructs: 69/106 without error
  - `-- 20260309-1410-review-foreign-keys -- part: fk-book alter table review add constraint fk_review_book foreign key (boo…` (ERROR at `references book;`)
  - `-- 20260310-0910-review-on-delete -- part: fk-book alter table review add constraint fk_review_book foreign key (book_i…` (ERROR at `references book on delete restrict;`)
  - `-- 20260610-0900-orders-note -- part: note-column do $ensure$ declare existing record; begin select a.atttypid, a.attty…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- 20260610-0910-review-title -- part: title-column do $ensure$ declare existing record; begin select a.atttypid, a.att…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- part: weight-column do $ensure$ declare existing record; begin select a.atttypid, a.atttypmod, format_type(a.atttypi…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- 20260801-1000-loyalty-level-mixed-case -- part: loyalty-level do $ensure$ declare existing record; begin select a.at…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- part: key-is-longer do $ensure$ declare existing record; begin select a.atttypid, a.atttypmod, format_type(a.atttypi…` (ERROR at `do $ensure$ declare existing record;`)
  - `-- 20260302-0920-loyalty-mandatory -- part: make-mandatory -- step 1 of 4 alter table customer add constraint customer_…` (ERROR at `not valid;`)
  - `-- step 2 of 4 alter table customer validate constraint customer_loyalty_level_not_null;` (ERROR at `customer_loyalty_level_not_null;`)
  - `-- 20260801-1020-email-mandatory-mixed-case -- part: make-mandatory -- step 1 of 4 alter table "Customer" add constrain…` (ERROR at `not valid;`)
- pg-repo-bookshop: 13/17 without error; of the error-free ones 1 hold a dollar-quoted body, 1 of them with nodes inside the body
  - `create table order_status ( id bigint not null, code varchar(20) not null, label varchar(50) not null, primary key (id)…` (ERROR at `, constraint uq_order_status_code uniq`)
  - `create table orders ( id bigint not null, customer_id bigint not null references customer, status varchar(20) not null,…` (ERROR at `references customer, status varch`)
  - `create table order_item ( id bigint not null, order_id bigint not null references orders, book_id bigint not null refer…` (ERROR at `references orders, book_id bigint`)
  - `create table review ( id bigint not null, book_id bigint not null, customer_id bigint not null, stars integer not null …` (ERROR at `constraint fk_review_book foreign key (b`)
- pg-general: 35/57 without error; of the error-free ones 1 hold a dollar-quoted body, 1 of them with nodes inside the body
  - `create table if not exists shop.orders ( id bigserial primary key, customer_id bigint not null references customer (id)…` (ERROR at `, constraint orders_customer_status_uq`)
  - `alter table orders add column shipped_at timestamp with time zone, alter column status set default 'NEW', alter column …` (ERROR at `varchar(500) using note::varchar(500),`)
  - `alter table order_item add constraint fk_order_item_order foreign key (order_id) references orders (id) on update restr…` (ERROR at `deferrable initially deferred;`)
  - `alter table book add constraint ck_book_price check (price_cents > 0) not valid;` (ERROR at `not valid;`)
  - `alter table book validate constraint ck_book_price;` (ERROR at `ck_book_price;`)
  - `drop table if exists temp_import, temp_import_errors cascade;` (ERROR at `, temp_import_errors cascade;`)
  - `create index ix_orders_payload on orders using gin (payload jsonb_path_ops) with (fastupdate = off);` (ERROR at `with (fastupdate = off);`)
  - `grant usage on schema shop to shop_reader;` (ERROR at `grant usage on schema shop to shop_reade`)
  - `insert into customer (email, name) values ('a@example.org', 'Ada'), ('b@example.org', 'Bob') on conflict (email) do upd…` (ERROR at `(email) do update set name = excluded.na`)
  - `delete from order_item i using orders o where o.id = i.order_id and o.status = 'CANCELLED' returning i.id;` (ERROR at `i using orders o where o.id = i.order_id`)
- mysql: 16/37 without error
  - `CREATE TABLE 'customer' ( 'id' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, 'email' VARCHAR(255) NOT NULL, 'name' VARCHAR(2…` (ERROR at `CHARACTER SET utf8mb4 COLLATE utf8mb4_un`)
  - `CREATE TABLE IF NOT EXISTS 'orders' ( 'id' INT NOT NULL AUTO_INCREMENT PRIMARY KEY, 'customer_id' BIGINT UNSIGNED NOT N…` (ERROR at `CONSTRAINT 'fk_orders_customer' FOREIGN`)
  - `ALTER TABLE 'orders' DROP COLUMN 'remark', ADD INDEX 'ix_orders_status' ('status'), ALGORITHM=INPLACE, LOCK=NONE;` (ERROR at `('status'), ALGORITHM=INPLACE, LOCK=NONE`)
  - `ALTER TABLE 'orders' DROP FOREIGN KEY 'fk_orders_status';` (ERROR at `KEY 'fk_orders_status';`)
  - `ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;` (ERROR at `=InnoDB, CONVERT TO CHARACTER SET utf8mb`)
  - `ALTER TABLE 'orders' AUTO_INCREMENT = 5000;` (ERROR at `ALTER TABLE 'orders' AUTO_INCREMENT = 50`)
  - `CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;` (ERROR at `USING BTREE;`)
  - `CREATE FULLTEXT INDEX 'ft_book_title' ON 'book' ('title', 'subtitle');` (ERROR at `FULLTEXT INDEX 'ft_book_title' ON 'book'`)
  - `UPDATE 'orders' o JOIN 'customer' c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.or…` (ERROR at `ORDER BY o.id LIMIT 100;`)
  - `DELETE o FROM orders o LEFT JOIN customer c ON c.id = o.customer_id WHERE c.id IS NULL;` (ERROR at `o FROM orders o LEFT JOIN customer c ON`)
- oracle: 12/37 without error
  - `CREATE TABLE customer ( id NUMBER(19) GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email VARCHAR2(255 CHAR) NOT NULL, name…` (ERROR at `(255 CHAR) NOT NULL, name VARCHAR2(200`)
  - `CREATE TABLE orders ( id NUMBER(10) NOT NULL, customer_id NUMBER(19) NOT NULL, status VARCHAR2(20) DEFAULT 'OPEN' NOT N…` (ERROR at `(20) DEFAULT 'OPEN' NOT NULL CONSTRAINT`)
  - `ALTER TABLE orders ADD (note VARCHAR2(500), shipped_at DATE);` (ERROR at `(note VARCHAR2(500), shipped_at DATE);`)
  - `ALTER TABLE orders MODIFY (note VARCHAR2(1000) DEFAULT 'n/a' NOT NULL);` (ERROR at `(note VARCHAR2(1000) DEFAULT 'n/a' NOT N`)
  - `ALTER TABLE orders MODIFY status VARCHAR2(30);` (ERROR at `(30);`)
  - `ALTER TABLE orders ADD CONSTRAINT ck_orders_total CHECK (total >= 0) ENABLE NOVALIDATE;` (ERROR at `ENABLE NOVALIDATE;`)
  - `DROP TABLE tmp_import CASCADE CONSTRAINTS PURGE;` (ERROR at `CONSTRAINTS PURGE;`)
  - `CREATE INDEX ix_orders_customer ON orders (customer_id) TABLESPACE users ONLINE;` (ERROR at `ONLINE;`)
  - `CREATE BITMAP INDEX ix_orders_status ON orders (status);` (ERROR at `BITMAP INDEX ix_orders_status ON orders`)
  - `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;` (ERROR at `NOCACHE NOCYCLE;`)
- sqlserver: 7/40 without error
  - `CREATE TABLE [dbo].[Customer] ( [Id] BIGINT IDENTITY(1,1) NOT NULL, [Email] NVARCHAR(255) NOT NULL, [Name] NVARCHAR(200…` (ERROR at `[dbo].[Customer] ( [Id] BIGINT IDENTIT`)
  - `CREATE TABLE dbo.Orders ( Id INT IDENTITY(1,1) PRIMARY KEY, CustomerId BIGINT NOT NULL FOREIGN KEY REFERENCES dbo.Custo…` (ERROR at `IDENTITY(1,1) PRIMARY KEY, CustomerId`)
  - `ALTER TABLE [dbo].[Orders] ADD [Note] NVARCHAR(500) NULL, [ShippedAt] DATETIME NULL;` (ERROR at `[dbo].[Orders] ADD [Note] NVARCHAR(500)`)
  - `ALTER TABLE [dbo].[Orders] ALTER COLUMN [Note] NVARCHAR(MAX) NOT NULL;` (ERROR at `ALTER TABLE [dbo].[Orders] ALTER COLUMN`)
  - `ALTER TABLE [dbo].[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Status] FOREIGN KEY ([StatusId]) REFERENCES [dbo].[Orde…` (ERROR at `[dbo].[Orders] WITH CHECK ADD CONSTRAINT`)
  - `ALTER TABLE dbo.Orders ADD CONSTRAINT DF_Orders_Status DEFAULT ('NEW') FOR Status;` (ERROR at `ALTER TABLE dbo.Orders ADD CONSTRAINT DF`)
  - `CREATE NONCLUSTERED INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId] ASC) INCLUDE ([Status], [Total]) WHERE […` (ERROR at `NONCLUSTERED INDEX [IX_Orders_Customer]`)
  - `CREATE UNIQUE CLUSTERED INDEX IX_OrderItem ON dbo.OrderItem (OrderId, LineNumber);` (ERROR at `CLUSTERED INDEX IX_OrderItem ON dbo.Orde`)
  - `DROP INDEX [IX_Orders_Customer] ON [dbo].[Orders];` (ERROR at `[IX_Orders_Customer] ON [dbo].[Orders];`)
  - `EXEC sp_rename 'dbo.Orders.Note', 'Remark', 'COLUMN';` (ERROR at `EXEC sp_rename 'dbo.Orders.Note', 'Remar`)

#### gmr-postgres

- pg-repo-constructs: 106/106 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
- pg-repo-bookshop: 17/17 without error; of the error-free ones 1 hold a dollar-quoted body, 0 of them with nodes inside the body
- pg-general: 57/57 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body

#### willbooster-postgresql@wb-runtime

- pg-repo-constructs: 106/106 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 10
- pg-repo-bookshop: 17/17 without error; of the error-free ones 1 hold a dollar-quoted body, 0 of them with nodes inside the body
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 0
- pg-general: 57/57 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
  - read through a catch-all statement rule: 10; with a flat token group inside an otherwise structured statement: 6
    - catch-all: `refresh materialized view concurrently sales_per_day;`
    - catch-all: `drop trigger if exists trg_orders_updated on orders;`
    - catch-all: `create type order_state as enum ('open', 'paid', 'cancelled');`
    - catch-all: `alter type order_state add value if not exists 'refunded' after 'paid';`
    - catch-all: `create type money_amount as (cents bigint, currency char(3));`
    - catch-all: `alter sequence order_number_seq restart with 5000;`
    - catch-all: `create extension if not exists pgcrypto with schema public;`
    - catch-all: `create schema if not exists shop authorization shop_owner;`
    - catch-all: `create policy orders_owner on orders for select to shop_app using (customer_id = current_setting('app.customer_id')::bi…`
    - catch-all: `truncate table order_item, orders restart identity cascade;`

#### willbooster-mysql@wb-runtime

- mysql: 34/37 without error
  - read through a catch-all statement rule: 6; with a flat token group inside an otherwise structured statement: 0
    - catch-all: `RENAME TABLE 'orders' TO 'orders_old', 'orders_new' TO 'orders';`
    - catch-all: `DROP INDEX 'ix_customer_name' ON 'customer';`
    - catch-all: `CREATE DEFINER='root'@'localhost' PROCEDURE 'recalc_totals'() MODIFIES SQL DATA BEGIN DECLARE done INT DEFAULT 0; DECLA…`
    - catch-all: `CREATE TRIGGER 'trg_order_item_ai' AFTER INSERT ON 'order_item' FOR EACH ROW BEGIN IF NEW.quantity <= 0 THEN SIGNAL SQL…`
    - catch-all: `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1;`
    - catch-all: `SHOW CREATE TABLE 'orders';`
  - `CREATE OR REPLACE TABLE t_versioned (id INT PRIMARY KEY, v VARCHAR(10)) WITH SYSTEM VERSIONING;` (ERROR at `OR REPLACE TABLE t_versioned (id INT PRI`)
  - `SELECT NEXT VALUE FOR order_seq, NEXTVAL(order_seq);` (ERROR at `SELECT NEXT VALUE FOR order_seq, NEXTVAL`)
  - `INSERT INTO customer (email, name) VALUES ('c@example.org', 'Cy') RETURNING id;` (MISSING ; at `RETURNING id;`)

#### willbooster-oracle@wb-runtime

- oracle: 37/37 without error
  - read through a catch-all statement rule: 6; with a flat token group inside an otherwise structured statement: 2
    - catch-all: `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;`
    - catch-all: `CREATE OR REPLACE PROCEDURE cancel_open_orders (p_days IN NUMBER, p_count OUT NUMBER) AS v_limit DATE := SYSDATE - p_da…`
    - catch-all: `DECLARE v_count PLS_INTEGER; CURSOR c_open IS SELECT id, total FROM orders WHERE status = 'OPEN' FOR UPDATE; e_too_many…`
    - catch-all: `GRANT SELECT, INSERT ON orders TO shop_app;`
    - catch-all: `CREATE SYNONYM cust FOR shop.customer;`
    - catch-all: `TRUNCATE TABLE order_item;`

#### gmr-plpgsql (built)

- pg-plpgsql-bodies: 9/9 without error

#### njank-plsql (built)

- oracle: 37/37 without error
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 2

#### grammar-grove-tsql (built)

- sqlserver: 40/40 without error
  - read through a catch-all statement rule: 0; with a flat token group inside an otherwise structured statement: 0

#### polyglot-postgres (built)

- pg-repo-constructs: 77/106 without error; of the error-free ones 5 hold a dollar-quoted body, 0 of them with nodes inside the body
  - `-- 20260309-1410-review-foreign-keys -- part: fk-book alter table review add constraint fk_review_book foreign key (boo…` (ERROR at `references book;`)
  - `-- 20260310-0910-review-on-delete -- part: fk-book alter table review add constraint fk_review_book foreign key (book_i…` (ERROR at `references book on delete restrict;`)
  - `-- 20260302-0920-loyalty-mandatory -- part: make-mandatory -- step 1 of 4 alter table customer add constraint customer_…` (ERROR at `not valid;`)
  - `-- step 2 of 4 alter table customer validate constraint customer_loyalty_level_not_null;` (ERROR at `customer_loyalty_level_not_null;`)
  - `-- 20260801-1020-email-mandatory-mixed-case -- part: make-mandatory -- step 1 of 4 alter table "Customer" add constrain…` (ERROR at `not valid;`)
  - `-- step 2 of 4 alter table "Customer" validate constraint "Customer_Email_not_null";` (ERROR at `"Customer_Email_not_null";`)
  - `-- 20260601-0910-book-price-check -- part: price-not-negative -- step 1 of 2 alter table book add constraint ck_book_pr…` (ERROR at `not valid;`)
  - `-- step 2 of 2 alter table book validate constraint ck_book_price;` (ERROR at `ck_book_price;`)
  - `-- 20260601-0920-stock-check -- part: stock-known -- step 1 of 2 alter table book add constraint ck_book_stock check (t…` (ERROR at `alter table book add constraint ck_book_`)
  - `-- step 2 of 2 alter table book validate constraint ck_book_stock;` (ERROR at `ck_book_stock;`)
- pg-repo-bookshop: 12/17 without error
  - `create table order_status ( id bigint not null, code varchar(20) not null, label varchar(50) not null, primary key (id)…` (ERROR at `constraint uq_order_status_code unique (`)
  - `create table orders ( id bigint not null, customer_id bigint not null references customer, status varchar(20) not null,…` (ERROR at `references customer, status varch`)
  - `create table order_item ( id bigint not null, order_id bigint not null references orders, book_id bigint not null refer…` (ERROR at `references orders, book_id bigint`)
  - `create table review ( id bigint not null, book_id bigint not null, customer_id bigint not null, stars integer not null …` (ERROR at `check (stars between 1 and 5), review_`)
  - `create function refresh_order_total() returns trigger language plpgsql as $$ begin update orders o set total_cents = (s…` (ERROR at `() returns trigger language plpgsql as $`)
- pg-general: 39/57 without error; of the error-free ones 1 hold a dollar-quoted body, 0 of them with nodes inside the body
  - `create table if not exists shop.orders ( id bigserial primary key, customer_id bigint not null references customer (id)…` (ERROR at `constraint orders_customer_status_uq uni`)
  - `alter table orders add column shipped_at timestamp with time zone, alter column status set default 'NEW', alter column …` (ERROR at `varchar(500) using note::varchar(500),`)
  - `alter table order_item add constraint fk_order_item_order foreign key (order_id) references orders (id) on update restr…` (ERROR at `deferrable initially deferred;`)
  - `alter table book add constraint ck_book_price check (price_cents > 0) not valid;` (ERROR at `not valid;`)
  - `alter table book validate constraint ck_book_price;` (ERROR at `ck_book_price;`)
  - `drop table if exists temp_import, temp_import_errors cascade;` (ERROR at `, temp_import_errors cascade;`)
  - `create index ix_orders_payload on orders using gin (payload jsonb_path_ops) with (fastupdate = off);` (ERROR at `with (fastupdate = off);`)
  - `delete from order_item i using orders o where o.id = i.order_id and o.status = 'CANCELLED' returning i.id;` (ERROR at `i using orders o where o.id = i.order_id`)
  - `select payload -> 'address' ->> 'city' as city, payload #>> '{items,0,sku}' as first_sku, payload @> '{"gift": true}'::…` (ERROR at `& array['urgent', 'vip'] and payload @?`)
  - `select '42'::int + cast('1' as integer), now()::date, '{1,2,3}'::int[], (total_cents / 100.0)::numeric(10, 2), e'tab\th…` (error flag on the root, no ERROR node found at ``)

#### polyglot-mysql (built)

- mysql: 20/37 without error
  - `CREATE TABLE 'customer' ( 'id' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, 'email' VARCHAR(255) NOT NULL, 'name' VARCHAR(2…` (ERROR at `UNSIGNED NOT NULL AUTO_INCREMENT, 'ema`)
  - `CREATE TABLE IF NOT EXISTS 'orders' ( 'id' INT NOT NULL AUTO_INCREMENT PRIMARY KEY, 'customer_id' BIGINT UNSIGNED NOT N…` (ERROR at `UNSIGNED NOT NULL, 'status' ENUM('OPEN`)
  - `ALTER TABLE 'orders' DROP COLUMN 'remark', ADD INDEX 'ix_orders_status' ('status'), ALGORITHM=INPLACE, LOCK=NONE;` (ERROR at `('status'), ALGORITHM=INPLACE, LOCK=NONE`)
  - `ALTER TABLE 'orders' DROP FOREIGN KEY 'fk_orders_status';` (ERROR at `KEY 'fk_orders_status';`)
  - `ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;` (ERROR at `CHARACTER SET utf8mb4;`)
  - `CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;` (ERROR at `USING BTREE;`)
  - `CREATE FULLTEXT INDEX 'ft_book_title' ON 'book' ('title', 'subtitle');` (ERROR at `CREATE FULLTEXT INDEX 'ft_book_title' ON`)
  - `UPDATE 'orders' o JOIN 'customer' c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.or…` (ERROR at `'%@example.org' ORDER BY o.id LIMIT 100;`)
  - `SELECT c.'name', COUNT(*) AS n, GROUP_CONCAT(o.id ORDER BY o.id SEPARATOR ',') AS ids, IFNULL(SUM(o.total_cents), 0) DI…` (ERROR at `100 AS euros FROM 'customer' c STRAIGHT_`)
  - `CREATE PROCEDURE cancel_open_orders(IN p_days INT, OUT p_count INT) BEGIN DECLARE v_limit DATETIME; SET v_limit = DATE_…` (error flag on the root, no ERROR node found at ``)

#### polyglot-mariadb (built)

- mysql: 20/37 without error
  - `CREATE TABLE 'customer' ( 'id' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, 'email' VARCHAR(255) NOT NULL, 'name' VARCHAR(2…` (ERROR at `UNSIGNED NOT NULL AUTO_INCREMENT, 'ema`)
  - `CREATE TABLE IF NOT EXISTS 'orders' ( 'id' INT NOT NULL AUTO_INCREMENT PRIMARY KEY, 'customer_id' BIGINT UNSIGNED NOT N…` (ERROR at `UNSIGNED NOT NULL, 'status' ENUM('OPEN`)
  - `ALTER TABLE 'orders' DROP COLUMN 'remark', ADD INDEX 'ix_orders_status' ('status'), ALGORITHM=INPLACE, LOCK=NONE;` (ERROR at `('status'), ALGORITHM=INPLACE, LOCK=NONE`)
  - `ALTER TABLE 'orders' DROP FOREIGN KEY 'fk_orders_status';` (ERROR at `KEY 'fk_orders_status';`)
  - `ALTER TABLE customer ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4;` (ERROR at `CHARACTER SET utf8mb4;`)
  - `CREATE UNIQUE INDEX ix_orders_cust_status ON orders (customer_id, status) USING BTREE;` (ERROR at `USING BTREE;`)
  - `CREATE FULLTEXT INDEX 'ft_book_title' ON 'book' ('title', 'subtitle');` (ERROR at `CREATE FULLTEXT INDEX 'ft_book_title' ON`)
  - `UPDATE 'orders' o JOIN 'customer' c ON c.id = o.customer_id SET o.status = 'CANCELLED' WHERE c.email LIKE '%@example.or…` (ERROR at `'%@example.org' ORDER BY o.id LIMIT 100;`)
  - `DELETE o FROM orders o LEFT JOIN customer c ON c.id = o.customer_id WHERE c.id IS NULL;` (ERROR at `o FROM orders o LEFT JOIN customer c ON`)
  - `SELECT c.'name', COUNT(*) AS n, GROUP_CONCAT(o.id ORDER BY o.id SEPARATOR ',') AS ids, IFNULL(SUM(o.total_cents), 0) DI…` (ERROR at `100 AS euros FROM 'customer' c STRAIGHT_`)

#### polyglot-oracle (built)

- oracle: 16/37 without error
  - `CREATE TABLE customer ( id NUMBER(19) GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email VARCHAR2(255 CHAR) NOT NULL, name…` (ERROR at `0 NOT NULL, created_at TIMESTAMP WITH`)
  - `CREATE TABLE orders ( id NUMBER(10) NOT NULL, customer_id NUMBER(19) NOT NULL, status VARCHAR2(20) DEFAULT 'OPEN' NOT N…` (ERROR at `NULL CONSTRAINT ck_orders_status CHECK (`)
  - `ALTER TABLE orders ADD (note VARCHAR2(500), shipped_at DATE);` (ERROR at `(note VARCHAR2(500), shipped_at DATE);`)
  - `ALTER TABLE orders MODIFY (note VARCHAR2(1000) DEFAULT 'n/a' NOT NULL);` (ERROR at `(note VARCHAR2(1000) DEFAULT 'n/a' NOT N`)
  - `ALTER TABLE orders ADD CONSTRAINT ck_orders_total CHECK (total >= 0) ENABLE NOVALIDATE;` (ERROR at `ENABLE NOVALIDATE;`)
  - `CREATE INDEX ix_orders_customer ON orders (customer_id) TABLESPACE users ONLINE;` (ERROR at `ONLINE;`)
  - `CREATE BITMAP INDEX ix_orders_status ON orders (status);` (ERROR at `BITMAP INDEX ix_orders_status ON orders`)
  - `CREATE SEQUENCE order_seq START WITH 1000 INCREMENT BY 1 NOCACHE NOCYCLE;` (ERROR at `NOCACHE NOCYCLE;`)
  - `MERGE INTO customer c USING (SELECT 'a@example.org' AS email, 'Ada' AS name FROM dual) s ON (c.email = s.email) WHEN MA…` (ERROR at `WHERE c.name <> s.name WHEN NOT MATCHED`)
  - `UPDATE orders o SET (total, status) = (SELECT SUM(i.quantity * i.price), 'PAID' FROM order_item i WHERE i.order_id = o.…` (ERROR at `, status) = (SELECT SUM(i.quantity * i.p`)

#### polyglot-tsql (built)

- sqlserver: 19/40 without error
  - `CREATE TABLE [dbo].[Customer] ( [Id] BIGINT IDENTITY(1,1) NOT NULL, [Email] NVARCHAR(255) NOT NULL, [Name] NVARCHAR(200…` (ERROR at `(MAX) NULL, [CreatedAt] DATETIME2(7) N`)
  - `CREATE TABLE dbo.Orders ( Id INT IDENTITY(1,1) PRIMARY KEY, CustomerId BIGINT NOT NULL FOREIGN KEY REFERENCES dbo.Custo…` (ERROR at `FOREIGN KEY REFERENCES dbo.Customer (Id)`)
  - `ALTER TABLE [dbo].[Orders] ALTER COLUMN [Note] NVARCHAR(MAX) NOT NULL;` (ERROR at `(MAX) NOT NULL;`)
  - `ALTER TABLE [dbo].[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Status] FOREIGN KEY ([StatusId]) REFERENCES [dbo].[Orde…` (ERROR at `ADD CONSTRAINT [FK_Orders_Status] FOREIG`)
  - `ALTER TABLE dbo.Orders ADD CONSTRAINT DF_Orders_Status DEFAULT ('NEW') FOR Status;` (ERROR at `ALTER TABLE dbo.Orders ADD CONSTRAINT DF`)
  - `CREATE NONCLUSTERED INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId] ASC) INCLUDE ([Status], [Total]) WHERE […` (ERROR at `NONCLUSTERED INDEX [IX_Orders_Customer]`)
  - `CREATE UNIQUE CLUSTERED INDEX IX_OrderItem ON dbo.OrderItem (OrderId, LineNumber);` (ERROR at `CLUSTERED INDEX IX_OrderItem ON dbo.Orde`)
  - `DELETE TOP (1000) FROM dbo.Orders WHERE CreatedAt < DATEADD(year, -5, GETDATE());` (ERROR at `TOP (1000) FROM dbo.Orders WHERE Created`)
  - `MERGE INTO dbo.Customer AS t USING (VALUES (N'a@example.org', N'Ada')) AS s (Email, Name) ON t.Email = s.Email WHEN MAT…` (ERROR at `(VALUES (N'a@example.org', N'Ada')) AS s`)
  - `CREATE VIEW [dbo].[OpenOrders] WITH SCHEMABINDING AS SELECT [Id], [CustomerId] FROM [dbo].[Orders] WHERE [Status] = 'OP…` (ERROR at `WITH SCHEMABINDING AS SELECT [Id], [Cust`)

## C. Loading in Node

`load-example.mjs`, as run:

```js
import { Parser, Language } from 'web-tree-sitter';
const t0 = performance.now();
await Parser.init();
const postgres = await Language.load(new URL('./dl/gmr-postgres/tree-sitter-postgres.wasm', import.meta.url).pathname);
const parser = new Parser();
parser.setLanguage(postgres);
const t1 = performance.now();
const tree = parser.parse('alter table orders add column note text;');
console.log(`ready in ${(t1 - t0).toFixed(1)} ms, parsed in ${(performance.now() - t1).toFixed(2)} ms, ABI ${postgres.abiVersion}, hasError ${tree.rootNode.hasError}`);
console.log(tree.rootNode.toString().slice(0, 150));
```

Output of three runs: `ready in 57.5 / 53.7 / 53.7 ms, parsed in 6.70 / 6.73 / 6.67 ms, ABI 15, hasError false`.

Versions:

| Package or file | Version | ABI |
|---|---|---|
| `web-tree-sitter` | 0.27.3 | accepts 13 to 15 |
| `@willbooster/web-tree-sitter` | 60.0.4 | accepts 1463943181 to 1463943191 (its own numbering) |
| `@willbooster/tree-sitter-sql` | 18.0.0 | 1463943190 |
| DerekStride `tree-sitter-sql.wasm` from `tree-sitter-wasm` 2.0.5 (grammar `^0.3.13`) | – | 15 |
| `tree-sitter-postgres.wasm`, release v19.0.0 | 19.0.0 | 15 |
| gmr `plpgsql`, commit `efc0323` of 2026-11-28 (built) | – | 15 |
| njank `tree-sitter-plsql`, commit `c22a1be` of 2026-12-26, 0.1.1 (built) | – | 15 |
| grammar-grove `tree-sitter-tsql`, commit `6c97fac` of 2026-12-26, 0.3.0 (built) | – | 15 |
| polyglot, npm 0.1.0 (built) | – | 15 |
| `tree-sitter-cli` (build only) | 0.27.3 | – |

Errors met:

| Error | Cause | Solved? |
|---|---|---|
| `Incompatible language version 1463943190. Compatibility range 13 through 15.` at `parser.setLanguage` | The WillBooster `.wasm` files are made for WillBooster's fork of tree-sitter, which numbers its ABI differently | Only by loading them with `@willbooster/web-tree-sitter`. Both runtimes ran side by side in one Node process (`measure.mjs` does this) |
| `Error` with an empty message from `failIf` (`web-tree-sitter.js:1949`) at `Language.load` | `docs/tree-sitter-sql.wasm` of m-novikov has the old custom section `dylink`; 0.27.3 asks for `dylink.0` | No. The grammar would have to be built again; not done |
| `Invalid regular expression: /(?i)^(bigserial\|bool\|…)$/: Invalid group` at `new Query` | `highlights.scm` (1 place) and `injections.scm` (12 places) of gmr use `(?i)` in `#match?`; JavaScript has no such flag | Yes: rewrite each letter of the pattern as a class, `[bB][oO]…` (`FIX_INLINE_I=1` in `highlight.mjs`) |
| `Bad node name 'keyword_scroll'` (mysql, mariadb), `'keyword_always'` (tsql) at `new Query` | Polyglot: the base `queries/highlights.scm` plus the dialect's file names nodes the dialect parser lacks. The repository bundles them with a script; npm 0.1.0 does not hold the bundled file | No |
| `Failed to load grammar.js` at `tree-sitter build --wasm` | Polyglot's npm package has `parser.c` only | Yes: an empty `grammar.js` older than `parser.c`, and a `src/grammar.json` with the name (`build-wasm.sh`) |
| `weak version 'GLIBC_2.39' not found` printed by the `tree-sitter` binary | Older C library on this computer | It is a warning; the build worked |

Times in milliseconds, three runs of `measure.mjs`. Start of the runtime: `import` 3.2 to 5.5 and `Parser.init()` 5.0 to
8.6 for `web-tree-sitter`; 2.0 to 3.3 and 3.2 to 5.4 for the fork.

| Grammar | `Language.load` | 100 statements | Characters in the 100 |
|---|---|---|---|
| derekstride-sql | 37.9 / 21.3 / 20.8 | 8.0 / 3.9 / 5.2 | 19 602 |
| gmr-postgres | 35.4 / 19.2 / 22.4 | 2.9 / 2.1 / 2.0 | 19 602 |
| gmr-plpgsql (built) | 1.5 / 2.0 / 1.7 | 3.2 / 3.5 / 3.3 | 59 514 |
| willbooster-postgresql | 3.2 / 2.5 / 1.8 | 1.7 / 1.0 / 1.2 | 19 602 |
| willbooster-mysql | 6.0 / 6.0 / 7.6 | 2.3 / 1.4 / 1.4 | 15 719 |
| willbooster-oracle | 2.9 / 2.1 / 1.9 | 1.5 / 1.9 / 1.7 | 15 192 |
| njank-plsql (built) | 7.3 / 9.2 / 8.5 | 3.3 / 3.8 / 4.1 | 15 192 |
| grammar-grove-tsql (built) | 31.1 / 34.1 / 38.1 | 5.7 / 5.6 / 5.5 | 15 166 |
| polyglot-postgres (built) | **2842 / 2904 / 2888** | 2.6 / 2.6 / 2.4 | 19 602 |
| polyglot-mysql (built) | 3.4 / 3.9 / 3.5 | 7.5 / 7.7 / 7.2 | 15 719 |
| polyglot-mariadb (built) | 329 / 299 / 311 | 8.3 / 8.5 / 7.3 | 15 719 |
| polyglot-oracle (built) | 330 / 334 / 318 | 7.8 / 7.4 / 6.8 | 15 192 |
| polyglot-tsql (built) | 308 / 324 / 333 | 6.6 / 6.6 / 7.9 | 15 166 |

The 100 statements are the sets of the grammar's dialect, repeated until there are 100; for the generic grammar the three
PostgreSQL sets. Why `polyglot-postgres` takes nearly 3 seconds to load was not looked into.

## D. Highlighting

Script: `highlight.mjs`. It compiles the query with `new Query(language, text)`, runs `query.captures(tree.rootNode)` on
three statements of the set and prints the captures of one.

| Dialect | Grammar | `queries/highlights.scm` shipped? | Patterns, capture names | Runs under `web-tree-sitter`? |
|---|---|---|---|---|
| PostgreSQL | gmr `postgres` | yes, in the npm package and the repository (8 509 bytes) | 39 patterns, 16 names | As shipped: no (`(?i)`). With the one pattern rewritten: yes; 19, 30 and 2 captures |
| PL/pgSQL | gmr `plpgsql` | yes (5 114 bytes) | 26 patterns, 10 names | yes; 5, 27 and 45 captures |
| MySQL/MariaDB | WillBooster mysql | **no** query file in the package or the repository | – | – |
| MySQL/MariaDB | DerekStride (generic) | yes, in the npm package and in `tree-sitter-wasm` (8 645 bytes) | 30 patterns, 21 names | yes; 9, 13 and 5 captures on the MySQL set |
| MySQL/MariaDB | polyglot mysql, mariadb | in the repository, as a base file and a dialect file | – | no: `Bad node name` (see C) |
| Oracle | njank `plsql` | yes, in the repository (11 148 bytes), with `tags`, `locals`, `folds`, `injections` | 57 patterns, 27 names | yes; 14, 45 and 3 captures |
| SQL Server | grammar-grove `tsql` | **no** (`queries/tags.scm` only) | – | A query made by `gen-keyword-query.mjs` (the 463 keyword tokens of the grammar as `@keyword`, 7 more patterns) compiled and ran: 9, 42 and 2 captures |

Capture names: gmr `postgres`: `comment number number.float string boolean constant.builtin variable.parameter variable
type.builtin type function.call operator punctuation.bracket punctuation.delimiter keyword keyword.operator`.
njank `plsql`: `string number boolean constant.builtin comment keyword.directive string.special module type function
constructor function.call variable variable.parameter constant property label variable.builtin variable.special
constant.macro function.builtin keyword keyword.operator type.builtin operator punctuation.bracket punctuation.delimiter`.
DerekStride: `type function.call variable field string comment spell number float parameter boolean attribute
storageclass conditional keyword type.qualifier type.builtin keyword.operator operator punctuation.bracket punctuation.delimiter`.

Captures of one statement each:

```
gmr postgres:  create index ix_orders_open on orders using btree (created_at desc nulls last) where status = 'OPEN';
  create→keyword | index→keyword | ix_orders_open→variable | on→keyword | orders→variable | using→keyword | btree→variable
  | (→punctuation.bracket | created_at→variable | desc→keyword | nulls→keyword | last→keyword | )→punctuation.bracket
  | where→keyword | status→variable | status→variable | =→operator | 'OPEN'→string | ;→punctuation.delimiter

DerekStride, the same statement:
  create→keyword | index→keyword | on→keyword.operator | orders→type | using→keyword | btree→function.call
  | (→punctuation.bracket | desc→attribute | nulls→attribute | last→attribute | )→punctuation.bracket | where→keyword
  | status→field | =→operator | 'OPEN'→string | ;→punctuation.delimiter

gmr plpgsql, the body of refresh_order_total():
  begin→keyword | ;→punctuation.delimiter | return→keyword | ;→punctuation.delimiter | end→keyword
  (the update statement inside is one sql_expression node: its colours come from the postgres grammar)

njank plsql:  ALTER TABLE orders MODIFY (note VARCHAR2(1000) DEFAULT 'n/a' NOT NULL);
  ALTER→keyword | TABLE→keyword | MODIFY→keyword | (→punctuation.bracket | VARCHAR2→type.builtin | (→punctuation.bracket
  | 1000→number | )→punctuation.bracket | DEFAULT→keyword | 'n/a'→string | NOT→keyword.operator | NULL→constant.builtin
  | )→punctuation.bracket | ;→punctuation.delimiter

DerekStride on MySQL:  ALTER TABLE `orders` ADD COLUMN `note` TEXT NULL AFTER `status`;
  ALTER→keyword | TABLE→keyword | `orders`→type | ADD→keyword | COLUMN→keyword | TEXT→type.builtin | NULL→type.builtin
  | AFTER→keyword | ;→punctuation.delimiter

grammar-grove tsql, generated query:  ALTER TABLE [dbo].[Orders] ALTER COLUMN [Note] NVARCHAR(MAX) NOT NULL;
  ALTER→keyword | TABLE→keyword | dbo→variable | Orders→variable | ALTER→keyword | COLUMN→keyword | Note→variable
  | NVARCHAR(MAX)→type | NOT→keyword
```

A statement with an `ERROR` node still gets captures: DerekStride on the T-SQL statement above has `hasError` true and
gives 12 captures. Whether the colours next to the error are right was not checked.

## E. Judgement

**PostgreSQL with PL/pgSQL.** Take `gmr/tree-sitter-postgres`, the `.wasm` of the release (15 MB), with the stock
`web-tree-sitter`. It read all 180 statements, the 123 of this repository among them; DerekStride read 117 of the 180 and
fails on plain migration statements (`references book` without a column list, `not valid`, `validate constraint`,
`on conflict (…) do update`, every `do` block of the repository). For PL/pgSQL build the `plpgsql` grammar of the same
repository once (135 KB; there is no prebuilt file) and pass it the bodies without delimiters, `do` blocks included:
9/9 bodies and 61/61 SQL pieces inside were read. What it does not read: psql commands (`\set …` gives an error). It lets
`select from where;` pass, so it is no syntax check. For more than colours it looks usable, since the tree follows
PostgreSQL's own grammar rule by rule (`AlterTableStmt`, `columnDef`, 1 250 named node types) and an `outline.scm`
ships with it; that query was not run (not verified).

**MySQL and MariaDB.** No grammar is good here with the stock runtime: polyglot read 20/37 and 1 of 4 procedures (and
must be built, and its query did not load), DerekStride 16/37 and no procedure. For colours alone I would take
DerekStride: prebuilt, its query runs, and keywords and strings are coloured in statements it does not fully read. Of
the 37 it does not read: both `create table` statements with a column `character set` or a named foreign key, the
partitioned table, `alter table` with `drop foreign key`, `engine=`, `algorithm=` or `auto_increment =`, the
`fulltext` index and `using btree`, multi-table `update` and `delete`, `group_concat … separator`, `call`,
`set @x := …`, and all procedures, the function and both triggers. The WillBooster grammar read 34/37 (the 3 failures are MariaDB only; 6 went
through its catch-all rule, the long procedure and one trigger among them), but it ties the server to a second, forked
runtime and has no query file; it is 7 weeks old and already at major version 18. Not worth using for more than colours.

**Oracle with PL/SQL.** Take `njank/tree-sitter-plsql`, built once to a 4.8 MB `.wasm`, with the stock runtime and
its own `highlights.scm` (ran as shipped). It read 37/37, the package, package body, both anonymous blocks and the
trigger among them, none through its catch-all rule (2 statements hold a flat `ddl_options` run). Its README lists as limits: conditional compilation, and `MODEL`, `MATCH_RECOGNIZE`, storage
and partitioning clauses kept as flat runs (not verified by running). The repository is 5 months old with one
maintainer and 4 stars, so pin a commit. It ships `tags.scm` and `locals.scm`, which points beyond colours; those
were not run (not verified). DerekStride read 12/37 and polyglot 16/37, both 0 of 6 procedural statements.

**SQL Server with T-SQL.** Take `grammar-grove/tree-sitter-tsql`, built once (19 MB, the largest file here), with the
stock runtime. It read 40/40, procedures, `try … catch`, cursor loop and `merge` included; polyglot read 19/40 and
DerekStride 7/40 (it fails on `[bracket]` names and `identity(1,1)`). It has no `highlights.scm`: one must be written,
and a generated keyword list worked as a start. The repository was created three days ago as a fork of a dormant
grammar and its README says AI agents maintain it; my 40 statements are common ones, so its limits are not known
(its README names `$(Name)` substitution and a few alias cases; not verified). Use it for colours with a pinned
commit, and not for more until it has a history.

**Across the four.** The four choices need about 52 MB of `.wasm` (15.0 + 0.1 + 13.4 + 4.8 + 19.1) and three of the
five files have to be built and hosted by the project. The three WillBooster files together are 413 KB and prebuilt,
but need the fork, have catch-all rules and no queries, and cover no T-SQL.

## Files

All in `attachments/tree-sitter/`: `measure.mjs`, `results.json`, `results.md`,
`plpgsql-chain.mjs`, `procedural.mjs`, `highlight.mjs`, `gen-keyword-query.mjs`, `load-example.mjs`, `inspect.mjs`,
`nodetypes.mjs`, `build-wasm.sh`, `sets/`, `dl/` (downloaded `.wasm` and queries), `built/` (the `.wasm` built here),
`src/` (the sources they were built from), `run5.log` (output of the last run), `listfiles.py`, `ghrepo.py`, `ghalive.py`
(the calls to the npm registry and the GitHub API behind section A).
