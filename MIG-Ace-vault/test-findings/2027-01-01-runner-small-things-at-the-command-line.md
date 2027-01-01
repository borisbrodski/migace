---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T12
severity: rough
status: in a spec
---

# Three small things of the runner at a command line

## What I did

*Upgrading from a command line*, every command and every table, in a container with Java 11 and nothing else.

## What I expected, and why, and what I saw

**1. The runner without a command shows the help of another program.** `bin/migace-runner` alone is what a person types first. It prints

```text
Usage: java -cp migace-runner.jar:<jdbc driver>.jar org.openbrod.migace.Main --url <jdbc url> --user <user> [options] <script file>
```

with options that the commands of the page do not have (`--check`, `--phase`), and not one word of `init`, `status`, `migrate`. `bin/migace-runner upgrade`, a command that does not exist, prints the right list.

**2. `status --output json` prints no JSON when it cannot connect.** The page: "`status` and `check` print one JSON object in place of the sentences." With a password command that fails, or a server that is not there, `status` prints sentences. `check` does as the page says: `{"suits": false, "message": "No connection to the database: …"}`.

**3. Between `start` and `finish`, the JSON of `status` names a release and a fingerprint that do not belong together:**

```json
"database": {"ledger": "there", "fingerprint": "s1:1353…", "release": "1.1.0", "phase": "started s1:7f55…", "run": "done"}
```

`s1:1353…` is 1.0.0. A program that reads `release` takes the database for finished at 1.1.0. The sentence for people is right: "An upgrade to 1.1.0 is started and not finished."

## How often

Always.

## What I think the cause is

Not looked at.

## The scenario as data

The three commands.
