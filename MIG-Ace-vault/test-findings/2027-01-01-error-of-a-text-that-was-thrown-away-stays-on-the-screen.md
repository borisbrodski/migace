---
type: finding
date: 2027-01-01
commit: ca5d9bf
spec: T13
severity: misleads
status: in a spec
---

# A snippet is closed without saving, and the error of the text that was thrown away stays in the list of problems

## What I did

In VS Code 1.151.1 on Linux, with a copy of the bookshop: open the last snippet, type a part `update customer set not_there = 1 where id = 1`, see the error, close the editor and do not save.

## What I expected, and why

The text is gone, and its error with it. The file on the disk never had it.

## What I saw

| | Errors about `not_there` |
|---|---|
| typed | 1 |
| 2 s after it was closed without saving | **1** |
| 10 s after it | **1** |
| opened again from the list of files | 0 |

The name of the file stays red in the tree and in the list of problems, for a file that nobody has open and that is right. `mig compile` has nothing to say. Whoever clicks the problem opens the file, and then it goes.

**Another snippet keeps its view too.** I saw this through the language server alone, not in VS Code: an earlier snippet adds a column and is closed without saving, and the last snippet, which is open, uses the column. The last one shows no error, until one more key is typed in it; then `The table customer has no column not_there when this part runs`. Completion does not offer the column, which is right.

**An editor that is not VS Code may keep it longer.** With my own client, which sends the file anew as version 1 when it is opened again, the error came back with the opened file and stayed for 20 seconds, until the first key. Reverting the text and closing the file within 50 ms does the same; with 300 ms in between it was right.

## How often

Every time: 2 of 2 in VS Code, 4 of 4 with the client when the error had been shown and the file was closed within 50 ms or without a revert.

## What I think the cause is

The end of an open file does not start a new look at the project from the disk, and what was found for its last text stays. That the error comes back with the same version number speaks for a result that is kept by the number.

## The scenario as data

- VS Code: `HEAD=<a built checkout> VSCODE=<program> xvfb-run -a node tests/field/editors/vscode/run.mjs thrown-away.cjs`
- The language server: `MIG=<mig.mjs> PROJECT=<examples/bookshop> node tests/field/editors/thrown-away.mjs`
