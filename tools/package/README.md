# migace

MIG-Ace is a schema migration framework for PostgreSQL and Hibernate. It writes migrations from the difference between the schema an application expects and an older database, and proves them on a database with data.

This package brings the command `mig`.

```sh
npm install --save-dev migace
npx migace --help
```

It needs Node 22 or newer. It needs no PostgreSQL server, no Docker and no network: the databases of a command are PostgreSQL in memory (PGlite).

## The commands

| Command | What it does |
|---|---|
| `mig config` | Shows the settings of the project and where each comes from. |
| `mig compile` | Writes the migration script from the snippets and the schema files, with its fingerprint. |
| `mig test` | Proves the migration: a baseline with data is migrated and compared with the schema that the application expects. |
| `mig make` | Writes the snippets for the difference between the migrated baseline and the expected schema. |
| `mig baseline` | Makes a baseline, or moves it to a later release. |
| `mig release` | Writes the file of a release. |
| `mig archive` | Moves old snippets out of the active folder. |
| `mig schemas` | Writes the JSON Schemas of the files of MIG-Ace into the project, for editors. |
| `mig ls --stdio` | The language server of MigQL, which an editor starts. |

A project is a folder with a file `migace.yaml`; an empty file is a valid one. Every command explains itself with `--help`.

## Editors

`schemas/migql.schema.json` in this package is a JSON Schema for snippet files (`*.migql.yaml`). An editor with YAML support can use it for completion and checks. `schemas/release.schema.json` next to it describes a release file (`releases/<version>.yaml`), which `mig release` writes and nobody edits.

## More

- Documentation: https://migace.openbrod.org
- Source and issues: https://github.com/borisbrodski/migace
- State of the project: https://migace.openbrod.org/docs/status/

## Licence

Apache License 2.0, see `LICENSE`. Files that MIG-Ace generates are covered by an additional permission, see `LICENSE-GENERATED-OUTPUT.md`. The licences of the code that is bundled into this package are in `THIRD-PARTY-LICENSES.txt`.
