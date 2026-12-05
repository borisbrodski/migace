---
type: spec
status: open
milestone: M5.6
---

# M5.6 Descriptions of snippets and parts in the script

## Goal

An administrator who reads the migration script sees, at every snippet and every part, what it is meant to do. When a part fails, the log says it too.

A part gets the key `doc`, as the snippet has it. The script writes both as SQL comments. Each construct and action of MigQL gets a short text for administrators, which `mig make` uses in [M6.1](m6-1-mig-make.md) and gives to the LLM in [M6.2](m6-2-llm-names.md).

## Non-goals

- Writing the descriptions in `mig make`. M6.1 and M6.2.
- Descriptions in the ledger tables.
- A rule that every part must have a description.

## Builds on

- [Snippets and parts carry a description](../decisions/descriptions-for-administrators.md). **[decided]**, with its working assumptions **[direction]**.
- [Execution and ledger](../architecture/execution-and-ledger.md): the markers of the script, the format of the script, the notices.
- [M4.3](m4-3-client-contract-and-java-runner.md): the client contract and the Java runner.
- [M4.4](m4-4-corrections.md): the check of lines that look like a marker.

## Acceptance criteria

### The key

- **M5.6-AC-01** A part has the optional key `doc`. Hover and completion describe it, and the JSON Schema has it.
- **M5.6-AC-02** `doc` of a snippet and of a part takes one line, or a literal block of several lines (`doc: |`). An empty `doc` is an error.
- **M5.6-AC-03** `doc` does not count for the checksum of a part. A test shows a part with and without its `doc`, and with two texts, with the same checksum. No line of the committed list changes.
- **M5.6-AC-04** A change of `doc` in a released part needs no `changed`.

### In the script

- **M5.6-AC-05** Before the first statement of a snippet the script has a block of comments: a line with the name of the snippet, then its `doc`, one comment line per line of the text. Before the first statement of a part, a line with the name of the part, then its `doc` the same way. A part or snippet without `doc` gets the line with its name only.
- **M5.6-AC-06** The comments are written where every runner of script format 1 already sends or skips text: a test of the client contract, run by the reference runner and the Java runner, shows that a script with descriptions runs as the same script without them, with the same notices and the same ledger. The format of the script stays 1.
- **M5.6-AC-07** No description can make a line that a runner takes for a marker, and none can end the comment early. A test writes `doc` texts with `@migace statement`, `-- @migace finally`, `*/`, a line break in Windows form, a line that starts with spaces and `--`, and characters outside ASCII; the script runs, and every text appears in it as written.
- **M5.6-AC-08** The same project gives the same script, byte for byte, on every system.
- **M5.6-AC-09** The comments do not reach the statement that is recorded in the ledger: the column of the statement holds the statement only.

### In the log

- **M5.6-AC-10** The notice of a failed part has, after the message of PostgreSQL, a line `About this part:` and the `doc` of the part, when it has one. The reference runner and the Java runner print it. A test of the contract shows it.

### Texts for administrators

- **M5.6-AC-11** The `construct.md` of every construct and action of MigQL has a section `For administrators`: in two or three sentences what the statement does to the database on PostgreSQL, which lock it takes and for how long, whether it reads or rewrites the whole table, and what a failure leaves behind. A test fails when a construct has no such section.
- **M5.6-AC-12** The texts are checked against PostgreSQL 18: each claim about a lock or a rewrite has a test on the catalogue run, or the journal names the page of the PostgreSQL documentation that it comes from. Where versions 15 to 18 differ, the text says so.
- **M5.6-AC-13** The texts are available to the code of `mig make` by the name of the construct, without reading files at run time.

### The bookshop and the website

- **M5.6-AC-14** Every part of the bookshop gets a `doc` written for an administrator. The expected script of the tests changes only in its comments.
- **M5.6-AC-15** The pages Snippets and Running migrations show a part with `doc` and the comments in the script. The status page says what is built.
