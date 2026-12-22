---
type: architecture
status: direction
---

# Repository layout

```text
migace/
├─ CLAUDE.md                 short rules and pointers for coding agents
├─ README.md
├─ version.txt               the one version of MIG-Ace; every artifact takes it from here
├─ MIG-Ace-vault/            this vault
│
├─ migql/                 the language of snippets, one Langium project
│  ├─ grammar/               grammar files: YAML profile, statements, expressions
│  ├─ src/                   parser services, checks, language server
│  ├─ constructs/            catalogue: one folder per construct with examples and expected SQL
│  └─ generators/
│     └─ postgresql/         statements to PostgreSQL SQL and DDL
│
├─ core/                     database-neutral: schema model, comparison, fingerprint,
│                            ordering, release files, compiler to a plan
├─ databases/
│  └─ postgresql/            catalog reader, script runtime (ledger, phases), temporary databases
├─ cli/                      the mig commands; the start of the program and the check of Node are in cli/bin/
├─ tools/package/            what the npm package "migace" is made of; tools/package.mjs builds dist/migace-<version>.tgz
│
├─ editors/
│  └─ vscode/                thin extension that starts the language server
├─ clients/                  run the script and integrate with builds, per ecosystem
│  ├─ contract/              the adapter contract and its test suite, independent of any language
│  ├─ java/                  runner library and command line
│  └─ gradle/                Gradle plugin, in Kotlin: runs the npm package as tasks of a build
│
├─ tests/
│  ├─ acceptance/            scenarios that run the tool as a user would
│  ├─ package/               the npm package, installed into an empty folder outside the repository
│  ├─ samples/               the sample projects, built and started with the staged artifacts
│  └─ upgrade-paths/         simulation of customers upgrading through different paths
├─ examples/
│  └─ bookshop/              the running example as a real project
├─ samples/                  projects of their own that use MIG-Ace by coordinates and version, as a stranger would
│  ├─ spring-boot-bookshop/  Spring Boot, JPA and the Gradle plugin; Hibernate writes the desired schema
│  └─ plain-java/            no build tool and no framework: npx mig, the runner in a shell script, migace-check
└─ website/
```

## Rules

- `core/` imports nothing from `databases/` and nothing from `migql/generators/`. Database-specific code is reached through interfaces that `core/` defines.
- The language server is part of `migql/`, because Langium builds it from the same services as the parser. `editors/` holds only thin clients.
- `examples/bookshop/` is a tested project. The end-to-end tests run on it, and the website takes its examples from it.
- Nothing in the repository comes from a real or private project.
- The packages of the workspace are `@openbrod/migace-core`, `-migql`, `-postgresql` and `-cli`. They are not published one by one: users install the one package `migace`, into which they are bundled. No file names a package with the scope `@migace`, which the owner does not hold; a test of `tools/` checks it.

## Adding a database

A new database, for example MySQL or SQL Server, touches three places and nothing else:

1. `migql/generators/<database>/`: statements to that database's SQL.
2. `databases/<database>/`: catalog reader, script runtime and temporary databases.
3. `migql/constructs/*/generated/<database>/`: the expected SQL for every construct.

## Adding a client

A client runs the migration script from one ecosystem: Maven, Python, Ruby, Go and so on.

1. Add `clients/<name>/`.
2. Pass the test suite in `clients/contract/`. The suite is data (scripts with markers and expected calls), so every language can run it.

A client contains no migration logic. See the adapter contract in [Execution and ledger](execution-and-ledger.md).

## Branches

- `main` is the current release.
- Work happens on `candidate`, or on a feature branch if one exists for the task.
- Changes are pushed directly. There are no pull requests.
