---
type: decision
status: decided
date: 2026-11-29
---

# Answers after M4.6

## Context

[M4.6](../specs/m4-6-install-and-replaceable-objects.md) left questions 69 to 71. The project owner answered them on 29 November 2026 and chose the tool that pins the versions of Node and the JDK.

## Decisions

| Topic | Decision |
|---|---|
| Versions of the tools | **mise** pins them, in `.tool-versions`: Node 22.22.2 for the tool, the lowest that it supports, and Temurin 21 for the Java runner. `website/.tool-versions` pins Node 22.23.4, which Astro needs. The workflows read the same files with `setup-node` and `setup-java`. |
| 69 Named targets | The catalogue uses one named target of langium-tools per database: `generated/postgresql/` and `postgresql-metadata.json`. |
| 70 Mutation testing of the MigQL code | First find out by experiment why Stryker reports mutants as surviving that the tests notice. Stryker may not suit Langium and a DSL. If it does not work properly there, mutation testing is skipped for the Langium code. The result is below. |
| 71 Portable examples | While the prototype is written, the effort goes to general tests and examples that can be ported easily to the most common SQL databases. Where a PostgreSQL feature was only an example, a portable one replaces it. |
| 71 Extensions | Extensions are specific to PostgreSQL, and they apply to the whole database, while MIG-Ace works inside one schema. That may change later. The bookshop uses no extension. The check of M4.6-AC-08 stays: a run stops before it changes anything when an extension that `schema/` names is missing. |

### What follows from 71

- The native part of the bookshop is an index on `lower(title)`: most SQL databases have such an index, and MigQL cannot write it, because its indexes name columns only.
- No test needs an extension, except the test of the reader that lists the extensions of a database, which has a database of its own.
- M4.4-AC-03 said that the bookshop needs the schema of `pg_trgm` in `extra_schemas`. The parameter is now shown with a table of another schema that a snippet uses.

### Why mise and not Volta

Volta was installed first. Its maintainers declared it unmaintained on 14 November 2025 and recommend mise. Volta also pins only JavaScript tools, and the Java runner needs a JDK; before this decision the computer of the owner built it with Java 19, the workflow with Java 21. mise reads `.tool-versions`, the format of asdf, which `setup-node` and `setup-java` read too, so one file serves the computer and the workflow, and the caches of the workflow stay as they were.

## Rejected alternatives

- Volta: unmaintained, and no JDK.
- `mise.toml` with the action of mise in the workflow: `setup-java` does not read `mise.toml`, so the version of Java would be written twice, or the workflow would need another action and its own caches for npm and Gradle.
- 71, checking extensions only at an install, so that a snippet may create one: it keeps a PostgreSQL feature in the examples, and a missing extension would fail in the middle of a run instead of before it.

## Result of the experiment for 70

Stryker works properly for the Langium code. A fresh run of `migql/` gives 85.9 %, and 40 of its survivors, chosen at random and checked by hand without Stryker, all survive: the tests do not notice them. So mutation testing is not skipped for the Langium code; its survivors are worked through like those of the other packages. The suspicion came from an old result of the incremental mode and from changes made by hand that were not the same as the mutants of Stryker. Details in [the journal](../journal/2026-11-29-mise-portable-examples-and-mutation-testing.md).
