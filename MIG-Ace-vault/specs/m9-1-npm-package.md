---
type: spec
status: done
milestone: M9.1
---

# M9.1 The npm package

## Goal

`npm install migace` gives a developer, a pipeline and the Gradle plugin the command `mig`, outside the repository of MIG-Ace. A version of MIG-Ace has one number, and the same number is on every artifact.

## Non-goals

- Publishing to the public npm registry. The first versions go to a local staging registry, see [M9.4](m9-4-staging-and-sample-projects.md). Publishing 0.1.0 is a step of the owner.
- A program without Node.
- The language server as a package of its own. It comes with the editor work.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md): an npm package; versions from 0.1.0 are published. **[decided]**
- [M5.1](m5-1-mig-command-and-project-file.md): the command.

## Before this spec is done

The name `migace` is reserved on npm as [Reserving the public names](../engineering/reserving-names.md) says. This is a task of the implementation session together with the owner.

## Choices of this spec

Each is **[direction]**.

1. **One package, named `migace`**, with the command `mig`. The packages of the workspace are bundled into it; they are not published one by one. **[decided]** by the owner on 19 December 2026: one real package for 0.1.0, no umbrella package without code. The packages of the workspace keep names in the scope `@openbrod`, which the owner holds, so that they can be published later without a change for users.
2. **The dependencies that carry WebAssembly stay dependencies**: PGlite, its tools and PostgreSQL's parser are installed by npm, not bundled, with exact versions.
3. **One version for everything.** The file `version.txt` at the root of the repository holds it. The npm package, the Java artifacts and the Gradle plugin take it from there. Between releases it ends in `-SNAPSHOT` for Maven and `-dev` for npm.
4. **Node 22 or newer**, as the repository.

## Acceptance criteria

- **M9.1-AC-01** `npm run package` builds `dist/migace-<version>.tgz`. It holds the bundled code, `bin/mig.mjs`, the schemas for editors, the licence and a README for users. It holds no test, no source map of the tests, and nothing of the vault or the website.
- **M9.1-AC-02** `mig --version` prints the version of `version.txt`. A test fails when any artifact of the repository names another version.
- **M9.1-AC-03** An acceptance test installs the built package into an empty folder outside the repository, with `npm install <file>`, copies the bookshop next to it, and runs `mig config`, `mig compile`, `mig test`, `mig make` and `mig release --dry-run` through `npx mig`. It runs in the workflow on Linux, Windows and macOS.
- **M9.1-AC-04** The installed package needs no file of the repository: the test runs with the repository moved away or, in the workflow, from a folder that has only the package.
- **M9.1-AC-05** The install runs no script of MIG-Ace (`preinstall`, `postinstall`) and downloads nothing besides the packages that npm resolves. The journal lists every dependency of the package with its licence and its size; the package without dependencies is at most 5 MB.
- **M9.1-AC-06** The dependencies have exact versions, and the package brings a lock of them (`npm-shrinkwrap.json`), so that every user gets the versions that the tests ran with.
- **M9.1-AC-07** With Node older than 22 the command ends with one sentence that names the version it needs.
- **M9.1-AC-08** The time from the start of `mig --version` to its end is at most half a second on the Linux runner, and `mig compile` of the bookshop at most two seconds; the journal has the numbers. A command loads only what it needs.
- **M9.1-AC-09** `npm publish --dry-run` of the package passes in the workflow. Nothing is published.
- **M9.1-AC-11** The packages of the workspace have the scope `@openbrod` and the names `@openbrod/migace-core`, `@openbrod/migace-migql`, `@openbrod/migace-postgresql` and `@openbrod/migace-cli`. A test of `tools/` fails when a file of the repository, the vault and the website included, names a package with the scope `@migace`. See [Reserving the public names](../engineering/reserving-names.md).
- **M9.1-AC-10** The README of the repository and the page Getting started say how to install; the status page says what is built.
