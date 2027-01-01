---
type: finding
date: 2027-01-01
commit: 65f7e88 (product as of c956427)
spec: T13
severity: misleads
status: in a spec
---

# After a checkout that the editor does not report, old findings stay, also when the snippet is saved or opened again

## What I did

T13 asks for every way to leave errors of the branch before. Two snippets, of which the later one uses a column that the earlier one adds. Only the later one is open. Git changes the earlier one, and the editor reports no change of a file to the language server. That is how it is with a folder in `files.watcherExclude`, on many network drives, and when the system has no watches left.

## What I expected, and why

That something a developer does by habit brings the findings up to date: saving the file, closing and opening it, or opening the file that has changed.

## What I saw

| After the unreported change | The open snippet |
|---|---|
| nothing, for 20 s | still wrong |
| the open snippet is saved | still wrong |
| it is closed and opened again | still wrong |
| the changed snippet is opened too | still wrong |
| a letter typed in the open snippet, and removed | right after 1.1 s |
| the change is reported late | right after 1.0 s |
| another file of the project is reported | right after 0.9 s |

It goes both ways: an error of the other branch stays, or a snippet that is wrong on this branch is shown without an error. The second one is what my table shows. `mig compile` and `mig test` are not affected.

With changes that are reported everything is right, in 0.2 to 1.6 s: another branch and back, a branch without the open file, one with 300 more snippets, `git stash` and `pop`, `git checkout -- .`, a rebase that stops at a conflict and its `--abort`, `git reset --hard`, the folder `migrations/` gone and back. The same, if the editor reports nothing but both snippets are open. While `migace.yaml` cannot be read, the findings of before stay, too; they are right again when it is repaired.

## How often

Always, when the change is not reported.

## What I think the cause is

Opening and saving a document do not ask whether the files of the project still have the times and sizes of the state that is kept. A look at them at `didOpen` and `didSave`, or when the window gets the focus again, would be enough.

## The scenario as data

`node tests/field/editors/unreported.mjs`; the branches: `ONE=1 REPORT=0 node tests/field/editors/branches.mjs`, and `REPORT=1` for the other half. Both with `MIG=<path of mig.mjs>`.
