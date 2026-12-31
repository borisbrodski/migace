---
type: spec
status: open
milestone: M8.4
---

# M8.4 Eclipse

## Goal

An author who works in Eclipse gets what the other editors give: the findings of `mig compile` while typing, completion, hover, quick fixes, the names from the state of a part, and the colours of native SQL. The language server is the same (`mig ls --stdio`).

## Builds on

[M8.1](m8-1-vscode-extension-and-schemas.md), [M8.2](m8-2-names-from-the-state-of-a-part.md), [M8.5](m8-5-the-editor-after-the-answers.md), [M8.7](m8-7-branches-and-several-projects.md), and what [M8.3](m8-3-intellij-idea.md) found about a second editor.

## Criteria

- **M8.4-AC-01 The way is chosen in the journal before code is written.** The candidates are LSP4E with a small plugin that says for which files which server starts, and the generic editor of Eclipse with TextMate grammars for the colours that need no server. Compare what each shows of the list of M8.1-AC-06 and AC-07, of the names of M8.2, of semantic tokens (the coloured and grey names, the colours of native SQL) and of the notification `migace/names`. What Eclipse cannot show is said on the page, not left out without a word.
- **M8.4-AC-02** A plugin in `editors/eclipse/`, built without a screen by a build that the workflow can run (name it in the journal: Tycho with Maven, or Gradle with a plugin for OSGi bundles; the coder chooses and says why), with an update site as its product. It starts the language server for a project with a `migace.yaml`: the one of the npm package that the project has installed, otherwise one that the plugin brings, with a Node that is found as M8.3 found it; where no Node is found, the message says which is needed and where it was looked for.
- **M8.4-AC-03** The files `*.migql.yaml` open in an editor that has the server; other YAML files of the project keep the YAML support that the installation has, with the schemas of `.migace/schemas/` through the reference line of the files. The plugin needs no other plugin that is not part of the Eclipse IDE for Java Developers; if LSP4E is not in it, the update site brings it.
- **M8.4-AC-04** The rules of M8.7 hold: one server for each project of a workspace, the server of each project's own `migace`, and a branch that is switched. A workspace of Eclipse often has many projects open at once; the limit of M8.7-AC-10 is tried with twenty.
- **M8.4-AC-05** A release file and an archived snippet open read-only. `compile`, `test` and `make` are commands of the plugin that run in the project of the file and show their output in a console of Eclipse.
- **M8.4-AC-06** Tests that drive a real Eclipse without a screen on Linux in the workflow (SWTBot or the test harness of the platform under `xvfb`): open the bookshop, wait for the finding of a broken snippet, apply a quick fix, complete a table name, see a native part coloured, switch a branch. They are not part of `npm test`; a command of their own, named in `CLAUDE.md`.
- **M8.4-AC-07** `npm run stage` builds the update site as a zip into the staging folder. Nothing is published to the Eclipse Marketplace; that is a step of the owner.
- **M8.4-AC-08** The oldest release of Eclipse that the plugin supports is named with the reason, and the tests run on it and on the newest. The page of the editors gets Eclipse, with how to install from the zip.
