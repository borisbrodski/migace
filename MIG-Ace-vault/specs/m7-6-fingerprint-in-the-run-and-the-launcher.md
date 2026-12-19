---
type: spec
status: done
milestone: M7.6
---

# M7.6 The fingerprint in the row of a run, and the first check in the launcher

## Goal

- The ledger shows for every run which script it was: the row of a run holds the fingerprint of the script.
- A launcher, such as the Java runner, checks the fingerprint before it sends the script. When the database already holds the fingerprint of this script, the script is not sent.

## Builds on

- [Answers after M6.4](../decisions/answers-after-m6-4.md), ninth and tenth round. **[decided]**
- [M7.4](m7-4-fingerprint-of-the-script.md): the fingerprint line, the JSON file next to the script.
- [M4.3](m4-3-client-contract-and-java-runner.md): the client contract, the reference runner, the Java runner.
- [Execution and ledger](../architecture/execution-and-ledger.md): the formats of the ledger and how a script brings an older ledger up.

## Choices of this spec

Each is **[direction]**.

1. **The row of a run records the fingerprint of the script that ran**, from the start of the run, also when the run fails. The meta table keeps recording it only after a run without a failure.
2. **The check of the launcher is part of the client contract**, so every runner does it alike.
3. **The launcher reads the fingerprint from the JSON file next to the script.** Without that file it sends the script, as before.

## Acceptance criteria

### The row of a run

- **M7.6-AC-01** The run table has a column for the fingerprint of the script. A run writes it when it creates its row. The format of the ledger becomes 4.
- **M7.6-AC-02** A script meets a ledger of format 3 and brings it to 4, as earlier formats are brought up: a test starts from a committed dump of a format 3 ledger. Runs from before have no value in the column.
- **M7.6-AC-03** A failed run has the fingerprint in its row, and the meta table still has the fingerprint of the last run without a failure.
- **M7.6-AC-04** The baselines of the bookshop and of the tests are written again in format 4, or are brought up by the script in the proof; the journal says which, and `mig test` passes.

### The check of the launcher

- **M7.6-AC-05** Before it sends the script, a runner reads the fingerprint of the JSON file and the fingerprint in the meta table of the schema. When they are equal it sends nothing, reports `The database is up to date: <fingerprint>.` and ends with success.
- **M7.6-AC-06** It sends the script as before when the fingerprints differ, when the schema has no ledger or the meta table has no fingerprint, when the meta table cannot be read, and when the JSON file is missing. A JSON file that is there and cannot be read, or that names another script than the one given, is an error; nothing is sent.
- **M7.6-AC-07** The parameter `replace_objects=all` and a new option of the runner, provisionally `--always`, send the script also when the fingerprints are equal.
- **M7.6-AC-08** The check reads only. It takes no lock and writes no row; a test compares the ledger before and after.
- **M7.6-AC-09** The check looks at the ledger of the schema of the run only, with the prefix of the script, as the script does (M4.4).
- **M7.6-AC-10** The client contract has cases for the criteria above. The reference runner and the Java runner pass them. The contract says which statement a runner sends to read the fingerprint.
- **M7.6-AC-11** The proof (`mig test`) does not use the check: it always sends the script, so that "the second run does nothing" stays a statement about the script.
- **M7.6-AC-12** The pages Running migrations and Commands describe the check and the option; the status page says what is built. [Execution and ledger](../architecture/execution-and-ledger.md) has format 4.
