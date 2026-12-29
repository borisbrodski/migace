# MIG-Ace

Provable schema migrations for PostgreSQL & Hibernate.

> Early development. Nothing is released yet.

MIG-Ace migrates a database that already contains data and then proves the result is identical to the schema your application expects (generated from the Hibernate model). Every snippet is logged part by part and can be re-run safely.

- **Website:** https://migace.openbrod.org
- **Design:** the Obsidian vault [`MIG-Ace-vault/`](MIG-Ace-vault/home.md) holds the specs and internal documentation: what is decided, what is the working direction and what is still open.
- **Layout:** [repository layout](MIG-Ace-vault/architecture/repository-layout.md).

## Branches

`main` is the current release. Work happens on `candidate`. Changes are pushed directly, without pull requests.

## Setting up a clone

```sh
git checkout candidate
git config core.hooksPath tools/git-hooks
```

The hook blocks a commit that contains a word from the file `.private-words` in the root of the clone. Create that file yourself, with one word or phrase per line. It is not in git.

## Development

The tool is a workspace of npm packages. It needs Node 22.22.2 or newer (see `engines` in `package.json`) and no Docker. The Java runner and the Gradle plugin need a JDK 21.

The versions are pinned for [mise](https://mise.jdx.dev) in `.tool-versions`: Node 22.22.2, the lowest that the tool supports, and Temurin 21. The website needs a newer Node for Astro; `website/.tool-versions` pins 22.23.4. The workflows read the same files.

```sh
mise install           # the pinned Node and JDK
npm install            # installs every package; fails on an unsupported Node version
npm run build          # generates the Langium parser and compiles every package
npm run lint           # ESLint, including the rule that keeps core/ free of database code
npm run test:change    # before a commit: the lint and the small set of tests that the change picks
npm test               # the fast stage of the tests; needs no database server, no JDK and no network
npm run test:slow      # the slow stage: the round trips of mig make and whole commands on the bookshop
npm run test:java      # the tests of the Java runner, with Gradle; needs a JDK
npm run test:gradle    # builds the npm package, then the tests of the Gradle plugin; needs a JDK and the network
npm run stage          # every artifact in build/staging/, as a stranger would get it, and what a public release still lacks
npm run test:samples   # stages, then builds and starts the sample projects in samples/ with the staged artifacts
npm run test:server    # the tests on a real PostgreSQL that is installed on this computer; no Docker
npm run test:generate  # rewrites the expected SQL in migql/constructs/*/generated; review the diff
```

### Tests, coverage and proof

| | Measured on 2026-12-18; mutation scores from 2026-12-08 | Enforced |
|---|---|---|
| Tests, TypeScript | 3,037 | all pass |
| Tests, Java runner and start check | 224 | all pass |
| Tests on a real PostgreSQL (15 and 18) | 66 | all pass |
| TypeScript: lines / branches / functions | 99.2 % / 95.4 % / 99.4 % | 99 % / 94 % / 99 % |
| Java runner: lines / branches | 96 % / 95 % | 95 % / 94 % |
| Mutation score, Java runner | 98 % | reported |
| Tests, Gradle plugin | 88 unit tests, 20 builds with Gradle TestKit | all pass |
| Gradle plugin: lines / branches | 98 % / 95 % | 98 % / 94 % |
| Mutation score, Gradle plugin | 89 % | 85 % |
| Mutation score, `core/` | 95 % | reported |
| Mutation score, `databases/postgresql/` | 93 % | reported |
| Mutation score, `migql/` | 87 % | reported |

Since Vitest 5 the branches are counted from the syntax tree; the same code gave 95.4 % before and 93.9 % after the change of Vitest.

```sh
npm run test:coverage  # coverage of the TypeScript sources; fails below the limits in vitest.coverage.config.ts
npm run test:mutation  # Stryker: changes the sources and checks that a test notices; takes long
npm run test:mutation:core   # one package: core, migql or postgresql; earlier results are used again
cd clients/java
./gradlew check        # tests and the JaCoCo limits in build.gradle
./gradlew pitest       # PIT: the same idea for the Java runner
cd ../gradle
./gradlew check        # the Gradle plugin: unit tests with JaCoCo limits, and builds of a small project with Gradle TestKit
./gradlew pitest       # PIT for the plugin; fails below its threshold
```

Every push is built and tested on Linux, Windows and macOS (`.github/workflows/build.yml`), including the tests on a real PostgreSQL.

`npm run test:server` uses the PostgreSQL of this computer, 15 or newer. It looks in this order: the folder named by the environment variable `MIGACE_POSTGRESQL_BINARIES`, the folder that `pg_config --bindir` names, then the usual places of the system, the newest version first. The first lines of its output say which installation it uses. Without one it fails with the address of the download page of the PostgreSQL project for this system. MIG-Ace brings no PostgreSQL of its own.

The limits are the levels that are reached now. Raise them when the coverage rises. Reports are written to `coverage/`, `reports/mutation/`, `clients/java/build/reports/`. The website has the same numbers on the page [How MIG-Ace is tested](website/src/pages/docs/quality.md).

Other expected files are updated with Vitest, in the folder of the package: `npx vitest run -u`. Review the diff as well.

Inside `migql/`, `npx vitest` runs the tests in watch mode. Run `npm run langium:generate` there after a change to the grammar.

## The `mig` command

The command comes as the npm package `migace`, for Node 22 or newer:

```sh
npm install --save-dev migace
npx migace --help
```

The package is not published yet: on npm, `migace` 0.0.1 only reserves the name, and the first version with the command will be 0.1.0. Until then build the package from the repository and install the file:

```sh
npm run package                                  # writes dist/migace-<version>.tgz
cd <your project>
npm install --save-dev <path to the repository>/dist/migace-<version>.tgz
npx migace --help
```

Inside the repository the command runs without a package, after `npm run build`:

```sh
cd examples/bookshop
node ../../cli/bin/mig.mjs compile   # writes build/migace/migration-script-pg.sql
node ../../cli/bin/mig.mjs config    # the settings in use and where each comes from
```

A project is the folder with a `migace.yaml`; an empty file is a valid one. `mig --help` lists the commands. `mig compile` writes the migration script and its fingerprint, the digest of the script; it starts no database and needs no PostgreSQL, no Docker and no network. The exit codes: 0 done, 1 a problem of the project, 2 a wrong command or setting, 3 an error of MIG-Ace itself.

`npm test` also runs the scenarios in `tests/acceptance/`, which build the command and run it as a program on a copy of the bookshop. `npm run test:package` builds the npm package, installs it into an empty folder outside the repository and runs the commands there through `npx migace`; it needs the network, for the dependencies of the package.

The version of MIG-Ace is in `version.txt`. `node tools/version.mjs <version>` writes another one into every place that repeats it.

## Website

The website is an [Astro](https://astro.build) project in [`website/`](website/). The workflow [`.github/workflows/website.yml`](.github/workflows/website.yml) builds it and publishes it to GitHub Pages on every push to `main` that touches `website/`.

```sh
cd website
npm install
npm run dev      # local preview
npm run build    # output in website/dist
```

## Licence

MIG-Ace is open source under the [Apache License 2.0](LICENSE). Files that MIG-Ace generates, such as migration scripts, can be used without the conditions of that licence; see [LICENSE-GENERATED-OUTPUT.md](LICENSE-GENERATED-OUTPUT.md).
