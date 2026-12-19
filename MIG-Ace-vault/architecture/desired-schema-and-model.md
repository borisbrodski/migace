---
type: architecture
status: mixed
---

# Desired schema and schema model

## Desired state

- The desired state is the set of SQL files in `schema/`, applied in lexical order to an empty scratch database. **[decided]**
- Generated files (for example `101-generated.sql` from Hibernate) and hand-written files (`102-…`, `103-…`) are peers. Several generated files are allowed. Whether a file was generated or written by hand makes no difference to the comparison. **[decided]**
- Views, functions, procedures and triggers live in `schema/`. A run replaces those that changed. **[decided]** Details are in [Replaceable objects](replaceable-objects.md).
- **Staleness check:** the build fails when the committed schema snapshot no longer matches what `schema/` produces. This holds for regenerated files and for manual edits to hand-written files alike. **[decided]**

## Meta-model

- The schema is read from the real database catalog into a meta-model. Two meta-models are compared, never two DDL texts. **[decided]**
- The same meta-model is the source of generated snippets. **[decided]** It is no longer the source of the fingerprint: see [Fingerprint](#fingerprint).
- Every attribute belongs to a significance tier. Only the logical tier takes part in the comparison. **[direction]**

| Tier | Examples (PostgreSQL) | Compared |
|---|---|---|
| Logical | tables, columns, types, nullability, defaults, keys, checks, indexes, sequences, views, functions, triggers, comments | yes |
| Physical | tablespace, fill factor, storage parameters, statistics targets | no |
| Deployment | owner, grants, row-level security policies | no, switchable |

- Column order is not significant, because PostgreSQL can only append columns. **[direction]**
- Objects that belong to another object (the index behind a primary key, the sequence behind an identity column) are compared through their owner only. **[direction]**
- A column that the database computes from others (`generated always as (…) stored`) has its expression as `generated` and no default, so that it differs from a column with a default. **[direction]**

## Naming of constraints and indexes

Constraints and indexes are not renamed after every snippet. **[direction]**

- A naming convention produces names when DDL is generated and when snippets are generated.
- A lint rule requires explicit names for constraints and indexes created in snippets.
- The comparison matches objects by definition first. A name difference with an identical definition is a separate, lower-severity finding.
- Table aliases are declared in configuration and mirrored into a database table, because the application and some snippets read that table. **[direction]**

## Fingerprint

The owner decided on 18 December 2026 ([Answers after M6.4](../decisions/answers-after-m6-4.md)); built with [M7.4](../specs/m7-4-fingerprint-of-the-script.md).

- The fingerprint is the digest of the migration script. **[decided]** A script that ran without a failure leaves exactly the state that the application expects, so the digest of the script names that state. Nothing depends on the version of the database or on the model, and nothing builds a database to learn a fingerprint.
- It is SHA-256 over the script as it is written, without the one line that carries it, and is written as `s1:<hex>`. **[direction]** The `s1` lets a later way to compute it be told apart.
- The script carries it in the line `-- @migace fingerprint s1:<hex>`, the fourth line of the file. The line stands inside a text in dollar quotes of the first statement: a comment for a reader and for a runner, and the value that the run stores at its end. The script never computes a fingerprint on the server. **[decided]**
- A build gives it to the application in the JSON file next to the script, `build/migace/migration-script-pg.json`, with the keys `fingerprint`, `script` and `format`. **[decided]** that it is a file with a known form. Its JSON Schema is `clients/contract/fingerprint-file.schema.json`.
- `mig release` writes it into the release file. That is the fingerprint that is saved and committed. **[direction]**
- It changes with every change of a snippet that reaches the script, of `schema/`, and of the script that MIG-Ace writes. The price is known: a new version of MIG-Ace that changes the text of the script changes the fingerprint of an unchanged project. A committed value of the bookshop (`tools/fingerprint/`) makes such a change a decision.
- The hash of the canonical meta-model stays in `core/` for the tests and the comparison. No command prints it.
- A run-time property that excludes objects by pattern, so that local administrators can add indexes or other objects, has no part in the fingerprint any more: the fingerprint says which script ran, and does not look at the schema. Whether a check of the real schema at the end of a run comes back is open. **[open]**
