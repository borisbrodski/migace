---
type: architecture
status: mixed
---

# Configuration

Settings are of two kinds. **[direction]**

| Kind | Answers | Examples |
|---|---|---|
| Project setting | *What* is proven. The same for every developer and for CI. | dialects, PostgreSQL version, folders, `upgrade-from`, `compatible-with`, ledger prefix |
| Machine setting | *How* the tool works on this computer. It never changes a result. | where PostgreSQL binaries are, proxy, LLM endpoint and key, colours |

Sources, strongest first: **[direction]**

1. Command-line option.
2. Environment variable `MIGACE_…`.
3. `migace.local.yaml` next to the project file, not committed.
4. `migace.yaml` in the project root, committed.
5. The user file `~/.config/migace/config.yaml`. It follows `XDG_CONFIG_HOME`. On Windows it is `%APPDATA%\migace\config.yaml`.
6. Built-in defaults.

Rules: **[direction]**

- A project setting is read from `migace.yaml` only. Finding one in any other source is an error. Two developers and CI must prove the same thing.
- A machine setting may come from any source. `migace.yaml` may set team defaults for machine settings, for example the LLM endpoint and model.
- Secrets are rejected in `migace.yaml`. A key comes from an environment variable or from the user file.
- `mig config` prints every effective setting and where it came from.
- A setting that the tool does not know is an error. So is a setting whose feature is not built yet. A setting that is accepted and ignored would let a user believe that it works.
- The schema of the database that is migrated is the project setting `postgresql.schema`, default `public`. The key `schema` names the folder of the schema files.
- The first settings are built with [M5.1](../specs/m5-1-mig-command-and-project-file.md): `dialects`, `postgresql.version`, `postgresql.schema`, `schema`, `migrations`, `baselines`, `ledger.prefix`, and the machine setting `color`.
- The LLM is reached with the machine settings `llm.endpoint`, `llm.model`, `llm.api-key` and `llm.timeout`, built with [M5.4](../specs/m5-4-llm-rows.md), and `llm.context-length` with [M6.3](../specs/m6-3-llm-test-data.md). Only the schema, its comments and descriptions of snippets are ever sent to it. `llm.endpoint: file:<path>` names a file of questions and answers instead of a server, for tests. `llm.api-key` in `migace.yaml` is an error.
- MIG-Ace downloads and needs no PostgreSQL: the tool works in PGlite in memory, see [Answers after M4.7](../decisions/answers-after-m4-7.md). `postgresql.version` names the version of production; MIG-Ace warns when PGlite has another one. A database outside the process (a pool of connections, or a connection that may create schemas) comes later as a setting. Caches, for example prepared baselines, are in `~/.cache/migace` (`XDG_CACHE_HOME`; `%LOCALAPPDATA%\migace\cache` on Windows). No cache is built yet.
- There is no settings file at run time. The production machine has no MIG-Ace tool. Run-time options (ignore patterns, `adopt`, maintenance mode) are arguments of the runner.
