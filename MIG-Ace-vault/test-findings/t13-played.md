# T13 played: the editors

1 January 2027, products from c956427 to d26ea15. VS Code 1.151.1 on Linux (arm64) under `xvfb`, without a network; the rest through the language server as the extension starts it, `mig ls --stdio`. The plugins for IntelliJ IDEA, Eclipse and Neovim are not built yet, so the table *Each editor* has one column and is not here.

**In short:** the editor says the same as `mig compile`, at the right word, in well under a second, and it follows branches, several projects and several windows without mixing anything up. What is wrong is at the edges: quick fixes, a change of a file that the editor does not report, and a name inside a loop.

## A day of work

| Play | Result |
|---|---|
| 44,697 unfinished texts: every prefix of the snippets of the manual | the server lives; `migration:` without a name ended it, [corrected](2027-01-01-language-server-ends-at-migration-without-a-name.md). [Some findings speak of "undefined"](2027-01-01-unfinished-text-gets-findings-about-undefined.md) |
| 25 mistakes, made in the editor and given to `mig compile`, with and without rolling upgrades | the same text at the same place, every time. The editor knows more: names, and what an older version can no longer do. One note stands at the part in `mig compile` and at the action in the editor |
| Every quick fix, then `mig test` | 7 right. [A foreign key loses its `on delete`](2027-01-01-quick-fix-of-a-foreign-key-forgets-on-delete.md), [a check becomes broken YAML](2027-01-01-quick-fix-of-a-check-writes-broken-yaml.md) |
| 150 lines of native SQL, thirteen mistakes | twelve at the right word, also behind umlauts and typographic quotes. [One is not seen](2027-01-01-loop-that-meets-no-row-is-proven.md), and by `mig test` neither |
| A release file and an archived snippet | read-only, with a line that says why |
| `compile`, `test`, `make` from the palette | run the tool of the project, in a terminal of the editor |
| 200 tables and 500 snippets | completion 42 ms behind a key, 0.6 s at the longest. The first finding of a name after 2 to 5 s, each one after it 0.3 to 0.7 s. 780 to 940 MB. Typing never stood still |
| The packed extension in an empty VS Code, with a `node`, `npm` and `npx` on the path that only fail | works, and calls none of the three |

## Branches and several projects

| Play | Result |
|---|---|
| Another branch and back, a branch without the open file, 300 more snippets, `git stash` and `pop`, `checkout -- .`, a rebase with a conflict and its `--abort`, `reset --hard`, the folder `migrations/` gone and back | right after 0.2 to 1.6 s |
| The same, and the editor reports no change | [wrong until the next key](2027-01-01-a-checkout-that-is-not-reported-leaves-old-findings.md), when the changed snippet is not open |
| Projects beside each other, one inside another, a folder without `migace.yaml`; with and without rolling upgrades | each has a server of its own, and nothing of one shows in another |
| Five projects at once, two of them with an older tool | right. 3 GB, and the same after a minute without a key. The page says "about 600 MB"; it does not say that this is for each project that is open |
| Two windows on one project, with twenty opposite edits at once | each shows its own text |
| `mig compile`, `test`, `make` and `release` while two windows are open | all work, and the editor knows the new release 20 ms later |
| A window is closed, a window dies, every file of `.migace/state/` is cut in half | no process is left, no lock, and the next start is right |

| Two windows at work on the bookshop | [both reach 2,060 MB within three minutes](2027-01-01-two-windows-on-one-project-use-up-the-memory-and-lose-the-names.md), and the names are no longer checked |
| An hour of work in one window without a break: 3,653 steps, with 539 files opened, 308 saved, 329 changes of the branch, 6,907 completions, 85 times `mig compile` beside it | right. 833 MB after five minutes and 863 MB after sixty, `.migace` 19 MB all the time, no process left, none besides the server in between. The slowest finding came after 2.3 s, the slowest completion after 0.2 s. At the end one error stood in a file that is right, for a text that was typed and thrown away: [known](2027-01-01-error-of-a-text-that-was-thrown-away-stays-on-the-screen.md) |

Not played: Windows and macOS, the extension for YAML of Red Hat beside this one.

## To play it again

`tests/field/editors/`, each with `MIG=<path of mig.mjs>`: `first.mjs`, `survives.mjs`, `prefixes.mjs`, `broken-texts.mjs`, `fixes.mjs`, `fixed.mjs`, `native.mjs`, `large.mjs`, `branches.mjs`, `unreported.mjs`, `projects.mjs`, `five.mjs`, `windows.mjs`, `hour.mjs`, `memory.mjs`, `restless.mjs`, `restless2.mjs`, `thrown-away.mjs`, `behind.mjs`, `agree.mjs`; in VS Code `vscode/run.mjs`. VS Code: the suites of `editors/vscode/test/e2e/run.mjs`.
