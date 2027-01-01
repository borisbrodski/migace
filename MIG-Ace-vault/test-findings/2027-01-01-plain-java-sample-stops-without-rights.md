---
type: finding
date: 2027-01-01
commit: 23414e6
spec: T12
severity: stops a developer
status: in a spec
---

# The sample in plain Java, by its README, ends with a stack trace: nothing says that the application's user needs rights

## What I did

The steps of `samples/plain-java/README.md` in a copy of the folder, with the npm package and the JARs from the staging folder, on PostgreSQL 17. Two roles and a database, as the addresses of the README name them: `bookstall_owner`, which owns the database `bookstall`, and `bookstall_app`.

```sh
./migrate.sh jdbc:postgresql://…/bookstall bookstall_owner --install
./run.sh jdbc:postgresql://…/bookstall bookstall_app
```

## What I expected, and why

"The book stall has 0 books." These are the two lines under "Use it".

## What I saw

The first works. The second:

```text
SEVERE: The fingerprint of the schema of the connection cannot be read: the user of the connection has no select on the table mig_meta. The check needs usage on the schema and select on its table mig_meta.
Exception in thread "main" org.openbrod.migace.SchemaCheckException: …
```

The message is good. With `grant select on mig_meta` the check passes, and the next line of the program ends with `permission denied for table book`. After a grant on `book` too: "The book stall has 0 books."

The README names two users and does not say that they need to exist, nor what the second one needs. The page *The rights of the database users* has it all; the README does not lead there.

One more thing in it: "`run.sh` on a database that was not migrated ends with the message of the check". So it does when `migrate.sh` has written the script before. In a fresh copy it ends with `NoSuchFileException: build/migace/migration-script-pg.json`.

## How often

Always, with two users. With one user for both it works.

## What I think the cause is

The test of the samples uses one user.

## The scenario as data

The two lines above, after `create role bookstall_owner login password '…'; create role bookstall_app login password '…'; create database bookstall owner bookstall_owner;`.
