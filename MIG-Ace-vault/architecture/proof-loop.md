---
type: architecture
status: mixed
---

# The proof loop

The proof loop is the central test. **[decided]**

1. Build the desired state in scratch schema A from `schema/`.
2. Load a baseline, an older state with data and its ledger, into scratch schema B.
3. Run the compiled migration script on B, with test data inserted around each snippet.
4. Compare the meta-models of A and B. Any difference in the logical tier fails the build.
5. Run the script a second time. It must do nothing.
6. Run the script on an empty database. The result of this installation must also equal A. **[direction]**

Details:

- **Baselines:** each supported release is a baseline. A baseline carries its ledger, so the loop applies exactly what that release is missing. **[direction]**
- **Form of a baseline:** a dump of a database state, **always with its ledger**, in a folder `baselines/<name>/`. Its SQL files are loaded into PGlite in the order of their names, so they hold `insert` statements, not `COPY … FROM stdin`. A baseline without a ledger is an error. **[decided]** that a baseline has its ledger, see [Answers after M4.7](../decisions/answers-after-m4-7.md); the folder is **[direction]**, built with [M5.2](../specs/m5-2-proof-loop.md).
- **A single baseline for now**, at the oldest version in production, moved by hand with `mig baseline`. Several baselines stay possible. **[decided]**, see [Answers after M6.4](../decisions/answers-after-m6-4.md).
- **A baseline is a settled state.** It does not lie in the middle of a series of corrections; it is one or two years back, when the problems are solved. **[decided]**, [Answers after M6.4](../decisions/answers-after-m6-4.md), 96. `mig baseline --at` and `mig archive` look for signs that it is not, and stop until the author confirms with `--accept-unsettled`. The signs are **[direction]**, [M7.5](../specs/m7-5-corrections.md): a part that the baseline skipped because its `when` was false, other than a condition `ran …`; a snippet after the baseline that asks with `ran …` about a part that the baseline has run; a snippet of the baseline that a release changes which the baseline has not reached; a part that failed or is not finished in the ledger. A baseline has reached a release when it has run every snippet that is new in it; a release without a new snippet is reached when a release that builds on it is reached. The code is `migql/src/settled.ts`.
- **A baseline stands at a release.** **[decided]**, [Answers after M6.4](../decisions/answers-after-m6-4.md), 98. In a project that has release files, `mig baseline <name> --at <revision>` stops when the project at the revision has no release file, or has a snippet that no release file of the revision lists; `--accept-unsettled` does not pass this. The report names the release, and sign 3 takes the release files of the revision as the releases that the baseline has reached. `mig archive` leaves a snippet that no release lists where it is. A project without release files has none of these rules. **[direction]**, [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md).
- **A baseline moves to a release from the release files.** `mig baseline <name> --release <release>` migrates the baseline that exists with the snippets as the releases shipped them, with their test data, and gives it the views, functions, procedures and triggers of the release. No git is asked. A release file keeps no tables, so the tables of the new baseline are not compared with anything; the proof of the working tree starts from it afterwards. The checks for a settled state hold. `--at <revision>` stays as the way that reads git. **[decided]** that the release files are the source, [Answers after M7.5](../decisions/answers-after-m7-5.md); the option is **[direction]**, [M7.11](../specs/m7-11-releases-keep-what-they-shipped.md). `mig test --path` takes a release in the same way; a name that is no release is a git revision.
- **The proof starts at the newest release too.** **[direction]**, [M7.15](../specs/m7-15-corrections.md). A baseline can be older than a view or a procedure that a database of today has, so the proof from it never meets that object. After the upgrade from every baseline, `mig test` makes one more for each baseline that passed: the baseline is brought to the newest release with the snippets and objects of the release files, the script of the working tree runs there, and the result is compared with `schema/` (label `at <release>` in the report). Two release lines give two newest releases. A release from which a walk of a rolling upgrade starts is proven by that walk and is left out here. A release file of the form before lacks what is needed; then a note says that the upgrade is not proven. The same note comes when the release cannot be reached from the baseline, because it shipped a part that fails on the rows there: a failure would block the proof of the repair (M7.13, question 137).
- **The first baseline** is made by MIG-Ace, provisionally `mig baseline`: install the schema of now with its ledger, give every table generated test rows, dump. **[decided]**, built with [M5.3](../specs/m5-3-test-data.md).
- **One database per role:** the expected schema, every baseline and the install each get a database of their own. Each is a PGlite instance in memory; for the prototype there is no other kind. All use the schema of the project, so a dump needs no renaming. **[decided]** for PGlite, see [Answers after M4.7](../decisions/answers-after-m4-7.md).
- **Test data:** the script is not changed for the proof. The loop sends it statement by statement and inserts the rows of a snippet between the statements of two snippets. **[direction]**, built with [M5.3](../specs/m5-3-test-data.md).
- **A project with snippets and without a baseline fails the proof.** Its migrations are not proven. **[direction]**
- **Upgrade paths:** paths that produce the same snippet sequence are tested once. Only out-of-order snippets (hotfixes) create additional sequences. Baselines can be synthesised from a release tag instead of stored as dumps. **[direction]**
- **Lost-hotfix check:** a release fails if a snippet from an older supported release is missing and not archived. **[direction]**
- **Scratch database:** the build must work on locked-down Windows machines without container support and inside containers that cannot start further containers. **[decided]** The scratch database is a provider interface. **[direction]**

| Provider | Use |
|---|---|
| Real PostgreSQL binaries started as a child process | default for the proof loop; same major version as production |
| PGlite (PostgreSQL compiled to WebAssembly) | editor meta-model and snippet generation **[decided]**; optional fast checks |
| Schema pair on a shared server | builds that cannot start processes |
| Testcontainers | optional convenience for other users |

## Upgrade paths

Which sequences of snippets the build has to run, including release lines and the `start` and `finish` phases, is described in [Upgrade-path simulation](../testing/upgrade-path-simulation.md).
