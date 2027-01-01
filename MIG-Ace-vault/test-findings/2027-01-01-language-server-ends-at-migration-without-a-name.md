---
type: finding
date: 2027-01-01
commit: 4714beb (product as of c956427)
spec: T13
severity: stops a developer
status: corrected
---

# The language server ends at `migration:` without a name, which is how every snippet begins

## What I did

An empty snippet file, and typed the first key. Driven through `mig ls --stdio`, as VS Code does it.

## What I expected, and why

An error at the line, as for `uid:` or `doc:` without a value: "Expected a name, but the value ends here."

## What I saw

The process ends with the code 1:

```text
TypeError: Cannot read properties of undefined (reading 'replace')
    at slugOf (migql/out/src/model/snippet.js:12:36)
    at MigqlScopeComputation.collectExportedSymbols (migql/out/src/references/migql-scope-computation.js:16:22)
```

| What is in the file | |
|---|---|
| nothing, `m`, `migration`, `migration: 2` | the server lives |
| **`migration:`, `migration: `, `repair:`, `repair: `** | **the server ends** |

- **The editor's own completion does it.** In an empty file it offers `migration:` first, and the accepted text is `migration:`.
- **It stays dead.** A new server that opens the same file ends again. So does one that has another snippet open, if the file lies saved in `migrations/`: no snippet of the project has findings or completion then.
- **The commands end too.** With such a file in `migrations/`, `mig compile`, `mig test`, `mig make` and `mig release` say "an error of MIG-Ace itself. Please report it.", without the name of the file. Somebody with autosave gets that in a second terminal.

## How often

Always: typed and opened, each of the four texts.

## What I think the cause is

`slugOf` guards against a snippet without the entry (`nameEntry(snippet)?.name`), and here the entry is there and its `name` is not. Beside the one `?.`: one document that throws takes the whole server along. A guard around the work on one document would leave the others alone.

## The scenario as data

`node tests/field/editors/survives.mjs <a project>`. It tries 25 texts that somebody has in the editor while typing, each typed and opened; the other 21 are survived.

**Tried again on a3dfa99, 2027-01-01:** corrected (a326580). The server lives through all of the 25 texts of `tests/field/editors/survives.mjs`, and `migration:` and `repair:` get "The name of a snippet has the form YYYYMMDD-HHMM-slug".
