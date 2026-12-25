---
type: spec
status: open
milestone: M9.6
---

# M9.6 The runner as a command of a host

## Goal

A host upgrades a database from a command line, with no Kubernetes involved: one download, one file that names the connections, one command for each step. No secret is ever typed as an argument, written into that file, or printed.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md), fifth round: by hand can be a command without Kubernetes; a nice, modern way to configure it. **[decided]**
- The Java runner as it is: `--url`, `--user`, `--schema`, `--phase`, `--check`, `--install`, `--wait`, `--packed`; the password from `MIGACE_PASSWORD` or asked for, never an argument.
- The standing rule of the project: passwords and tokens are never in output or in arguments.

## How to work

Look first, in the documentation of today, at how a few tools that hosts know take their connections and secrets (`psql` with its service and password files, `kubectl` with contexts, the command line tools of the large clouds with profiles and helper commands, Flyway and Liquibase). Write one page to the journal: what each does, what a host expects from it, and what MIG-Ace takes. Then build. Where this spec and that page disagree, ask.

## Choices of this spec

Each is **[direction]**; every name is provisional.

1. **Named connections in a file.** `migace-runner.yaml`, looked for in the folder of the run, then in the configuration folder of the user; `--config <file>` names another. A connection has the address, the user, the schema, and where the secret comes from. `--connection production` picks one.
2. **Where a secret comes from,** one of: a file (`password: {{file: …}}`), an environment variable (`{{env: …}}`), a command whose output is the secret (`{{command: [...]}}`), or the keyboard. A command covers a vault and the short-lived tokens of a cloud; it runs at every connect, because such a token expires. A secret written into the file itself is refused with a message that names the four ways.
3. **Everything can also come from the environment** (`MIGACE_URL`, `MIGACE_USER`, `MIGACE_SCHEMA`, `MIGACE_CONNECTION`, `MIGACE_PASSWORD`), so that a pipeline needs no file. An argument wins over the environment, the environment over the file.
4. **Commands, not only options:** `status`, `start`, `finish`, `migrate`, `check`. The options of today keep working.
5. **One download.** A folder with a start script for Linux, macOS and Windows, the runner and the driver of PostgreSQL. It needs a Java that is installed; the page says which.

## Acceptance criteria

Configuration:

- **M9.6-AC-01** The file of choice 1, with a JSON Schema of its own (`mig schemas` writes it) and an example with comments that `migace-runner init` writes. An unknown key, a connection that is not there and a file that cannot be read each give a message with the file and the line.
- **M9.6-AC-02** The four sources of a secret of choice 2. A test for each, and tests that the secret is in no output, no message of an error, no log line and no argument of a process that the runner starts: the tests look for the value in everything the run wrote.
- **M9.6-AC-03** A secret in the file is refused. A file of a secret that others on the computer can read is a warning with the command that corrects it, on systems that know such rights.
- **M9.6-AC-04** A command for a secret gets no shell: it is a list of a program and its arguments. Its error output is shown, its output never. A command that fails or prints nothing stops the run before a connection is tried.
- **M9.6-AC-05** The order of choice 3, with a test for each pair. `migace-runner config` prints where each value of the chosen connection comes from, and for the secret only its source.
- **M9.6-AC-06** The password and service files of PostgreSQL: find out whether the driver reads them and from which version, write it to the journal, and say on the page what works. Nothing is built for it in this milestone.
- **M9.6-AC-07** Options of the address that concern encryption (`sslmode`, the certificate of the server) are passed on, and the page shows a connection that verifies the server. A connection without encryption to a host that is not this computer is a note, once.

Commands:

- **M9.6-AC-08** `status` changes nothing: it says what the database is at (the release where the fingerprint file knows it, the fingerprint, the phase, a run that failed with its snippet and part) and what this script would do in each phase, as a count of parts with their names.
- **M9.6-AC-09** `start`, `finish` and `migrate` are the phases and the full run of today. Each prints first which connection and which database it will change, without the secret, and with a terminal asks to go on; `--yes` answers for a pipeline. `--dry-run` ends after that line.
- **M9.6-AC-10** `check` is the start check of an application, for a host who wants to know before starting it.
- **M9.6-AC-11** Every command has `--help` with an example, ends with a documented exit code (0 done, 1 refused or failed, 2 wrong use), and takes `--output json` for the result of `status` and `check`.
- **M9.6-AC-12** Outside a cluster the run says once that nobody checked for older instances (as today), and `finish` asks for the confirmation of M9.6-AC-09 with that sentence in it.

The download and the pages:

- **M9.6-AC-13** `npm run stage` builds the folder of choice 5 as a `.zip` and a `.tar.gz`. The Gradle plugin gets a task that builds the same with the script and the fingerprint file of the project inside, so that the developers hand a host one archive.
- **M9.6-AC-14** `npm run test:samples` unpacks the archive into an empty folder, and runs `init`, `status`, an install, `start` and `finish` of the sample on a real PostgreSQL, on the three systems.
- **M9.6-AC-15** The path of the host in the documentation gets "Upgrading from a command line" as the first of the ways by hand, before the page for a cluster, with the file, the four sources of a secret, and a whole upgrade as the commands and what they print. The acceptance tests run those commands.

## What to write down

What was left out that a host of a large installation would ask for first.
