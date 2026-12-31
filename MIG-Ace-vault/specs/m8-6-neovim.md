---
type: spec
status: open
milestone: M8.6
---

# M8.6 Neovim

## Goal

An author who works in Neovim gets the language server of MigQL with as little of their own configuration as Neovim allows: the findings, completion, hover, quick fixes, the names from the state of a part, and the colours.

## Builds on

[M8.1](m8-1-vscode-extension-and-schemas.md), [M8.2](m8-2-names-from-the-state-of-a-part.md), [M8.5](m8-5-the-editor-after-the-answers.md), [M8.7](m8-7-branches-and-several-projects.md).

## Criteria

- **M8.6-AC-01** A plugin in `editors/neovim/`, in Lua, without a dependency on another plugin: it uses the LSP client that Neovim has. With it installed (by a plugin manager from a folder or a git address, or by copying it into the runtime path), opening a `*.migql.yaml` under a folder with a `migace.yaml` starts `mig ls --stdio` for that project: the `mig` of `node_modules/.bin` of the project, otherwise `migace` of the path, otherwise a message that says how to install it. Neovim brings no server; the plugin downloads nothing.
- **M8.6-AC-02** The file type is its own (`migql`), set for `*.migql.yaml` and built on YAML, so that the YAML highlighting and indentation that a user has still work and the server attaches to these files alone. Other YAML files are not touched.
- **M8.6-AC-03** What works is the list of M8.1-AC-06 and AC-07, the names of M8.2 and the colours of M8.5 as semantic tokens, with highlight groups that follow the user's colour scheme: a checked name, a part that the run did not reach in grey, and the kinds of words of native SQL linked to the groups that Neovim has for SQL. Where a user has a tree-sitter grammar of SQL injected into YAML, the page says how the two live together. The progress while a state is built shows through the progress messages of the protocol, and a statusline function gives the text of `migace/names` to those who want it.
- **M8.6-AC-04** Commands `:MigCompile`, `:MigTest` and `:MigMake` run the command in the project of the buffer, in a terminal split, and say which project that is.
- **M8.6-AC-05** The rules of M8.7 hold: a server for each project (the root is the nearest `migace.yaml`), the project's own `migace`, and a branch that is switched while buffers are open; Neovim tells a server about changed files only when asked to watch, so say in the journal what was needed for it.
- **M8.6-AC-06** A help file (`:help migace`), and a section of the page of the editors with the lines for the two most used plugin managers and for none.
- **M8.6-AC-07** Tests that run a real Neovim without a screen (`nvim --headless`) in the workflow, on Linux, macOS and Windows: open a snippet of the bookshop, wait for the finding of a broken snippet, apply a code action, ask for completion at a table name, read the semantic tokens of a native part, and two projects in one session. The oldest version of Neovim that is supported is named with the reason, and the tests run on it and on the newest stable one. A command of their own, named in `CLAUDE.md`.
- **M8.6-AC-08** `npm run stage` puts the plugin as an archive into the staging folder. Where it is published is a step of the owner.
