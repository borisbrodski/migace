---
type: journal
date: 2027-01-01
---

# M7.40: values that go without a word

Spec: [M7.40](../specs/m7-40-the-sixth-batch-values-that-go-without-a-word.md). This note grows with the parts.

## Part one: a file that is not UTF-8 (AC-01)

[Finding](../test-findings/2027-01-01-file-that-is-not-utf-8-writes-wrong-letters.md): a schema file or a snippet in Latin-1 was read with the sign for "not readable" in place of every letter that is no UTF-8, and that sign went into the script and into the rows of a customer, with every command saying that all is well. The proof could not see it, because both sides read the file in the same wrong way.

**One function reads them all:** `readText(file, name)` and `textOf(bytes, name)` in `core/src/text-file.ts`. It checks the bytes itself, by the rules of the standard: a short form of a letter and a half of a pair are refused, and the sign U+FFFD written in valid UTF-8 is taken. A byte that is no part of a letter throws `NotUtf8`, whose message names the file, the line and the column in letters, the number of the byte and its value, and says "The files of a project are UTF-8" and "Save the file as UTF-8." A command ends with the code 2 and that one line (`failed` in `cli/src/runner.ts`, which knows the error by its name, so that the start of a command loads nothing for it). The language server shows it as a refusal of the project.

**Read so:** the files of `schema/`, the snippets, the release files, the baselines, the file of rows of `mig baseline --rows`, `migace.yaml` and its relatives, the schemas of `mig schemas`, the answers kept for the LLM, and what the language server reads from the disk. A part has no way to point at a file, so there is nothing to read for that.

**A byte order mark** at the start of any of these files is left out by the same function. A schema file that began with one was a syntax error at a word that looked right ([finding](../test-findings/2027-01-01-small-things-of-the-states-of-a-project.md)).

**The rule as a test:** `tools/text-files/strict-reading.test.ts` fails where the code of a package reads a file with an encoding of Node. Four places are exceptions with a reason, all files of MIG-Ace itself: two notes of the catalogue, a grammar, and the package file that the start reads. `mig release` and `mig ha enable` keep the files that they may have to take back as bytes, which is more exact than before.

**The page:** *Getting started* says with the layout of a project that every file is UTF-8, shows the message, and says that a byte order mark is left out (`tools/website/the-encoding-of-the-files.test.ts`).

**Not read so:** what an author types in an editor, which the editor gives as a text.

Breaks: `tools/break-series/breaks/t5-a-file-that-is-not-utf-8.json`, fourteen, all noticed. Six entries of older files named lines that changed and were written again.

## A red run on Windows that was no defect

The run of `6493816` was red on Windows alone: in `migql/test/server/phases-on-server.test.ts` a statement of the other session took 5390 ms, against 5000 ms. The commit changed nothing that a run on a server uses. To tell a slow computer from a write that waits through the pause of a run, the coder played the test once more on this computer with a third session that holds `orders` for a second and a half, so that the run gets no lock at its first try and pauses for five seconds: the other session still never waited near the limit. So it was the computer of the workflow; the job was started again. If it comes back, the test gets the limit of a try and the pause as two numbers in place of one.
