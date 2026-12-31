---
type: spec
status: in work
milestone: M8.7
---

# M8.7 Branches and several projects in an editor

Asked for by the owner on 31 December 2026: the editors have to behave correctly when a branch is switched and when several projects with different setups of MIG-Ace are open. It is a spec of the language server first, so that every editor (M8.1 VS Code, M8.3 IntelliJ IDEA, M8.4 Eclipse, M8.6 Neovim) gets it by the same code, and of each editor where the editor decides.

## What goes wrong today, as far as the review knows

Not tried by the review. To find out is the first criterion. What to look at: the state of a project is built once and kept as files in `.migace/state/`; a language server takes changed files of its own folders only; the names of a file start with its first edit; one language server runs for each project, the one of the npm package that the project has installed.

- **M8.7-AC-01 Play it first, and write what happens into the journal.** With the bookshop in a git repository with two branches that differ in `schema/`, in the snippets, in a release file and in `migace.yaml`: switch the branch while a snippet is open, with and without unsaved changes; switch to a branch where the open snippet does not exist; rebase and merge with conflicts in a snippet; `git stash` and `git stash pop`; a checkout that changes two hundred files at once. And with two and with five projects open in one window: two copies of the bookshop at different releases, a project with rolling upgrades and one without, two projects with different versions of the npm package `migace`, a project without an installed package, a project inside the folder of another, a folder that is no project. For each: what do the findings, the completion, the coloured names and the status show, and after how long are they right?

## A branch is switched

- **M8.7-AC-02** After any change of files that the editor did not make itself (a checkout, a pull, a merge, a stash, a tool that writes files), every finding, name and colour that the editor shows is that of the files as they are now, within two seconds after the last file changed for a project of the size of the bookshop, and within the limits of M8.2 for one of 200 tables. Nothing of the branch before stays visible: no finding at a line that no longer exists, no name of a table that the new branch does not have.
- **M8.7-AC-03** The kept states of `.migace/state/` are keyed by what they are built from: the baseline, the snippets before with their checksums, `schema/` where it matters, the settings, and the version of MIG-Ace. A state of another branch is never taken for this one; it is kept, within the limit of memory of M8.2, so that switching back costs nothing. A test switches between two branches ten times and holds that the second visit of each builds nothing.
- **M8.7-AC-04** Many files that change at once are one change: the language server waits for the storm to end, then builds once. An edit of the author during the storm is not lost and not checked against half a branch.
- **M8.7-AC-05** A snippet that is open and no longer exists on the new branch stays as the editor has it, without findings of a project, with one note that says why. A snippet with unsaved changes over a file that changed on disk is the editor's own question to its user; the language server checks what the editor holds.
- **M8.7-AC-06** `migace.yaml`, a release file or a baseline that changes with the branch is read again: the rules of rolling upgrades, the HA baseline, the guard of released snippets all follow the branch. A branch whose `migace.yaml` is broken shows that as the one finding in that file, and the snippets get basic support until it is whole.

## Several projects

- **M8.7-AC-07** A project is a folder with a `migace.yaml`. Every project of a window has its own language server and its own state, started when a file of it is first looked at and ended when its last file is closed and a time has passed. Nothing of one project is ever offered or reported in another: not a table name, not a finding, not a setting.
- **M8.7-AC-08** Each project uses the language server of the `migace` that it has installed, so that the editor says what the build of that project will say; a project without one uses the server that the editor brings, and says so in the status. Two projects with two versions run two versions at once. A project whose installed version is too old for the editor to talk to (name the oldest in the journal) gets a message with the two version numbers, not a silent failure.
- **M8.7-AC-09** A project inside the folder of another project belongs to itself; a file belongs to the nearest `migace.yaml` above it. A folder with snippets and no `migace.yaml` gets basic support and a note.
- **M8.7-AC-10** Memory and processes are bounded: the settings of M8.2 hold for each project, a setting limits how many language servers run at once (the least recently used one is ended, and starts again when its project is looked at), and closing a window ends every process it started. A test opens ten projects and counts processes and memory.
- **M8.7-AC-11** The commands of an editor (`compile`, `test`, `make`) run in the project of the file that is looked at, and say which project that is before they run.

## The tests

- **M8.7-AC-12** The plays of AC-01 become tests: those of the language server alone in the slow stage, with a real git repository through `tools/testing/git.ts`; those that need an editor in the tests of each editor, at least "switch a branch with a snippet open" and "two projects with different releases in one window". The page of the editors says what holds for all of them and what differs.
