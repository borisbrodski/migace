# A year of a Hibernate project (T10)

One folder for each change that a team makes to its entity classes. `Before.java` has the entities of the release 1.0.0, `After.java` those of 1.1.0. `change.json` says the rest:

| Key | Meaning |
|---|---|
| `doc` | the change in one sentence |
| `same` | a field or an entity of `Before` that has another name in `After` |
| `values` | what the developer writes for the `?` of `mig make`, for each `table.column` |
| `edits`, `editsPlain`, `editsRolling` | what the developer changes in the snippets by hand: pairs of a pattern and its replacement |
| `copies` | the copies of a table that the developer writes, for the part before which they stand; `"none"` if nothing is copied. Without it the copy that the `todo` proposes is taken |
| `onceOnly` | in a rolling upgrade the copy is not made once more in `finish` |
| `rows` | test rows for `mig baseline --rows` |
| `hibernateBefore` | `CP5` or `CP6`: the class path of the release before |
| `noedge` | no values at the edge of their types |
| `expect`, `back` | what the new version should read for a value of the old one, and the other way round |
| `settings`, `settingsBefore`, `settingsAfter` | settings of Hibernate |
| `schemaBefore`, `schemaAfter` | further files of `schema/` |

`../year.mjs` plays a change from the classes to the running application, `plain` (the application stops for the upgrade) and `rolling` (both versions run and write side by side, through `start` and `finish`), on a real PostgreSQL. It keeps every value that an application wrote and compares it with what each version reads afterwards, and the schema with a fresh install.

```sh
MIG=<path of mig.mjs> CP=<class path with Hibernate, Envers, Jackson and the driver> RUNNER=<path of migace-runner> \
  node tests/field/first-hour/year.mjs field-renamed
```

`BROKEN` is what the tool saw, not a judgement: a team that takes an entity away loses its rows, and that is right. The judgement is in `verdicts.json`, and `../table.py <results>` makes the table of `MIG-Ace-vault/test-findings/t10-played.md` from both.
