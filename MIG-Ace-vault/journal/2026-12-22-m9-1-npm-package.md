---
type: journal
date: 2026-12-22
milestones: [M9.1]
---

# M9.1 The npm package

The spec [M9.1](../specs/m9-1-npm-package.md) is built: `npm run package` writes `dist/migace-<version>.tgz`, one package with the command `mig`, and a test installs it into an empty folder outside the repository and runs the commands there. The name `migace` was reserved on 19 December, see [the note](2026-12-19-npm-name-reserved.md). Nothing is published by this milestone.

## Where the code is

| Part | Place |
|---|---|
| The scope `@openbrod` of the workspace packages, and the test that no file names the old scope | every `package.json`; `tools/lint/package-scope.test.ts` |
| The one version | `version.txt`; `tools/version/version.mjs` and the command `node tools/version.mjs`; `clients/java/build.gradle` reads the file |
| The manifest of the package, the lock that it brings, the list of bundled packages | `tools/package/package.mjs` |
| The build of the package | `tools/package.mjs`, `npm run package`; the README for users is `tools/package/README.md` |
| The start of the program and the check of Node | `cli/bin/mig.mjs`, `cli/bin/node-version.mjs`, `cli/src/start.ts`, `cli/src/version.ts` |
| The database engine is loaded with the first database | `PGLITE.create` and `dump` in `databases/postgresql/src/pglite-database.ts` |
| The version of PostgreSQL without a database | `ENGINE` and `describeEngine` in the same file |
| The tests of the installed package | `tests/package/`, `npm run test:package` |
| The package where nothing of the repository is | `tests/package/alone.mjs`, the job `package-alone` of the workflow |

## How it works

- **One package.** esbuild bundles the compiled command with the packages of the workspace and the libraries they use: Langium, Chevrotain, the language server libraries, `yaml`. The output is three files in `out/`: `start.js`, the commands, and a small piece that both share. The code is not minified, so that the trace of an error of MIG-Ace itself can be read.
- **What stays a dependency.** PGlite, its dump tool and PostgreSQL's parser carry WebAssembly and files of their own. They are dependencies with the exact versions of the lock of the repository. The client for a PostgreSQL server, `pg`, is used by the tests of the repository only; in the package a small file stands in for it.
- **The lock of the package** is `npm-shrinkwrap.json`. It is not resolved again at build time: every entry is copied from the lock of the repository, with its address and its check sum, for the dependencies and what they need in turn. So every user gets the versions that the tests ran with, and the build of the package needs no network. A dependency that would run a script at its install stops the build.
- **The licences of the bundled code** are in `THIRD-PARTY-LICENSES.txt` of the package, written from the list of files that the bundler took: the name, the version, the licence and the licence text of each package.
- **One version.** `version.txt` holds it, `0.1.0-dev` now. The packages of the workspace and the lock repeat it, and a test compares them. The Java build reads the file and writes `-SNAPSHOT` for `-dev`. The placeholder package of the name reservation, 0.0.1, is the one exception that the test names.
- **An old Node.** `bin/mig.mjs` and `bin/node-version.mjs` are written in the language of 2015 and load nothing else before the check. A Node older than 22 gets one sentence and exit code 2. A test checks the sentence and that the two files use no newer syntax. A Node older than 12 cannot read a module at all and prints its own syntax error.
- **A command loads only what it needs.** `mig --version` is answered by `start.js` alone, which reads the `package.json` of the package. Every other command line loads the commands. The database engine is loaded by the first database that a command creates, so `mig config`, `mig compile` and `mig release` never load it; a test replaces the engine by a module that fails when it is loaded.

## A defect that the measurement found

`mig compile` of the bookshop took 2.5 seconds and over a gigabyte of memory. M7.4 had said that `mig compile` starts no database, and its test passed, but every command still started one to ask which PostgreSQL it is, for the line `MIG-Ace proves on PostgreSQL 18.7 (PGlite …)` and the default of `postgresql.version`. The test of M7.4 replaced only the creation of a database, not that question. Now the version of PostgreSQL is known from the version of PGlite: the pair is a constant, and a test starts a database and compares, so that an upgrade of PGlite fails until the pair is written again. With another PGlite installed than the one that is known, a database is asked as before.

| | Before | After |
|---|---|---|
| `mig compile` of the bookshop | 2.5 s, 1.1 GB | 0.75 s from the repository, 0.45 s from the package |
| `mig config` | 2.2 s | 0.3 s from the repository, 0.14 s from the package |
| `mig --version` | 0.34 s | 0.04 s from the repository, 0.02 s from the package |
| `mig test` of the bookshop | 3.6 s | 3.3 s |

Measured on the developer's computer. On the Linux runner of the workflow, run 50996239047 of 22 December, the installed package took 0.02 s for `mig --version` and 0.37 s for `mig compile` of the bookshop, each the shortest of three runs; the limits of AC-08 are 0.5 s and 2 s. The workflow prints the numbers of every run in the step `The times of the commands of the package on this system`.

## The dependencies of the package (AC-05)

| Package | Version | Licence | Size installed |
|---|---|---|---|
| `@electric-sql/pglite` | 0.5.17 | Apache-2.0 | 26.1 MB |
| `@electric-sql/pglite-tools` | 0.4.17 | Apache-2.0 | 1.7 MB |
| `libpg-query` | 18.2.4 | MIT | 1.8 MB |
| `@pgsql/types`, needed by `libpg-query` | 18.0.0 | MIT | 0.1 MB |

None of them runs a script at its install. The package itself is 484 kB packed and 2.7 MB unpacked, 13 files; the limit is 5 MB.

Bundled into the code, with their licences in the package: `langium` 4.4.2 (MIT), `chevrotain` 13.2.0 and four `@chevrotain` packages (Apache-2.0), `chevrotain-allstar` 0.5.0 (MIT), `lodash-es` 4.18.1 (MIT), `yaml` 2.9.1 (ISC), `vscode-uri` 3.1.0 (MIT), and the language server libraries `vscode-languageserver`, `vscode-languageserver-protocol`, `vscode-languageserver-types`, `vscode-languageserver-textdocument` and `vscode-jsonrpc` (MIT; two of them in two versions, as Langium and its parts ask for them).

## Choices made while building

- **`version.txt` holds the npm form**, `0.1.0-dev`, and Maven gets `0.1.0-SNAPSHOT` from it. At a release it is `0.1.0` for both.
- **The versions of the workspace packages are kept equal by a test, not generated.** npm needs a version in every `package.json` of a workspace; `node tools/version.mjs` writes them together.
- **Node 22 or newer** is `"node": ">=22"` in the package. The repository itself asks for `^22.22.2 || ^24.15.0 || >=26`, the line of Langium's tools for the build; the bundled code was tried on 22.22.2 only.
- **The tests of the package are a stage of their own.** `npm install <file>` asks the npm registry for the four dependencies, and `npm test` promises to need no network. So `npm run test:package` is no part of `npm test`; the workflow runs it on the three systems.
- **AC-04, no file of the repository.** The test installs into a folder of the temporary files of the system, checks that the installed package is no link and that no file of it names the path of the repository, and runs with a home folder of its own. The workflow goes further in the job `package-alone`: it builds the package, copies it and one script out, removes every file of the repository, and then installs and uses the package on a project that the script writes.
- **`npm publish --dry-run`** runs in the workflow in `dist/package`. A real publish needs the owner and a one-time code, see the note on the name.
- **The schema for editors** in the package is `schemas/migql.schema.json`, the JSON Schema of a snippet file. The schema of the fingerprint file belongs to the client contract and is not in the package.

## Proof of the tests

Written before their code and seen to fail: the tests of the scope, of the version, of the engine that is not loaded, of the version of PostgreSQL without a database, of the start and of the check of Node, and of the manifest and the lock. The tests of the installed package were written before the workflow steps and the script `alone.mjs`, and after the packaging tool, against which they ran at once; 15 of 16 passed at the first run, and the one that failed had read the start file wrongly.

The file `tools/break-series/breaks/m9-1-npm-package.json` has 31 deliberate breaks of the new code: the version tool, the manifest and the lock, the start, the check of Node, and the version of PostgreSQL without a database. All 31 were noticed at the first run.

## The first run of the workflow

Linux, macOS and the job `package-alone` were green at once. On Windows one check of the test failed, not the package: the test said that the installed package stands outside the repository when the way from the repository to it starts with `..`. On the Windows runner the temporary folder is on another drive, and the way between two drives is an absolute path. The check now takes both.

## Not done

- Publishing. The first versions go to a local staging registry with [M9.4](../specs/m9-4-staging-and-sample-projects.md); 0.1.0 on npm is a step of the owner.
- The coverage run with its limits did not run on the developer's computer, which is short of memory for it; the workflow runs it.
