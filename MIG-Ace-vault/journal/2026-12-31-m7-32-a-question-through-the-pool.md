---
type: journal
date: 2026-12-31
---

# M7.32 A question through the pool of the application

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-13 to AC-16, with [M7.30](../specs/m7-30-a-migration-does-not-go-through-a-pooler.md)-AC-03, which the answer to question 173 set free. The note before this one: [The dry run after an archive](2026-12-31-m7-32-the-dry-run-after-an-archive.md). **AC-15 is built. AC-13, AC-14 and AC-16 are not built yet.** This note grows with them.

## AC-15 The runner and the library refuse a pooler

The sign of the [trial](2026-12-31-m7-30-a-migration-does-not-go-through-a-pooler.md): when a connection begins, the server tells the driver the number of the process that serves it, and a pooler answers that with a number of its own; the server says who really serves the session.

- **`DirectConnection`** in `clients/java` asks the driver what it was told and the server with `select pg_backend_pid()`, and ends with the error code `MA006` where the two differ. The runner has no dependency on the driver, so it finds `getBackendPID` by its name, on the connection of the driver that a pool of the application wraps. A driver that does not say gives no sign, and nothing is asked.
- **Before the first parameter of a run,** in `MigAce.exec`: behind a pooler in transaction mode even a parameter would stay in a session of the pool. So it holds for every way in which a script is sent: `migrateIfRequired()`, `migrateStart()`, `migrateFinish()`, the commands `migrate`, `start`, `finish`, and also `status` and every `--dry-run`, as AC-15 says. The command `check` and `MigAceCheck.verify()` set nothing and ask nothing of this.
- **A pooler in session mode** is safe, and the sign cannot tell the mode: `--pooler-in-session-mode` on every command with a connection and on the plain call, `poolerInSessionMode()` on `MigAce` and on the start of an application. `MigrationFailedException.throughAPooler()` tells a caller.
- **The pages:** *Which address a migration takes* has the message, says that a question through the pool can harm the application, and names what the sign does not find: Pgpool-II, which keeps a client in one session and counts as direct, and `psql`, which does not give a script the number it was told. *Upgrading from a command line* says it at `status`.

**"The chart gives `status` the direct address":** the chart runs no `status`; a host runs it by hand, with the address of the page. Nothing was changed in the chart. If the review meant a value or a command of the chart, that is to say.

**The spec names `verify`.** The runner has no command of that name: its commands are `init`, `config`, `status`, `start`, `finish`, `migrate` and `check`. The refusal sits where a script is sent, so a command that comes later and sends one has it.

Tests: `PoolerTest` (five), three in `MainCommandsTest`, two in `StartMigrationTest`; on a server with the real driver, the tests of the Java runner still see a direct connection as direct (33 pass).
