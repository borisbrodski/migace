---
type: architecture
status: mixed
---

# Tooling

## Implementation

- The tool is written in TypeScript. Nothing of it runs at migration time. **[direction]**
- The snippet language and its language server are built with Langium. **[direction]** One grammar covers the YAML profile and the statement language. **[decided]**
- The same parser serves the build and the editor.
- The language is built and tested with [langium-tools](../migql/langium-tools.md). **[decided]**

## Language server and editors

- The MIG-Ace language server parses the whole file and offers completion for all syntax elements, including tables and columns. **[decided]**
- For the snippet being edited, the server builds the expected meta-model by running all earlier snippets. **[decided]** PGlite is the engine for this. **[decided]** Results are cached per snippet. **[direction]**
- Without the MIG-Ace server, a YAML editor with `schema.json` gives basic support. The MIG-Ace server does not depend on any YAML language server. **[decided]**
- Delivery: a VS Code extension, a thin IntelliJ plugin, and the server as a command for other editors. **[direction]**

## Commands

Names are provisional. **[direction]**

| Command | Purpose |
|---|---|
| `mig make` | generate a snippet from the difference between desired state and migrated baseline |
| `mig test` | run the proof loop |
| `mig compile` | produce the migration script per dialect |
| `mig release <version>` | write the release file, seal `changed` markers, run the lost-hotfix check **[decided]** |
| `mig archive` | move old snippets to the backup directory and advance the starting schema |
| `mig config` | print the effective settings and where each one comes from |
| `mig ls` | start the language server |

Exit codes: 0 done. 1 the project has a problem, for example a snippet with an error or a proof that failed. 2 the command could not start: wrong use, a wrong setting, no PostgreSQL. 3 an error of the tool itself. **[direction]**

`mig compile` builds the expected schema in a PGlite database in memory to read the fingerprint that the script records. Every command that needs a database works in PGlite, and for the prototype in nothing else. **[decided]**, see [Answers after M4.7](../decisions/answers-after-m4-7.md).

`mig baseline <name>` makes the first baseline of a project: install, generated test rows in every table, dump. The name is provisional. Built with [M5.3](../specs/m5-3-test-data.md).

The first commands are built with [M5.1](../specs/m5-1-mig-command-and-project-file.md) (`mig compile`, `mig config`) and [M5.2](../specs/m5-2-proof-loop.md) (`mig test`).

## Build integration

A thin Gradle plugin calls the tool. The Hibernate DDL generation stays a JVM task of the application build. **[direction]**
