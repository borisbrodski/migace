---
type: spec
status: done
milestone: M7.2
---

# M7.2 Baselines and upgrade paths from the git history

## Goal

Two commands use the project as it was at a git revision: its snippets in the text of that time, and its `schema/` of that time.

- `mig baseline <name> --at <revision>` moves the baseline: it migrates the old baseline with the script of that revision, proves the result against the `schema/` of that revision, and saves the dump.
- `mig test --path <revision>,<revision>,…` replays one concrete upgrade path, step by step, and ends at the working tree. It is the tool for a migration problem that shows only on one path, for example after a part was changed twice.

## Non-goals

- The chains of the [upgrade-path simulation](../testing/upgrade-path-simulation.md) that a build chooses by itself. A path is given by hand here.
- Phases `start` and `finish`.
- A baseline for every release. A project keeps a single baseline **[decided]**.
- Running these commands in a pipeline. A pipeline runs `mig test` without `--path` and needs no history.
- Fetching from a remote. The commands use what the local repository has.

## Builds on

- [Answers after M6.4](../decisions/answers-after-m6-4.md): a single baseline at the oldest version in production, moved by hand; the project as it was at a revision; views, functions and triggers stay in a baseline; `--at` and `--path`. **[decided]**
- [M5.2](m5-2-proof-loop.md) and [M5.3](m5-3-test-data.md): the proof loop, test data, `mig baseline`.
- [M7.1](m7-1-release-files.md): release files. This spec does not need them; a revision is named directly.
- [Execution and ledger](../architecture/execution-and-ledger.md): a checksum rule never changes, so the tool of today gives a snippet of an older revision the checksum that its release recorded.

## Choices of this spec

Each is **[direction]**. Names of options are provisional.

1. **A revision is read without touching the working tree.** The files of the project folder at the revision are taken out of git into a temporary folder (`git archive` or `git show`), and removed afterwards. No checkout, no stash, no change of `HEAD` or of the index.
2. **The tool of today reads the project of then.** A project of an older revision that today's MIG-Ace does not accept is an error that names the revision. Keeping old projects readable is a duty of MIG-Ace from its first release on.
3. **Models are compared, not stored fingerprints.** Every comparison of this spec reads both databases in the same process with the same PostgreSQL and compares the models. A fingerprint written down by another version of PostgreSQL or of MIG-Ace is never trusted, see the decision.
4. **`mig baseline --at` replaces the single baseline.** The new folder is written, the old one is removed, and the report says so. `--keep` keeps the old one. Both are in git anyway.
5. **No LLM in `--at`.** The rows come from the old baseline and from the test data of the snippets that run.

## Acceptance criteria

### A project at a revision

- **M7.2-AC-01** A revision is anything that `git rev-parse` resolves to a commit: a tag, a branch, a commit id. One that does not resolve ends the command with exit code 2; the message names it, and says that a shallow clone may lack it when the repository is shallow.
- **M7.2-AC-02** A project folder that is not inside a git repository, and a computer without `git`, end with exit code 2 and say what is missing.
- **M7.2-AC-03** The files are read as in choice 1. A test compares `git status --porcelain`, `HEAD` and the working tree before and after, also when the command fails and when it is interrupted.
- **M7.2-AC-04** The project at the revision is read with its own `migace.yaml`, its own `migrations` and `schema` folders. A revision at which the project file does not exist is an error with exit code 2.
- **M7.2-AC-05** A finding of a snippet at a revision is printed with the revision in front of the file: `1.2.0:migrations/…:12:5: error: …`. An error ends the command with exit code 1.
- **M7.2-AC-06** The guard of released snippets (M7.1) is not applied to a project at a revision: it is history.
- **M7.2-AC-07** The baselines are always those of the working tree, never those of a revision.

### `mig baseline <name> --at <revision>`

- **M7.2-AC-08** It loads the baseline of the working tree. With more than one baseline, `--from <baseline>` is needed; without it the command ends with exit code 2 and lists them.
- **M7.2-AC-09** It builds the expected schema A from the `schema/` of the revision, runs the script of the revision on the loaded baseline, with the test data of the snippets that are new for it, as `mig test` does, and brings views, functions, procedures and triggers to the state of the revision.
- **M7.2-AC-10** A snippet that the ledger of the baseline has and the project at the revision lacks means that the baseline is newer than the revision. The command ends with exit code 1 and names the snippet.
- **M7.2-AC-11** The result is compared with A as models. With a difference, or with a part that fails, the command ends with exit code 1 and the report of `mig test`; nothing is written and the old baseline stays.
- **M7.2-AC-12** Without a difference it writes `baselines/<name>/<name>.sql` as `mig baseline` does, and removes the old baseline folder unless `--keep` is given. A name that exists is an error unless `--replace` is given.
- **M7.2-AC-13** The ledger in the dump records every part with the checksum of its text at the revision. A test changes a released part after the revision, with `changed:`, makes the baseline at the revision, and finds the old checksum in its ledger.
- **M7.2-AC-14** The dump has the views, functions and triggers of the revision.
- **M7.2-AC-15** After the command, `mig test` in the working tree passes from the new baseline, and applies exactly the snippets that came after the revision.
- **M7.2-AC-16** The report names the old baseline, the revision with its commit id, the snippets that ran, the number of rows per table, and the files written and removed.
- **M7.2-AC-17** `mig baseline <name>` without `--at` works as before.

### `mig test --path`

- **M7.2-AC-18** `mig test --path a,b,c` loads the baseline (`--from` as above), then for each revision in the given order runs the script of the project at that revision, with its test data, and compares the result with the `schema/` of that revision. After the last revision it runs the script of the working tree and compares with the `schema/` of the working tree, then runs it a second time, which must do nothing.
- **M7.2-AC-19** The report has one line per step with the revision and its commit id. The first step that fails ends the path; the report says at which step, with the details of `mig test`. The exit code is 1.
- **M7.2-AC-20** A step whose project lacks a snippet that the database has run fails as in M7.2-AC-10. So a path that goes back in history is refused with a clear message.
- **M7.2-AC-21** `--path` with one revision works. The install on an empty database is not part of a path.
- **M7.2-AC-22** `--path` and `--dump` together write the database after every step: `<step number>-<revision>.sql`, with `/` in a revision replaced.
- **M7.2-AC-23** The story of the page Fixing mistakes as a path. A test repository has three tags: at the first a data part with a mistake, at the second the part corrected with `changed:` and a repair part with `when: ran …`, at the third one more snippet. `mig test --path` over the three tags passes and shows that the repair part ran; `mig test` without a path, from the same baseline, shows that it did not run. Both databases end equal to `schema/`.

### Tests

- **M7.2-AC-24** The tests build their git repositories in temporary folders from the bookshop, with their own user name and without the settings of the developer's git. They belong to the slow stage. No test uses the history of the MIG-Ace repository itself.
- **M7.2-AC-25** The workflow runs them on Linux, Windows and macOS.
- **M7.2-AC-26** The pages Commands, The proof loop and Fixing mistakes describe both options; the status page says what is built. The README of the bookshop says how its baseline would be moved.

## Open points

- A path by release names, found through the tags or the release files, instead of revisions.
- The same model from every supported version of PostgreSQL: a check to repeat for each new major version, see [After the prototype](../after-the-prototype.md).
