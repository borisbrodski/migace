# T2 played — upgrades with the application stopped

`node -v`: v22.22.2 · PostgreSQL 17.12 · commit 31d2a01 (on top of b463c3b)

The runner of `build/staging/runner`, unpacked in /workspace/runner (outside the repository).
The releases of step A in /workspace/releases/bookshop. The seed of tests/field/ground/seed.mjs.

| Play | What | Result |
|---|---|---|
| 1 | Install on an empty database with migace-runner, with and without the permission to install | **Passed.** `migrate --install` installed 1.5.0 (19 steps, "Installed. Every snippet is recorded as included."); the second run said "The database is up to date: s1:b5bb…0b2". Without `--install` the run stopped with the message "the schema public … is empty … allow the install: the parameter install=yes", exit code 1, and no table was created (checked with pg_tables). The schema of the installed database equals the schema of a fresh install of the same release (305 lines of dump, identical after sorting). |