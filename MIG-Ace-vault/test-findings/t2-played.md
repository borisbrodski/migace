# T2 played — upgrades with the application stopped

`node -v`: v22.22.2 · PostgreSQL 17.12 · commit 31d2a01 (on top of b463c3b)

The runner of `build/staging/runner`, unpacked in /workspace/runner (outside the repository).
The releases of step A in /workspace/releases/bookshop. The seed of tests/field/ground/seed.mjs.

| Play | What | Result |
|---|---|---|
| 1 | Install on an empty database with migace-runner, with and without the permission to install | **Passed.** `migrate --install` installed 1.5.0 (19 steps, "Installed. Every snippet is recorded as included."); the second run said "The database is up to date: s1:b5bb…0b2". Without `--install` the run stopped with the message "the schema public … is empty … allow the install: the parameter install=yes", exit code 1, and no table was created (checked with pg_tables). The schema of the installed database equals the schema of a fresh install of the same release (305 lines of dump, identical after sorting). |
| 2 | Every release of step A to the next one, and the oldest to the newest in one jump, on the small variant | **Passed.** On the small variant, empty: 1.3.0 installed fresh (17 steps), upgraded with the 1.4.0 script (5 steps) — second run "up to date", schema equals a fresh 1.4.0 install (302 lines); upgraded with the 1.5.0 script (2 steps) — again up to date, equals a fresh 1.5.0 install (305 lines). The jump 1.3.0 → 1.5.0 in one run (7 steps) also ends up to date and equal to the fresh 1.5.0 install. |
| 3 | The same on the grown variant, with the time of each | **Passed.** Grown (100 000 customers, 250 000 orders, 1 000 000 order items, 200 000 reviews, 213 MB), seeded with seed.mjs seed 42. Step by step 1.3.0 → 1.4.0 → 1.5.0: three tries, 0.5 s, 0.8 s, 0.5 s for both upgrades together, each exit 0. One jump 1.3.0 → 1.5.0: three tries, 0.3 s each, 7 steps, exit 0. Every second run said "up to date"; every upgraded database equal to a fresh 1.5.0 install of the same release on the same grown seed (305 lines of schema identical; the six tables hold the same counts). Grown databases dropped after the play. |