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

## The password and service files of PostgreSQL (M9.6-AC-06), so far

- The JDBC driver reads both since **42.3.2** (February 2022), by its release notes: `jdbc:postgresql://?service=<name>` for the service file, and the password file for a connection without a password.
- The runner brings 42.7.5 today.
- Still to do in the build: try both on a real server with the runner as it is, and write down what works, including the names of the variables and properties that the driver reads.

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
