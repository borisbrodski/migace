---
type: spec
status: open
milestone: M8.3
---

# M8.3 IntelliJ IDEA

## Goal

An author who works in IntelliJ IDEA gets what the VS Code extension gives: the findings of `mig compile` while typing, completion, hover, quick fixes, and the names from the state of a part. The language server is the same.

## Builds on

- [M8.1](m8-1-vscode-extension-and-schemas.md) and [M8.2](m8-2-names-from-the-state-of-a-part.md): everything that matters is in the language server (`mig ls --stdio`).
- [Editor support](../architecture/editor-support.md).

## How to work

First find out, from the documentation of today and not from memory, how a plugin brings a language server into IntelliJ IDEA: the LSP API of the platform, and in which editions and versions it is there; and LSP4IJ, the open plugin of Red Hat, which also works where the API of the platform does not. Write the comparison to the journal: editions and versions covered, what each shows of the protocol (findings, completion, hover, code actions, go to definition, the status of the server), what the author has to install, the licence. Then choose, give the reason, and go on. The choice is a question for the owner only if both ways leave out an edition that many use.

## Acceptance criteria

- **M8.3-AC-01** The comparison and the choice are in the journal before code is written.
- **M8.3-AC-02** A plugin in `editors/intellij/`, built with Gradle, that starts `mig ls --stdio` for a project with a `migace.yaml`: the `mig` of the project when it is installed, otherwise one that the plugin carries or that the settings name. Without Node on the computer the plugin says what is missing, once, with a link to the page.
- **M8.3-AC-03** In a snippet, the same list as M8.1-AC-06 and AC-07 works, and the names of M8.2. What the chosen way cannot show is listed on the page of the editor, not left out without a word.
- **M8.3-AC-04** The schemas of the project (`.migace/schemas/`) are used by the YAML support of the IDE through the reference line of the files; the plugin adds nothing for it and does not report the same finding twice.
- **M8.3-AC-05** The files under `releases/` and `archive/` are not active snippets; a release file opens read-only.
- **M8.3-AC-06** Tests that drive a real IDE without a screen on Linux in the workflow: open the bookshop, wait for the finding of a broken snippet, apply a quick fix, complete a key and a name of a table. Windows and macOS build the plugin and run its unit tests.
- **M8.3-AC-07** `npm run stage` builds the plugin as a `.zip` into the staging folder. It is not published in the marketplace; that is a step of the owner.
- **M8.3-AC-08** The oldest version of IntelliJ IDEA that the plugin supports is named, with the reason, and the tests run on it and on the newest.

## What to write down

What Eclipse will need that is different, as the start of M8.4.
