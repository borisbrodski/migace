---
type: journal
date: 2026-12-25
---

# M9.6: how tools that hosts know take connections and secrets

The first step of [M9.6](../specs/m9-6-the-runner-as-a-command-of-a-host.md): a look at the documentation of today, before anything is built. Read on 2026-12-25. The sources are at the end. A sentence that the session did not find in a source is marked as its own.

## What each tool does

### psql and the library of PostgreSQL (libpq)

- **Named connections:** the service file, `~/.pg_service.conf`, or the file that `PGSERVICEFILE` names. A section is a name, and its lines are parameters of a connection. `service=<name>` in the connection string or `PGSERVICE` picks one.
- **Secrets:** the password file, `~/.pgpass`, or the file that `PGPASSFILE` or the parameter `passfile` names. One line for each host, port, database and user. `PGPASSWORD` is the variable for a pipeline.
- **Rights of the file:** on Unix the password file must not be readable by the group or by others. If it is, the file is **ignored**. On Windows nothing is checked.
- **Order:** a value in the connection string wins over the service file, and the service file over the environment variable of the same parameter.
- **No command for a secret.** A token of a cloud is fetched by a line of the shell before `psql` and put into `PGPASSWORD`.

### kubectl

- **Named connections:** the kubeconfig file has clusters, users and contexts; a context joins a cluster and a user. `--context` picks one, `KUBECONFIG` names the file.
- **Secrets by a command:** a user can have `exec`, a credential plugin: a program with a list of arguments, with no shell between. It prints a token in a fixed JSON form. The documentation says that the token passes in memory only, and that the plugin should be protected by the rights of its file.
- **A newer control:** since Kubernetes 1.35 a list of allowed credential plugins exists, as beta. A file that names a program to run is a file that can run anything, and the tool lets its user say which programs are meant.

### The command line of AWS

- **Named connections:** profiles in `~/.aws/config`, picked by `--profile` or `AWS_PROFILE`.
- **Secrets by a command:** `credential_process` in a profile. The tool runs the command and reads JSON from its output. It does **not** keep the result: every call runs the command again, and a tool that wants a cache builds it into the command.
- **Its warnings:** keep the config file as closed as the system allows, and let the command write nothing secret to its error output, because that may be logged.
- **Tokens for a database:** `aws rds generate-db-auth-token` prints a token that is the password for 15 minutes. It must be valid when the connection is made, not for the whole session.

### The command lines of Azure and of Google Cloud

- **Azure:** `az account get-access-token --resource-type oss-rdbms` prints a token that is the password of the database user. It lives between 5 and 60 minutes, and the documentation says to fetch it right before the login.
- **Google Cloud:** named configurations (`gcloud config configurations`), picked by `CLOUDSDK_ACTIVE_CONFIG_NAME`; `gcloud sql generate-login-token` prints a token for the login to a database.
- Both leave it to the host to bring the token to the tool that connects.

### Flyway

- **Named connections:** environments in `flyway.toml`, `[environments.<name>]`, picked by `-environment`.
- **Secrets:** resolvers. A value in the file is a reference such as `${env.DATABASE_USER}` or `${vault.<path>}`, filled in at the run and never written to disk. There are resolvers for environment variables, for HashiCorp Vault, for the secret manager of Google Cloud, for Dapr, and for the secret store of the computer.
- **Two files:** the project file is shared, and `flyway.user.toml` in the area of the user holds what is personal. The vendor's own text says that a file with a password in it belongs there.

### Liquibase

- **Connections:** a properties file (`liquibase.properties`), with the address, the user and the password as plain text, or the same as environment variables or arguments.
- **Secrets:** the open source edition has the file, the variables and the arguments. Extensions for HashiCorp Vault and for the secrets manager of AWS map a property to a path of a secret; they need the paid edition.
- A password as an argument is visible in the list of processes of the computer. The community's advice is the file with closed rights, or a file that the pipeline writes at the run.

## What a host expects from it

| A host expects | Who has it |
|---|---|
| One file with every connection by a name, and one option to pick | psql, kubectl, AWS, Google Cloud, Flyway |
| Everything can come from environment variables, for a pipeline | all of them |
| The file with connections can be shared, because no secret is in it | kubectl with `exec`, AWS with `credential_process`, Flyway with resolvers |
| A command that prints the secret, for a vault and for tokens that expire | kubectl, AWS, Flyway (as resolvers for named products) |
| The command is run again when the secret is needed, not kept | AWS; needed for the tokens of the three clouds, which live 5 to 60 minutes |
| A secret is never an argument | psql (no option for a password at all); Liquibase allows it and is warned about |
| A file with a secret is checked for its rights | psql ignores a file that others can read |
| The tool says where a value came from | none of them says it well; `aws configure list` shows the source of each value of a profile (the session's own knowledge, not read today) |

## What MIG-Ace takes

The choices of the spec stand. The look confirms each, and adds detail:

1. **Named connections in one file,** as everywhere. The name of the option is `--connection`, the variable `MIGACE_CONNECTION`.
2. **The file holds no secret, only where it comes from.** This is the form of kubectl and AWS, and it is what lets a team put the file into a repository. A secret in the file is refused, which is stricter than every tool above, and that is the standing rule of the project.
3. **A command for the secret, as a list of a program and its arguments, with no shell,** as kubectl does it. It runs at every connect, as AWS does it, because a token of a cloud lives minutes. The page for hosts shows the three commands of the clouds as examples.
4. **The error output of the command is shown, its output never.** AWS warns that an error output may be logged. So the message of a failed command names the program and its exit code, and passes the error output on; the page says that the command must not print the secret there.
5. **The rights of a file with a secret:** psql ignores such a file without a word in its documentation. MIG-Ace takes the spec's way, a warning with the command that corrects it, and goes on. A host who is refused at night by a tool that worked yesterday is worse off than one who is warned.
6. **The order:** argument, then environment, then file. This differs from libpq, where the service file wins over the environment. The order of the spec is the one of AWS, kubectl and Flyway, and it is what a pipeline needs: a variable of the job must win over a file of the image.
7. **`config` says where each value comes from.** None of the tools above does this well, and it is the first question when a connection goes to the wrong database.

## Where the session reads the spec in its own way

These are no disagreements, only readings. None needs an answer before the build:

- **`password: {{file: …}}`** is read as a YAML mapping with one key: `password: { file: /run/secrets/db }`, `password: { env: BOOKSHOP_PASSWORD }`, `password: { command: [vault, kv, get, -field=password, secret/bookshop] }`, `password: ask`.
- **The file is YAML, and the runner has no library for YAML.** The runner is a small JAR without dependencies, and an application carries it. So the runner reads the part of YAML that this file needs with code of its own: mappings, lists in brackets or with dashes, texts with and without quotes, comments. A message names the file and the line, which the acceptance criterion asks for anyway. Anything else of YAML (anchors, texts over several lines, tags) is an error that says so.
- **The configuration folder of the user** is `$XDG_CONFIG_HOME/migace/` or `~/.config/migace/` on Linux and macOS, and `%APPDATA%\migace\` on Windows.
- **A credential plugin can run anything.** The file names a program to run, so a file from a stranger is dangerous, as with kubectl. MIG-Ace runs a command only from a file that the host named or that lies in the two places above, never from the project of the developers, and `config` shows the command. A list of allowed programs, as Kubernetes 1.35 has it, is not built; it goes to "what was left out".

## The password and service files of PostgreSQL (M9.6-AC-06)

Nothing of MIG-Ace reads them. The JDBC driver does, since its version **42.3.2** (February 2022, by its release notes), and the runner brings 42.7.5. Tried on 2026-12-25 on a real PostgreSQL 14, with a user that the server asks for a password (`scram-sha-256`), and the runner with its new commands; `migql/test/server/driver-files.test.ts` keeps it as a test of the server stage:

| What was tried | Result |
|---|---|
| No password anywhere | the run does not connect |
| The password in `MIGACE_PASSWORD` | connects |
| The password file of PostgreSQL, named by `PGPASSFILE`, with a line `host:port:database:user:password` | **connects, with no password given to the runner** |
| A wrong password in that file | does not connect: the file is what was sent |
| A wrong password in the file and the right one in `MIGACE_PASSWORD` | connects: what the runner is given wins |
| An address with a service alone, `jdbc:postgresql://?service=<name>`, and the service file named by `PGSERVICEFILE`, with host, port, dbname and user | **connects** |
| `migace-runner status` over a service | works |

What follows for the page of the host:

- A host who has `~/.pgpass` and `~/.pg_service.conf` for psql can use both with the runner as they are. In `migace-runner.yaml` such a connection has an address with `?service=<name>` and no `password`.
- The runner cannot show what a service resolves to: the line before a run names the address as it was given. `config` shows the same.
- Not tried: the default places of the two files in the home folder (the test names its files by the variables, so that it touches nothing of the person who runs it), and the rule of libpq that a password file which others can read is ignored. The driver's own documentation is the reference for both.

## Encryption (M9.6-AC-07)

The options of the address are passed to the driver untouched, so `sslmode`, `sslrootcert` and the others work as the driver documents them. The example of `init` shows a connection with `sslmode=verify-full` and a certificate of the server.

A command on a database writes a note, once, when its address is one of PostgreSQL, names a host that is not this computer, and has no `sslmode` of `require`, `verify-ca` or `verify-full` (and no `ssl=true`). The reason is in the note: without one of these the driver tries encryption and goes on without it where the server offers none.

## The download, and a run of it on a real server

- **The download** is built by the Java build: `migace-runner-<version>.zip` and `.tar.gz` in `clients/java/build/distributions/`, staged by `npm run stage` in `build/staging/runner/`. One folder: `bin/migace-runner` (a shell script that follows a link to itself, takes the Java of `JAVA_HOME` or of the path, and says which Java it needs when it finds none), `bin/migace-runner.bat`, `lib/` with the runner and the driver, and `README.txt`. The tar keeps the right to run the script; the rights and the order of the files do not follow the computer of the build. The folder of the files in the repository is `clients/java/src/download/`: a folder named `dist` is ignored by git, which the first try showed.
- **A command without a script** takes `migration-script-pg.sql` of the folder of the run, or else of the folder of the download, which the start script names to the runner. So the developers put the three files of a release into the folder, and a host types no file name.
- **The test** `tests/samples/runner-download.test.ts` unpacks the staged tar into an empty folder and lets the start script run `init`, `config`, `status`, an install, `start`, `finish` and `check` on a real PostgreSQL, with the scripts of two releases of the Spring Boot sample, built with the staged `mig`. It runs on the three systems; the samples job of the workflow gets a PostgreSQL on macOS and Windows for it. What was typed and printed goes to `build/download-report/transcript.txt`.

**Found by that run,** on the first day that the commands met a real database:

| What `status` said | What was wrong | Now |
|---|---|---|
| After the phase `start` of a release without a step of the phase `finish`: "Nothing is left to run." | The phase `finish` still has to run: it marks the database as finished. | "No part is left to run. The phase finish has not run yet: it marks the database as finished at this release." |
| On an empty database: "Nothing is left to run." | An install is what is left. | "An install builds the schema of this script. No part runs then: each is recorded as included." The status query is not sent there. |
| `check --output json` | It sent the script. The order of two lines was wrong, and a test of the unit caught it before the run. | It checks. |

- **The JAR of an application** got the status query through the Gradle plugin, which copies the build folder of the script into `META-INF/migace/`. The plugin leaves the file out now, and a test of the plugin looks for it.

## The page of the host (M9.6-AC-15)

`website/src/pages/docs/host/command-line.md`, "Upgrading from a command line", is the first of the ways by hand in the path of the host, before the page for a cluster. Nine of its blocks have the comment `<!-- from the run of the download -->` before them; the test of the download finds the command of each block among the commands that it typed, and the lines of the block in what that command printed, in their order. The address of the database, the user, the folder and the digits of a fingerprint may differ. The examples of `migace-runner.yaml` on the page are held against the JSON Schema by the tests of the commands.

## What is built, by criterion

| Criterion | State |
|---|---|
| AC-01 the file, its schema, `init`, messages with file and line | built |
| AC-02 the four sources, the secret in no output | built; the tests look for the value in everything that a run wrote |
| AC-03 a secret in the file refused; a file that others can read is a warning | built |
| AC-04 a command without a shell, its error output shown | built |
| AC-05 the order of option, environment and file; `config` | built |
| AC-06 the password and service files of PostgreSQL | found out and written down; a test of the server stage keeps it |
| AC-07 encryption | built: the options pass, the example verifies the server, a note once |
| AC-08 `status` | built, with the status query as a file of its own (question 156) |
| AC-09 `start`, `finish`, `migrate` with the first line, the question, `--yes`, `--dry-run` | built |
| AC-10 `check` | built |
| AC-11 `--help` with an example, exit codes, `--output json` | built |
| AC-12 outside a cluster | built |
| AC-13 the download in `npm run stage`, and the task of the Gradle plugin | built |
| AC-14 the unpacked archive on a real PostgreSQL | built; it ran on Linux on the computer of the session, and the workflow has to show the other two systems |
| AC-15 the page | built |

## The archive of the Gradle plugin (M9.6-AC-13)

- The build of the Java runner publishes the download with the runner, as the artifacts `migace-runner-<version>-download.zip` and `-download.tar.gz`. So a build tool takes it by coordinates, and a release on Maven Central would carry it.
- The plugin has `migRunnerZip` and `migRunnerTar`: the download, taken through the configuration `migaceRunnerDownload` from the repositories of the project, with `migration-script-pg.sql`, its fingerprint file and its status query from the folder of `migTest` in the folder of the download. The archives are `build/distributions/<project>-migace-runner[-<version>].zip` and `.tar.gz`. Only the start script may be run, whatever unpacked the download on the way.
- A test with Gradle TestKit builds both in a small project and unpacks the tar; `npm run test:gradle` publishes the runner into the repository of its build first.
- Not tried: the configuration cache with these two tasks, and a project whose repositories do not have the runner. The message of Gradle for the second names the coordinates.

## The tests, proven by breaks

Forty-three deliberate breaks, in a copy of the repository: `tools/break-series/breaks/m9-6-runner.json` (the file, the sources of a password, the settings, the commands, `status` and the reader of YAML in the Java runner, 33) and `m9-6-build.json` (the status query, the file that the build writes, and the schema, 10). All were noticed at the first run. One more went into the file of the Gradle plugin, `m9-3-gradle-plugin.json`: the JAR carries the status query.

Not broken on purpose: the test of the download on a real server and its check of the page, which need a staged build and a server; they are proven by the three mistakes that the first runs found.

## What was left out that a host of a large installation would ask for first

1. **A list of the programs that a file may run.** `migace-runner.yaml` can name any program as the source of a password, as a kubeconfig can. Kubernetes 1.35 got a list of allowed credential plugins for this reason. The runner has none; it runs a command only from a file that the host named or that lies in the folder of the run or of the user.
2. **A lock on a connection.** Nothing marks a connection as "production, ask twice", and nothing stops `migrate` where `start` and `finish` are meant. A key such as `confirm: by-name`, where the host types the name of the connection, would be cheap.
3. **A record of who ran what.** The ledger records every run with its time and its script. It does not record the user of the computer, the name of the connection or the host name of the runner. A large installation wants these in the log of the run.
4. **Many databases at once.** One command upgrades one database. A host of forty tenants writes a loop; `status` for a group of connections, as a table, is the first thing that such a host would ask for.
5. **Certificates of clients and Kerberos.** They work as far as the options of the address carry them, and nothing was tried.
6. **A Java in the download.** The download needs a Java that is installed. A host without one has to install it; an image of the runner for a container would bring it, and is not built.
7. **A proxy or a tunnel.** A database behind a bastion needs a tunnel that the host opens before the command. The runner cannot open one.
8. **`status` does not judge a condition.** A step under a condition is listed as one to run, and the script may leave it out.

## The workflow after the first pushes of M9.6

Two runs, for the commits `a802c99` and `e3fb398`, and four kinds of failure. None was a failure of the product; two were mistakes of the new tests on another system.

| Job | What failed | Cause | Done |
|---|---|---|---|
| build, Windows, both runs | 57 tests of the Java runner | The new tests of the commands closed the file of the password with the rights of POSIX in their setup. Windows has no such rights. | The setup sets the rights only where the system knows them. The build of the runner now names a failed test with its message in its log: the workflow had shown a number only. |
| samples, macOS | the test of the download | macOS reaches its temporary folder through a link, `/var` for `/private/var`; the runner printed the real path and the test expected the other. | The test asks the system for the real path of the unpacked folder. On Linux and Windows the test had passed. |
| build, Windows, second run | the test on a million rows: a write took 6.3 s, over the lock limit of 5 s | The whole time of a write is not the wait for a lock. On Windows in the workflow a write took 1.3, 2.7 and 6.3 s in three runs of this day, and the longest wait for a lock was 1.2 to 1.3 s in each: the rest is the disk of that computer. | The test asserts the wait for a lock, which is what M7.17-AC-15 is about, and gives the whole time a wide bound. Both numbers stay in its `MEASURED` line. |
| build, Linux, second run | the limits of the fast stage: 405 s as a whole against 370, the language package 168 s against 145, the commands 76 s against 70 | The computer was slow: every part took about twice the time of the run of the morning (200 s as a whole), also the part with nothing but small tests, 1.7 s against 0.8 s. The stage grew by a few tests of the commands, which is not what doubled it. | Nothing changed. It is one more measurement for the question how a limit in seconds can hold on computers that differ by a factor of two: question 157. |

Also seen once: the test "the extension starts on the bookshop in under two seconds" on macOS, 4.5 s, in a run where nothing near it had changed; the same job passed in the run before and in the run after (question 140).

### The run after these corrections (`9e73889`)

- **Linux and macOS: the build is green,** and so are the samples on all three systems. So the unpacked download ran `init`, `status`, an install, `start`, `finish` and `check` on a real PostgreSQL on Linux, Windows and macOS (M9.6-AC-14), and the nine scenarios of M7.18 ran on PostgreSQL 18 on all three.
- **Windows: one test of the Java runner of 350 still failed,** and every other step passed. The log did not name it: `tools/java.mjs` runs Gradle with `-q`, which hides what `testLogging` writes. The build of the runner now writes a failed test with its message as an error line itself; tried in a copy with a test that was made to fail.
- **The test that is assumed to be the one:** a command with a double quote inside an argument. On Windows a program gets its arguments as one line, and Java does not pass such a quote unchanged. The test has no double quote in its argument on Windows now. If the next run is green there, this was it; if not, the log names the test. For a host this means: on Windows a command for a password should have no double quote inside an argument; a script as the program avoids it. This goes to the page when it is confirmed.
- **The five breaks for the new code of the Gradle plugin** (the archive, and the status query that stays out of the JAR) were run in a copy with `npm run test:gradle`: all noticed.

### The run of `bc4fea2`, read on 2026-12-27

- **The tests of the Java runner pass on Windows.** The test with the double quote inside an argument was the one. For a host: on Windows a command for a password should have no double quote inside an argument.
- **Windows, the test on a million rows, again, and this time the wait was for a lock:** a write of the older version waited 7.9 s behind a portion of the copy. The copy took 53 s there, against 12 s on Linux. A portion is 64 blocks, some thousands of rows, and takes a fraction of a second; what took long was its commit, which waits for the disk, and the portion holds its rows until then. On the same computer a write that waited for no lock at all took 6.3 s two runs earlier. So the test now measures the disk too: a fourth session writes one row of a table that the upgrade never touches, and the wait for a lock is judged beyond the longest such write. On the computer of the session: the wait for a lock 213 ms, the write to the table of its own 7 ms.
- **What this says about the product, and what it does not:** the copy does not hold a lock for long by itself. On a disk that stalls for seconds, every commit stalls, also the one of a portion, and a write that meets a row of that portion waits with it. Smaller portions would make that meeting rarer and the wait no shorter. Nothing was changed in the copy.
- **Linux, the tests in VS Code:** the first suite never started. The question for the version of VS Code failed without a message, and the run went on with the second suite, which passed; the log had no failed test in it. The runner of these tests now finds and downloads VS Code once, before any suite, tries three times, and names a suite that failed.

### The run of `a06aabc`: green on the three systems (2026-12-27)

Every job passed on Linux, Windows and macOS: the build with the coverage limits, the tests on a real PostgreSQL 18 with the scenarios of M7.18, the Java runner, the package and the Gradle plugin; the samples with the download of the runner; and the tests in VS Code. With it M7.17, M7.18 and M9.6 are done.

- **The build on macOS passed at its second try.** The first failed at one limit of time: an answer of the language server while a state is built took 1,102 ms against 1,000 ms. The same test had passed in every other run of these days. It belongs to the question of limits of time on the computers of the workflow (questions 140 and 157).
- **Windows, the test on a million rows:** the longest wait for a lock was 2.0 s, and the longest write to the table that the upgrade never touches 3.1 s. The disk of that computer makes a write wait for seconds by itself, which is what the new measure is for.
- **Coverage on Windows:** 99.05 % of the statements, 99.09 % of the lines.

## Sources

- PostgreSQL, the password file: https://www.postgresql.org/docs/17/libpq-pgpass.html
- PostgreSQL, the connection service file: https://www.postgresql.org/docs/17/libpq-pgservice.html
- pgjdbc, release notes of 42.3.2: https://jdbc.postgresql.org/changelogs/2022-02-01-42.3.2-release
- Kubernetes, kubeconfig: https://kubernetes.io/docs/reference/config-api/kubeconfig.v1/
- Kubernetes, external credential providers (KEP-541): https://www.kubernetes.dev/resources/keps/541/
- Kubernetes 1.35, the list of allowed credential plugins: https://v1-35.docs.kubernetes.io/blog/2026/01/09/kubernetes-v1-35-kuberc-credential-plugin-allowlist/
- AWS, credentials from an external process: https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sourcing-external.html
- AWS, IAM database authentication: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.IAMDBAuth.html
- Azure, Microsoft Entra ID with PostgreSQL: https://learn.microsoft.com/azure/postgresql/flexible-server/how-to-configure-sign-in-azure-ad-authentication
- Google Cloud, `gcloud sql generate-login-token`: https://cloud.google.com/sdk/gcloud/reference/sql/generate-login-token
- Google Cloud, named configurations: https://docs.cloud.google.com/sdk/gcloud/reference/config/configurations
- Flyway, credentials with resolvers: https://www.red-gate.com/hub/product-learning/flyway/managing-credentials-securely-with-flyway-resolvers/
- Flyway, environments in TOML: https://documentation.red-gate.com/flyway/reference/configuration/environments-namespace
- Liquibase, the HashiCorp Vault extension: https://docs.liquibase.com/pro/user-guide/use-the-liquibase-hashicorp-vault-extension
- Liquibase, the password parameter: https://docs.liquibase.com/oss/reference-guide-4-33/parameters/password

## The build, first part: the file, the sources, the commands

Built on 2026-12-25, in the Java runner (`clients/java`), with no new dependency:

- `SmallYaml`: the part of YAML that the file needs, read by the runner itself. A test found a crash on a list entry without a value before any host did.
- `RunnerFile`: `migace-runner.yaml`. A password in it, also inside the address, is refused with the four ways; the message does not repeat it.
- `SecretSource`: file, environment variable, command, keyboard, and the real computer behind them. The output of a command is the password and goes nowhere else; its error output is shown. Of the output only the first line counts, because tools such as `pass` print notes after the password.
- `Settings`: an option wins over the environment, the environment over the file. A file with one connection needs no name; a file with several does.
- `Commands`: `init`, `config`, `status`, `start`, `finish`, `migrate`, `check`. A call with options alone, `java … Main --url …`, is what it was: its tests are unchanged and pass.

Choices of the session, each small:

- **A run without a keyboard and without `--yes` changes nothing** and ends with the exit code 2. The spec says that `--yes` answers for a pipeline; a pipeline that forgets it should not change a database by accident.
- **A "no" at the keyboard** ends with the exit code 1 and the line "Nothing was changed."
- **No default connection.** kubectl has a current context, and a default that points at production is how the wrong database gets changed. A file with exactly one connection is the one case without a name.
- **An address from an option or the environment, without `--connection`, takes nothing of the file.** A run that names its database itself should not get the user or the password of another one.
- **A file with a password that others can read is a warning, whoever owns it.** In a pod, a mounted secret has the mode 0644 unless the volume says `defaultMode: 0400`; the warning then comes at every run, and the page for hosts will say how to end it.

## `status`: who knows what the script would do (question 156)

`status` has to say what a script would still run, by phase, with the names of the parts. The runner cannot know that from the contract: a script is statements with labels, and the phases and the ledger are the script's own matter. Three ways were weighed:

| Way | What changes | Why not, or why |
|---|---|---|
| A new marker in the script with a query | every script, and so every fingerprint; an older runner refuses the marker | too much for one command |
| The parts in the fingerprint file | the file that every application reads at its start grows with the project, and its exact text is fixed in many tests | the check does not need it |
| **A third file next to the script, `<script>.status.sql`, with one query that only reads** | `mig compile` and `mig test --output` write one file more; no script, no fingerprint and no fingerprint file changes | taken |

The script generator writes the query (`statusQuery` in `databases/postgresql/src/script.ts`): the parts of the plan as values, joined with the ledger of the schema of the run, which is named at run time as in the question for the stored fingerprint. A schema without a ledger gives every part as `to run`, and is no error. The runner sends the parameter of the schema, the question of the start check and this query, and nothing else; it knows nothing of the ledger. The client contract describes the file.

What `status` does not know: a part under `when` is listed as one to run, and the script may leave it out when it comes to it.

