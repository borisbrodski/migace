---
type: test-spec
status: open
---

# T13 The editors

The extension for VS Code is built, and the coder has begun the rules for a switched branch and for several projects (M8.7). Plugins for IntelliJ IDEA, Eclipse and Neovim follow (M8.3, M8.4, M8.6). An editor is where a developer spends the day with MIG-Ace, and no play of yours has opened one yet. Start with VS Code now; take each other editor when its spec is done.

You need a screen, or `xvfb`. Drive the editor as its own tests do (`editors/vscode/test/e2e/` shows how), or through the language server alone (`npx migace ls --stdio`) where an editor adds nothing to the question.

## A day of work

On the tree of T7 and on a project of T10, as a developer who writes snippets by hand:

- A snippet from an empty file, for each construct of MigQL, typed letter by letter with the pauses of a person: what does completion offer at each place, is it right, and is an error shown while the text is simply not finished yet?
- Every mistake that `mig compile` reports, made in the editor: is it shown at the right word, with the same text, and how long after the last key?
- Every quick fix, applied; then `mig test`: is the result right?
- A snippet with native SQL of a hundred lines, with a function in PL/pgSQL: the colours, the names that PostgreSQL does not find, an error of PostgreSQL at its place.
- A release file and an archived snippet, which are to be read-only.
- The commands of the editor, `compile`, `test`, `make`, on the project of the file that is open.
- A project of 200 tables and 500 snippets: the time from a key to a finding, the memory, and whether typing ever stands still.

## Branches and several projects (M8.7)

- The branch is switched while snippets are open: with and without unsaved changes, to a branch without the open file, during a rebase with conflicts in a snippet, `git stash` and back, a checkout that changes hundreds of files. After each: is anything of the other branch still shown, and after how long is everything right? The coder's first play found that a checkout which the editor does not report leaves errors of the branch before: find every way to make that happen.
- Two and five projects in one window: at different releases; with and without rolling upgrades; with different versions of the npm package `migace` installed; one without a package; one inside the folder of another; a folder with snippets and no `migace.yaml`. Does anything of one project ever show in another: a table name in completion, a finding, a setting?
- Two windows on one project. Two editors of different kinds on one project at once: both keep states in `.migace/state/`.
- The editor open while `mig make`, `mig release` and `mig archive` write files of the project.
- Processes and memory after an hour of all this, and after every window is closed.

## Each editor

The same plays in each, and a table that says what each editor shows of: findings, completion, hover, quick fixes, the names of a part, the colours of checked names and of native SQL, the progress while a state is built, read-only files, the commands. Where an editor shows less, is that said on the page?

Install each as its page says, on a computer that has the editor and nothing of MIG-Ace, with Node in another version than the one that the plugin expects, and with no Node at all.
