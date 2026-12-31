# T8 played — walks that nobody wrote down

# Round of 31 December 2026

**Engine: rootless Podman 4.9.3, not Docker.** `tests/field/tree/walks.mjs` with fast-check 4.10.3, on the releases of [the tree of T7](t7-played.md).

## For the owner

- **220 walks with 2,510 steps found one new way to a defect and no lost value.** A walk installs a release and then does what chance says: `start`, `finish`, a full run, by the runner or by `psql`, of any release of the tree, also of one that does not fit; a session of a run is ended in the middle; an administrator adds things by hand; the applications of the releases that may run work in between. A model says after each step what must be true.
- **The defect:** the old script without phases says "up to date" also after a `start` that failed. It is part of [this finding](2026-12-31-old-script-without-phases-says-up-to-date-in-an-upgrade.md). The walks now know it and go around it.
- The search was tried against itself: told to forget that defect, it met it and made the walk smaller, down to two steps.
- **Next:** a program that is killed and a server that crashes inside a walk. Until now a walk only ends the session of a run; the rest is in the plays of T6.

| PostgreSQL | Seed | Walks | Steps | Product as of | Result |
|---|---|---|---|---|---|
| 18 | 2 | 40 | 413 | 0c224df | all hold |
| 15 | 11 | 60 | 706 | 0c224df | all hold |
| 16 | 2116 | 60 | 663 | c0b5d4a | all hold |
| 16 | 2216 | 60 | 728 | c0b5d4a | all hold |

Seed 2116 broke at its first try, with 0c224df: that was the new way to the defect above. The numbers are from after the model learned it.

## The properties

| | Where it was looked at | State |
|---|---|---|
| P1, P10 | after the upgrades of the walks and of T7 | hold |
| P2 | [the repaired parts](rounds/2026-12-31-1.md), after each of 56 | holds there; not asked in T7 |
| P3 | walks: a dry run and a start check change neither the schema nor the state in the meta table | holds; the rows were not compared, nor whether a dry run names just the parts that then run |
| P5 | walks (a session that ended), T6 (killed runs) | holds in what was played |
| P6 | T7, check 4 | holds |
| P7 | T7, small tables | holds there; T3 has the findings on locks and deadlocks |
| P8 | T7, check 3 | holds |
| P9 | walks change between runner and `psql`; the two ledgers were not laid side by side; the library was not played | open |
| P11 | T7 and walks, since M7.31 | holds, but for the script without phases |
| P12 | not played as such | open |
| P13 | T7 for refusals | findings: [a wrong cause](2026-12-31-next-release-before-finish-is-refused-with-a-wrong-cause.md), [what uses a column](2026-12-31-failed-part-does-not-say-what-uses-the-column.md) |
| P4, P14 | T6 and T7, check 6 | hold in what was played |

To play it again: `RELEASES=<tree>/releases RUNNER=<the staged runner> node tests/field/tree/walks.mjs --seed 2116 --walks 60 --steps 25 --postgresql 16`.
