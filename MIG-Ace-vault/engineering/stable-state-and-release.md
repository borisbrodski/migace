---
type: engineering
status: direction
---

# Stable state and release

Two lists. The first is run before a state of `candidate` is called stable: at the end of a milestone, and before a review is asked for. The second is run before `main` is moved, which publishes the website and later the packages.

Both lists are a first version. **[direction]** A step that turns out to be missing is added here, not remembered.

## Why two lists

`npm test` is the fast stage: it needs no network, no database server and no Java. **[decided]** Everything that is slower or needs more is a command of its own, and these lists say when it is run. Since M7.20 a developer runs `npm run test:change` before a commit, a small set that the change picks, and the workflow runs both stages after the push; see [Coding rules](coding-rules.md).

## Stable state

Run on a clean working copy of `candidate` that is up to date.

### 1. Build and fast tests

| Step | Command | Passes when |
|---|---|---|
| Install from the lock file | `npm ci` | no error, the lock file is unchanged |
| Build | `npm run build` | no error |
| Lint | `npm run lint` | no finding |
| Fast tests | `npm test` | all pass |
| Slow tests | `npm run test:slow` | all pass |
| Generated files | `npm run test:generate` | `git status` shows no change |

### 2. Slow tests

| Step | Command | Passes when |
|---|---|---|
| Coverage | `npm run test:coverage`: both stages of the packages in one run | no limit is missed |
| Real PostgreSQL, newest version | `npm run test:server` | all pass; its first lines name the installation and the version |
| Real PostgreSQL, oldest supported version | the same with `MIGACE_POSTGRESQL_BINARIES` set to the folder of the other installation | all pass |
| Java | `npm run test:java` | tests and coverage limits pass |
| The samples | `npm run test:samples`: stages every artifact and runs the sample projects with them; on a computer whose PostgreSQL is older than 15 only the builds of the samples can pass. Needs the network | all pass |
| Gradle plugin | `npm run test:gradle`: builds the npm package, then `./gradlew check` in `clients/gradle/`; needs the network | unit tests, coverage limits and the builds with Gradle TestKit pass |

### 3. Do the tests notice mistakes?

| Step | Command | Passes when |
|---|---|---|
| Mutation testing, TypeScript | `npm run test:mutation:core`, `:migql`, `:postgresql` or `:cli`, for the packages that changed. Earlier results are used again; `-- --force` tests every mutant | every new survivor is removed by a test, or listed with its reason |
| Mutation testing, Java | `./gradlew pitest` in `clients/java/` | as above |
| Mutation testing, Gradle plugin | `./gradlew pitest` in `clients/gradle/`, when the plugin changed | the run passes its threshold; every new survivor is removed by a test, or is a call that only the functional tests reach |
| Breaking the script | `node tools/break-the-script.mjs`, when the SQL of the script changed. It breaks every rule of its list once, in a copy of the repository with the changes that are not committed; the working tree is never touched, so work and commits may go on while it runs. A new rule of the script gets a line in `tools/break-series/break-series.mjs` | a test of behaviour fails for each. A failure of a stored expected file does not count. The series ends with the list of the breaks that no test noticed |

| Deliberate breaks of new code | `node tools/break-series.mjs <file of breaks>`, for code whose tests were written after it. The series runs in a copy of the repository; its file of breaks is committed in `tools/break-series/breaks/` | every break is noticed, or a test is added that notices it |

A test that was added after the code it tests is proven once: the code is broken, and the test is seen to fail. A break is never made in the working copy; see [Coding rules](coding-rules.md).

### 4. Other systems

| Step | How | Passes when |
|---|---|---|
| Linux, Windows, macOS | push, then `gh run list` | the run for the last commit is green on all three |

### 5. The website

| Step | Command | Passes when |
|---|---|---|
| Build | `npm ci` and `npm run build` in `website/`, with the Node that `website/.tool-versions` pins for mise (22.23.4; Astro needs a newer one than the tool) | no error |
| Examples | part of `npm test` | every example of the website is accepted by the parser |

### 6. What is updated

- `specs/README.md` and `roadmap.md`: the state of every milestone.
- A note in `journal/`: what was found, what was measured, what deviates from a spec and why.
- `questions/open-questions.md`: every question that was not answered.
- The numbers on the website page `docs/quality.md` and in the README, when one of them changed.
- The status line of `CLAUDE.md`.
- No word of the local file `.private-words` is in any commit. The hook in `tools/git-hooks/` checks it; it must be installed.

### 7. Checked by the review

- Every acceptance criterion is named by a test, or the journal says how else it was checked.
- For a spec that changed an earlier rule: a test that uses the old rule and the new rule together.

## Release

Everything of "Stable state", and:

### 1. Tests

| Step | How |
|---|---|
| Oldest PostgreSQL on Linux | start the job by hand in the workflow; it must be green |
| Mutation testing, all packages, a full run | `npm run test:mutation:full`, not the short run that reuses earlier results: every package of `stryker.config.mjs`, `cli/` included, and the Java runner. It takes a day or two at one process and the lowest priority, in a worktree of the commit, so work goes on meanwhile; started again after a stop it goes on with the next chunk. The scores and every survivor are in `reports/mutation/full/summary.md`; the scores go to `docs/quality.md`. A note in `journal/` names the commit, the packages, the date, the scores and the time the run took, so that a later reader can tell what a score on the website covers |
| The lists of the functions of PostgreSQL | start the job `postgresql-functions` of the workflow by hand; it must be green. It writes the lists of 15 to 18 again from the packages of the PostgreSQL project and fails when the committed file differs |

### 2. What MIG-Ace depends on

| Step | How |
|---|---|
| Known weaknesses | `npm audit`, and the same for the Java build. Every finding is corrected or written down with its reason |
| Signatures of the registry | `npm audit signatures` |
| New dependencies since the last release | each is looked at: who publishes it, whether it runs a script at installation, its licence. Binaries come only from official sources, see [the decision](../decisions/answers-after-m4-3.md) |
| Licences | every dependency that is shipped fits the Apache License 2.0; `NOTICE` is up to date |

### 3. Promises that a release must keep

| Promise | Check |
|---|---|
| A snippet keeps its meaning | the expected SQL of the catalogue changed only where a decision says so |
| A checksum never changes | the committed list of checksums has new lines only |
| The npm package | `npm run test:package`: builds `dist/migace-<version>.tgz`, installs it into an empty folder outside the repository and runs the commands there through `npx mig`. It needs the network for the dependencies of the package. The workflow runs it on the three systems, tries `npm publish --dry-run`, and uses the package in a job that removes the files of the repository first |
| One version | `version.txt` holds it. `node tools/version.mjs <version>` writes it into the packages of the workspace and the lock; the Java build reads the file. A test of `tools/` fails when a `package.json` names another version |
| The fingerprint of an unchanged project | `tools/fingerprint/bookshop-fingerprint.test.ts` compares the fingerprint of the bookshop with the committed file `tools/fingerprint/bookshop-migration-script-pg.json`. It fails when a change of MIG-Ace changes the script. If the change is meant: write the file again with `GENERATOR_TEST=generate npx vitest run --config tools/vitest.config.ts fingerprint`, commit it, and say in the release notes of MIG-Ace that the script of an unchanged project changes, so that an application starts only after the new script ran once. The expected scripts and the release files of the bookshop are written again in the same commit |
| An older ledger still works | the format number of the ledger changed only together with the code that upgrades it |
| An older runner still works, or refuses clearly | the version of the client contract changed only with a new case that shows the refusal |

### 4. The website

- Its text describes what the tool does. Names that are still provisional are marked or removed.
- The banner about early development is right for this release.

### 5. Publishing

1. The project owner says that the release is published.
2. `main` is moved forward to `candidate` without a merge commit, and pushed.
3. The workflow of the website ends without error. The site is opened and looked at.
4. The job that runs at night is listed in the workflow page; it starts only from the file on `main`.
5. A note in `journal/` says what was released.

### 6. A release of MIG-Ace itself

The steps above publish the website and the state of `candidate`. A release of the artifacts, from 0.1.0 on, has these steps more ([M9.4](../specs/m9-4-staging-and-sample-projects.md)). **[direction]**; the publishing itself is the owner's.

| Step | How | Who |
|---|---|---|
| The version | `node tools/version.mjs <version>` writes the version without `-dev` into `version.txt` and every place that repeats it. A test compares the places | session |
| Staging | `npm run stage` builds every artifact into `build/staging/`: the npm package in `npm/`, and in `maven/` the start check, the runner, the Gradle plugin and its marker, each with sources, Javadoc, POM and checksums. It ends with the list of what a public release still lacks | session |
| The samples | `npm run test:samples`: the samples in `samples/` use the staged artifacts by coordinates and version. The job `samples` of the workflow does the same on the three systems | session, then the workflow |
| What the staging lacks | The list of `npm run stage` must be empty but for what the owner gives at publishing: the signatures. The `<developers>` of the POMs are the owner's to decide and to write into `clients/java/build.gradle` and `clients/gradle/build.gradle.kts` | owner |
| npm | `npm publish` of `dist/migace-<version>.tgz`, with the one-time code of the account. The name `migace` is reserved, see [Reserving names](reserving-names.md) | owner |
| Maven Central | The files of `build/staging/maven/`, signed, are uploaded for the namespace `org.openbrod`. The namespace must be verified once in the account of the owner at the Central Portal, and the public part of the signing key must be on a key server | owner |
| The Gradle plugin | It is taken from Maven Central by `pluginManagement { repositories { mavenCentral() } }`. The plugin portal of Gradle is not used by the first versions | - |
| The tag | `git tag v<version>` on the commit that was published, pushed | owner or session |
| After the release | `node tools/version.mjs <next version>-dev`; the samples lose the lines for the staging folder in their settings; the website loses its banner (M9.5) | session |

A list of changes is added to this list with the second release.
