---
type: journal
date: 2026-12-31
---

# M8.7 Branches in an editor: the first plays

By the coder. Spec: [M8.7](../specs/m8-7-branches-and-several-projects.md), AC-01. **Played so far: a branch that is switched, with the language server alone and in VS Code.** Not played yet: several projects in one window. Nothing of the product is built; one play is a test of the editor now.

## How it was played

The bookshop in a git repository with two branches. `feature` has one more table in `schema/`, the snippet that creates it, the line `name: bookshop` in `migace.yaml`, and the release file 1.3.0, written by `mig release`. Both branches have the snippet `shelf-floor`, which adds a column to that table: on `main` its table does not exist, on `feature` it does.

A language server runs in the process of the play, with an editor at its other end that does what VS Code does: it opens a file, sends what is typed, and after a `git checkout` reports every file that changed on the disk in `workspace/didChangeWatchedFiles`. The language server asks an editor to watch every file of the workspace (`**/*`, the pattern of Langium), so an editor that can register a watcher reports a checkout in full. The play is [attachments/m8-7/play-branches.txt](attachments/m8-7/play-branches.txt), a test file that asserts nothing, and what it wrote is [beside it](attachments/m8-7/what-the-play-wrote.txt). The times are of this computer, one run each.

## What happens

| Play | What the editor shows, and after how long |
|---|---|
| A snippet is open, saved; `git checkout feature`, reported | The error "The table shelf does not exist when this part runs" is gone after 0.5 s. Completion offers `shelf`. The names have their colours. |
| `git checkout main` again, reported | The error is back after 0.4 s. Completion no longer offers `shelf`. |
| The same checkout, and nothing is reported | **The error of the other branch stays**, for as long as nobody types: 6 s were waited. One edit of the author, and it is right after 0.9 s. |
| Unsaved changes in a snippet that `feature` has released; checkout, reported | The warning of the guard of released snippets comes after 0.1 s, with the text of the editor against the release file; on `main` again it is gone after 0.1 s. The server checks what the editor holds, against the branch as it is. |
| An open snippet that exists on `feature` only; `git checkout main`, reported | Its findings go. **One edit later it has the note "The names of this snippet are not checked: the file is outside migrations/, the folder of the snippets of the project."** The file is in `migrations/`; it is gone from the disk. The reason is wrong. |
| A table and its snippet written by hand; `git stash`; `git stash pop`, each reported | Right after 0.5 s, 0.4 s and 0.5 s. |
| `git merge` with a conflict in the open snippet | Three errors "Expected a key followed by a colon." at the conflict marks, after 0.1 s. Nothing says that these are the marks of a merge. The names stay "checked" from before. |
| The conflict resolved by hand | The errors go. The guard of released snippets stays, rightly: the merge brought the release file, and the snippet differs from it. |
| A checkout that changes 204 files, reported in five notifications | **Right after 10.0 s.** Back to `main`: 2.6 s. |

## What the plays say about the criteria

- **AC-02 holds for a reported switch of the bookshop,** with room: half a second where two are allowed. It does not hold where the editor reports nothing. Which editors report is a question for the plays in the editors: VS Code registers the watcher; an editor that cannot gets nothing but what it saves itself.
- **The status says nothing about the new check.** During every switch the editor was told no state of the names: the last word stays "checked", also in the ten seconds of the storm, in which what is shown is of the branch before. AC-02 is about what is shown; the status belongs to it.
- **AC-04, the storm.** Ten seconds for 204 files. Whether the server built once or several times was not measured; the play reports the files in five notifications, 30 ms apart, as an editor does. To measure before anything is built.
- **AC-05, a snippet that is gone.** The findings of the project go, which is right. The note that is asked for is there after an edit, with a wrong reason, and not before it.
- **AC-03, the kept states.** The second visit of a branch was faster than the first build of the editor (0.4 s against 2.2 s), so something is kept. Whether it builds nothing, and what the key is, is to read in `cli/src/schema-states.ts` and to measure.
- **AC-06, `migace.yaml` and a release file.** The release file followed the branch: the guard came and went. `migace.yaml` differed by a line that shows nowhere; a play with rolling upgrades on one branch is still to make.
- **A conflict in a snippet** is not a criterion. The three errors are true and say little. A finding that names the conflict would be one line of help; it is a proposal, not a defect.
- **One unsaved edit that breaks a snippet** leaves the snippets behind it unchecked, with a note that names the snippet and its error. That is as designed, and worth knowing when a branch is switched with such an edit open.

## The same in VS Code

A real VS Code 1.151.1 with the extension, its workspace the same repository, and `git checkout` run beside it: nothing is reported by the play, only by VS Code itself. Two runs.

| Play | What VS Code shows, and after how long |
|---|---|
| The snippet is opened and only looked at | The error about the table comes after 8.0 s and 9.1 s: five seconds of looking before the names start, then the build. |
| `git checkout feature` | The error is gone after 0.9 s and 1.3 s. Completion offers `shelf`. |
| `git checkout main` | The error is back after 0.9 s and 1.0 s. |
| An open snippet that exists on `feature` only; `git checkout main` | The tab stays, with the file marked as deleted by VS Code. Its findings are gone. The status bar says "names are not checked", and gives no reason. |

**VS Code reports a checkout by itself,** through the watcher that the language server registers, and the switch is right within the two seconds of AC-02 on this computer. The status bar showed the same text before, during and after every switch.

The first of these plays is a test now, the suite `branches` of `editors/vscode/test/e2e/`: it holds that the finding goes and comes back with the branch and that completion follows, each within a minute, and prints the times. `MIGACE_E2E_ONLY=branches npm run test:e2e` in `editors/vscode/` runs it alone.

## Next

Several projects in one window, in VS Code. Then the language server: the status during a new check, the note of a snippet that is gone, and the storm.
