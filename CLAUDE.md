# MIG-Ace

A schema migration framework for PostgreSQL and Hibernate. It writes migrations from the difference between the schema the application expects and an older database, and proves them on a database with data.

**Status: first code.** The workspace, the MigQL parser with its checks and actions, the schema model with its PostgreSQL reader, the PostgreSQL generation, and the plan with the migration script and its ledger exist (M0 to M4.1). The script is proven on PGlite and on real PostgreSQL servers (M4.2). The client contract and the Java runner exist (M4.3). M4.4 corrected the findings of the review: a run uses its own schema only, gives its session back as it was, records every try, and the tests use the PostgreSQL that is installed. M4.5 lets a part and a snippet be renamed with `former-names`. M4.6 installs a new database from `schema/` and brings views, functions, procedures and triggers up to date after the snippets. M4.7 adds `expect-rows` and `batch` for data parts. M4.8 builds the answers of the owner to the review of M4.4 to M4.7: a part calls only the functions that come with PostgreSQL, the part API asks questions about the schema, `expect-rows` takes named bounds, and the break series works in a copy of the repository. M5.1 brings the command `mig` in `cli/` with `mig compile` and `mig config`, the project file `migace.yaml`, and the databases of a command as PGlite in memory. M5.2 adds `mig test`, the proof loop, with the bookshop's baseline 1.0.0 as a dump. M5.3 adds test data to the proof, the coverage rule and `mig baseline`. M5.4 lets an LLM add realistic rows to a new baseline. M5.5 corrects the findings of the review of M4.8 to M5.4: native parts leave views, functions and triggers to `schema/`, materialized views are in the model, and the proof names the objects it does not compare. M5.6 gives parts a `doc`, shows the descriptions as comments in the script and in the notice of a failed part, and gives every construct a text for administrators. M6.1 adds `mig make`: snippets written from the comparison, with questions in a terminal or `todo` without one, checked after writing. M6.2 lets an LLM group, name and describe the snippets and parts, from facts without values. A review on 17 December proved `mig make` on real schemas with a round-trip test and corrected many kinds of change; a new kind of change gets a case in `cli/test/make/round-trip.slow.test.ts` first. M6.3 gives the test data of generated snippets realistic values from an LLM, tried in a database before they are written, and builds the context of every question to the LLM in one place. M6.4 builds the owner's answers to the review: `current_date` and `current_timestamp` in MigQL, test rows that pass a check constraint, and tables whose foreign keys form a ring. M6.5 corrects the findings of the review of M5.5 to M6.4: lists of built-in functions for PostgreSQL 15 to 18, a fast and a slow stage of tests, a tool for deliberate breaks in a copy, and a short `doc` of generated parts, to which the script adds the text for administrators; its full mutation run with the command package is still to do. M7.1 adds `mig release` with `--dry-run`, the release files in `releases/`, and the guard of released snippets with `changed: <reason>`: a warning while the author works, an error in `mig test` and `mig release`. M7.2 reads the project as it was at a git revision: `mig baseline <name> --at <revision>` moves the baseline, and `mig test --path` replays one upgrade path. M7.3 adds `mig archive`: the snippets that the baseline records as run move to `archive/<year>/`, are still read, and are no longer in the script. M7.4 makes the fingerprint the digest of the migration script: the script carries it in the line `-- @migace fingerprint s1:<hex>`, `mig compile` builds no database and writes it into a JSON file next to the script, `mig release` writes it into the release file, and a committed value of the bookshop in `tools/fingerprint/` fails a test when a change of MIG-Ace changes the script. M7.5 corrects the findings of the review of M6.5 to M7.3: a released snippet whose file is gone stops every command that builds the script, `mig baseline --at` and `mig archive` stop when the baseline is not at a settled state unless `--accept-unsettled` is given, functions of MigQL have aliases with the checksum of the main name, a release file names the slug behind every `uid`, and every test calls git through `tools/testing/git.ts`. M7.6 puts the fingerprint of the script into the row of every run (ledger format 4) and gives the runners the first check: with the fingerprint file next to the script, a runner asks the database with the query behind `-- @migace stored-fingerprint` and sends nothing to a database that holds the fingerprint of the script. M7.7 records the name of a snippet in the release file and reports a released snippet with another name like an edit, takes the alias rule out of the checksum again (an alias counts as written and generates the nearest function of the database), lets `mig make` write the spelling of a function that the project uses most, and lets a baseline stand only at a release. M9.1 builds the npm package `migace` (`npm run package`, `dist/migace-<version>.tgz`): the packages of the workspace, now `@openbrod/migace-…`, and their libraries are bundled into it, PGlite and PostgreSQL's parser stay dependencies with exact versions and a lock; `version.txt` holds the one version; `mig --version` loads nothing but the start, and a command that starts no database does not load the database engine. M9.3 builds the Gradle plugin in `clients/gradle/`, in Kotlin: it installs the npm package and runs its commands as tasks, `check` proves the migrations with `migTest`, and the JAR carries the script and its fingerprint file in `META-INF/migace/`; `mig test` got `--output` for it. M9.2 adds the check at the start of a Java application: the script writes the state of its run into the meta table under the key `run`, the fingerprint file names the prefix of the ledger (format 2), `MigAceCheck.forSchema(dataSource, "public").verify()` is the small artifact `migace-check`, and `MigAce.forSchema(…).migrateIfRequired()` of the runner migrates and verifies; the JAR of the runner holds the check too. M9.4 adds the staging folder (`npm run stage`, `build/staging/`) and the samples in `samples/`, which use the staged artifacts by coordinates and version: a Spring Boot application whose desired schema Hibernate writes, and a plain Java one; `npm run test:samples` builds them and starts them on a real PostgreSQL. M7.8 adds the phases of a rolling upgrade for a project with `ha.enabled`: `phase: finish` on a part, the run parameter `phase` (`--phase`, `migrateStart()`, `migrateFinish()`), the state of an upgrade in the meta table under the keys `phase` and `phase-run`, the rules of `start` and `finish`, and a statement with the attribute `veto` with which the caller of a runner can take the mark of `finish` back (script format 2); the script of a project without `ha.enabled` is byte for byte what it was. M7.9 adds the proof of rolling upgrades: the HA baseline (`ha.baseline`, `mig ha-baseline`), `ha-relevant` and the digests of views and functions in the release files (`mig release --ha-relevant`), the compatible list of the script from the release files, and in `mig test` one walk for every release that can be running: the phase `start` with the comparison `old <= now` after every part (`stillWorks` in `core/`), then the phase `finish` and the comparison with `schema/`; and the settings `ha.triggers.*` for the triggers of `schema/`. Its corrections: the start check sets no savepoint and asks the catalog before it reads the meta table, and the Gradle plugin takes `nodeChecksum`, which a mirror with another version of Node needs. M7.10 brings rolling upgrades into a cluster, as far as no cluster is needed: the setting `name` names the setup, an application in a pod proves its marks (`MIGACE_SETUP`, `MIGACE_FINGERPRINT`), the Java runner asks the API of Kubernetes before `finish` goes on (`ClusterCheck`, `--namespaces`, `--no-cluster-check`, `--strict-setup`), and `clients/kubernetes/` has the Helm library chart, an example and the same as plain YAML (`node tools/kubernetes/render.mjs` writes it again); its tests on a real cluster are `tests/cluster/`: `npm run test:cluster:docker` builds a Kubernetes in Docker (k3s as one container), runs them and removes everything again; `npm run test:cluster` runs them on the cluster of `KUBECONFIG`. M7.11 lets a release file keep what the release shipped (format 2): the checksums under `checksums`, the views, functions, procedures and triggers of `schema/` under `objects`, and the snippets themselves as the entries of the list `snippets`; the checksums guard the copies, the guard shows what changed in an edited part, the walks of the proof build the state of a release from the release files, `mig test --path` and `mig baseline --release` do the same without git, and `mig release <version> --at <revision>` completes a release file of the form before; the bookshop's release files are written again by `GENERATOR_TEST=generate` in `cli/test/release-bookshop.test.ts`. Everything else is design. The website in `website/` describes MIG-Ace as if it were finished.

## Where things are

- `MIG-Ace-vault/home.md`: start page of the specs and internal documentation (an Obsidian vault).
- `MIG-Ace-vault/how-to-use-this-vault.md`: status markers and writing rules. Read it before changing the vault.
- `MIG-Ace-vault/architecture/repository-layout.md`: what each top-level folder is for.
- `MIG-Ace-vault/roadmap.md` and `MIG-Ace-vault/specs/`: what to build next. `specs/README.md` says how far each milestone is.
- `MIG-Ace-vault/journal/`: what was found while building. Read the newest note before you continue a milestone.
- `MIG-Ace-vault/engineering/stable-state-and-release.md`: what to run and what to update before you call a state stable, and before a release.

Read only the notes a task needs. Do not load the whole vault.

## Rules

- **Branches.** `main` is the current release. Work on `candidate`, or on a feature branch if one exists for the task. Push directly. No pull requests.
- **The vault is the reference.** `[decided]` changes only with a new decision by the project owner. `[direction]` is the working assumption. `[open]` means: ask, do not guess.
- **Do not propose a rejected alternative again** without a new argument. They are listed in `MIG-Ace-vault/decisions/`.
- **Write down what you find.** New questions go to `MIG-Ace-vault/questions/open-questions.md`, findings to `MIG-Ace-vault/journal/`. Nothing that matters stays only in a chat.
- **Examples use the bookshop only.** Never add names, code, data or examples from any real or private project.
- **Portable examples and tests.** While the prototype is written, prefer what most SQL databases have. Use a feature of PostgreSQL alone only where it is the point of the test. The bookshop uses no extension. See `MIG-Ace-vault/decisions/answers-after-m4-6.md`.
- **Dependencies.** `core/` imports nothing from `databases/` or `migql/generators/`.
- **Two stages of tests.** `npm test` is the fast stage: run it in every TDD cycle and before every commit. `npm run test:slow` is the slow stage: run it before every push, and always after a change of `cli/src/make/`, of the schema model, of the reader or of the generators. A slow test file is named `*.slow.test.ts`.
- **Deliberate breaks run in a copy.** A series of deliberate breaks runs in a copy of the repository, with `node tools/break-series.mjs`, never in the working copy. A session ends with a clean `git status`, or says in its last note what is not committed and why.
- **Git in tests.** A test calls git only through `tools/testing/git.ts`, which runs it without the settings of the system and of the user. A test of `tools/` fails otherwise.
- **Tests.** No test may need Docker, except the tests with a cluster (`npm run test:cluster`), which run on the hardware of a developer and not in the workflow. The workflow runs everything on Linux, Windows and macOS; check it after a push with `gh run list`. See `MIG-Ace-vault/testing/test-concept.md`.
- **MigQL.** The language of snippets is called MigQL. Its code is in `migql/`, its notes in `MIG-Ace-vault/migql/`, its files end in `.migql.yaml`.
- **Langium.** MigQL is built and tested with `langium-tools`. Read `MIG-Ace-vault/migql/langium-tools.md` first.
- **Invented names.** Command names, option names and setting names on the website are provisional unless the vault marks them `[decided]`.

## Strict test-driven development

For every coding task that is not user-interface work, work in small cycles:

1. Add one unit test for the next feature or the next small step.
2. Run it and see it fail.
3. Add the implementation: only what the test requires, nothing more.
4. Refactor: clean code and tests, no comments about the history of the change, everything well structured.

This holds for every language, Java included. Coverage limits are enforced (`npm run test:coverage`, `./gradlew check`); when a number on the website page `docs/quality.md` or in the README changes, update both.

Details: `MIG-Ace-vault/engineering/coding-rules.md`.

## Commands

Tool, from the repository root (Node 22.22.2 or newer, no Docker). The versions of Node and the JDK are pinned for mise in `.tool-versions`, and `website/.tool-versions` pins the Node of the website; the workflows read the same files:

```sh
mise install           # the pinned Node 22.22.2 and Temurin 21
npm install
npm run build          # Langium generation and tsc for every package
npm run lint
npm test               # the fast stage: all packages, the tests in tools/, and the acceptance tests in tests/acceptance/ (they build first); no database server, no JDK, no network
npm run test:slow      # the slow stage: the files *.slow.test.ts, the round trips of mig make and whole commands on the bookshop
npm run test:all       # both stages
npm run test:java      # the Java runner in clients/java, with Gradle
npm run test:gradle    # builds the npm package, then the Gradle plugin in clients/gradle: unit tests, coverage limits, and builds with Gradle TestKit; needs the network
npm run test:coverage  # both stages of the packages in one run; fails below the limits in vitest.coverage.config.ts
npm run package        # builds the workspace, then the npm package dist/migace-<version>.tgz
npm run test:package   # builds the package, installs it into an empty folder outside the repository, runs it through npx mig; needs the network
npm run stage          # builds every artifact into build/staging/ (npm package, Maven artifacts) and lists what a public release still lacks; needs a JDK
npm run test:samples   # stages, then builds the samples in samples/ with the staged artifacts and starts them on the PostgreSQL installed here (15 or newer); needs the network
npm run test:cluster:docker   # by hand: builds a Kubernetes in Docker, runs the tests on a cluster there and removes everything again; needs Docker, kubectl, helm, about 3 GB of memory and ten minutes
KUBECONFIG=<file> npm run test:cluster   # the same tests on a cluster of your own: installs the sample with the chart of clients/kubernetes and upgrades it; needs kubectl, helm, docker and the network; stops without KUBECONFIG
node tools/version.mjs <version>   # sets the version everywhere; without an argument it prints version.txt
npm run test:server    # builds, then the tests on a real PostgreSQL that the tests start themselves, from the PostgreSQL installed here (15 or newer; MIGACE_POSTGRESQL_BINARIES names another)
npm run test:generate  # rewrite the expected SQL in migql/constructs/*/generated, then review the diff
npm run test:mutation:full  # for a release: full mutation runs of every package and the Java runner, in chunks, one process at the lowest priority; started again, it goes on where it stopped
node tools/break-series.mjs <file of breaks>   # deliberate breaks, one at a time, in a copy of the repository; a test command that does not end is stopped after 15 minutes (--limit <minutes>); the files are in tools/break-series/breaks/
npm run test:llm       # by hand: the questions of mig baseline against a real LLM; needs MIGACE_LLM_ENDPOINT and MIGACE_LLM_MODEL
```

In `clients/java/`: `./gradlew build`. In `clients/gradle/`: `./gradlew test` for the unit tests in a TDD cycle, `./gradlew check` for everything, `./gradlew pitest` for mutation testing. In `migql/`: `npm run langium:generate` after a grammar change, `npx vitest run test/<folder>` for one group of tests.

Website:

```sh
cd website
npm install
npm run dev      # local preview
npm run build    # static site in website/dist
```
