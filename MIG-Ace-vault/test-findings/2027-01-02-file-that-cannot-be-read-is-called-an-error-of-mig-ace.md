---
type: finding
date: 2027-01-02
commit: 249635d (product as of cbb2bd7)
spec: T13, and a scenario of my own (odd project folders)
severity: rough
status: corrected
---

# A file in `schema/` that cannot be read is called "an error of MIG-Ace itself"

## What I did

The bookshop with one change in `schema/`, and something unusual in the folder of the project. Then `mig make`, `mig test` and `mig compile`, as an ordinary user of Linux.

## What I saw

| In the project | `mig make` | `mig test`, `mig compile` |
|---|---|---|
| a link in `schema/` whose target does not exist | 3, `ENOENT` | 3 |
| a file in `schema/` that the user may not read | 3, `EACCES` | 3 |
| a folder in `schema/` whose name ends in `.sql` | 3, `EISDIR`, **without the name of the folder** | 3 |

Each time with this text and a stack trace:

```text
mig make: an error of MIG-Ace itself. Please report it.
Error: EISDIR: illegal operation on a directory, read
    at Object.readSync (node:fs:736:18)
```

## What I expected, and why

The code 2 and one line with the file and what is wrong with it, as for a file that is no UTF-8. The mistake is in the project or in its checkout, and the developer can repair it. The text sends them to the authors of MIG-Ace instead. For a folder nothing says which one it is.

That a folder which may not be **written** to gives the same text is known and in a spec: [small things of the states of a project](2027-01-01-small-things-of-the-states-of-a-project.md). This is the other half, the reading. (`mig make` with a read-only `migrations/` belongs to the known half, and is so still.)

## How often

Every time.

## What I think the cause is

`readText` lets the error of Node through, and the command takes every error that it does not know for its own.

## What is right

These work in all three commands like an ordinary folder: a project that is reached by a link, `schema/` that is a link to a folder outside, a file in it that is a link, line ends of Windows, a path with blanks, both kinds of quotes and umlauts, and an empty file in `schema/`.

## The scenario as data

`MIG= node tests/field/make/odd-project-folders.mjs`

**Tried again on d7323187, 2027-01-02:** right. The link without a target, the file without the right to read it and the folder give the code 2 and one line in `mig make`, `mig test` and `mig compile`, with the name of the file and what is wrong: "schema/900-folder.sql: the file cannot be read: it is a folder." Everything that went before still goes. The other half, a folder that may not be written to, is as it was and has its own finding.
