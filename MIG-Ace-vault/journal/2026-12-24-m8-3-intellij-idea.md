---
type: journal
date: 2026-12-24
milestones: [M8.3]
---

# M8.3 IntelliJ IDEA: the two ways, and the choice

[M8.3](../specs/m8-3-intellij-idea.md)-AC-01 asks for the comparison and the choice before code is written. This note has both. No code of the plugin exists yet.

Read on 24 December 2026, from the pages named at the end, not from memory. What a page did not say is marked so.

## The two ways

**The LSP API of the platform.** JetBrains' own client for language servers, a module of the IDE (`com.intellij.modules.lsp`). A plugin names the server and the files that it serves; the IDE does the rest.

**LSP4IJ.** A client for language servers as a plugin of its own, by Red Hat. A plugin that uses it depends on it (`com.redhat.devtools.lsp4ij`), and the author has both installed.

| | The LSP API of the platform | LSP4IJ |
|---|---|---|
| **Who makes it** | JetBrains, part of the IDE | Red Hat, a plugin in the marketplace, version 0.31.0 |
| **Licence** | That of the IDE; the plugin of MIG-Ace only calls it | Eclipse Public License 2.0; a dependency, not copied code |
| **IntelliJ IDEA** | Yes. Since 2025.2.1 also without a paid subscription, and from 2025.3 IntelliJ IDEA is one distribution for everybody | Yes, "IntelliJ IDEA 2025.3 or more recent": it supports the releases of the last year |
| **The open source builds of IntelliJ IDEA, and the Community Edition up to 2025.2** | No: "not available in IntelliJ IDEA open source builds" | Yes, "all flavours of IntelliJ" |
| **Android Studio** | No | Yes, by its page in the marketplace |
| **The other IDEs of JetBrains** (PyCharm, WebStorm, GoLand, Rider, …) | Yes | Yes |
| **What the author installs** | The plugin of MIG-Ace | The plugin of MIG-Ace and LSP4IJ, which the marketplace installs with it |
| **Findings** (`publishDiagnostics`) | Yes, since 2023.2 | Yes |
| **Completion, hover** | Yes, 2023.2 and 2023.3.2 | Yes |
| **Quick fixes** (`codeAction`) | Yes, since 2023.2, with `workspace/applyEdit` since 2024.1 | Yes |
| **Go to definition** | Yes, since 2023.2 | Yes |
| **Colours of checked names** (semantic tokens) | Yes, since 2024.2.2; a plugin switches it on | Yes, with the refresh that the server asks for |
| **Files that changed on the disk** (`didChangeWatchedFiles`) | Yes, since 2023.3.2 | Yes |
| **Progress while a state is built** (`$/progress`) | Yes, since 2025.3 | Yes, as a background task |
| **The status of the server** | A widget "Language Services" in the status bar, with an entry that the plugin gives | Its own view of the servers, with their logs |
| **A notification of our own** (`migace/names`) | Yes: the plugin gives a client that takes it | Yes, with an interface of the plugin |
| **Grey text** (a finding with the tag "unnecessary") | Not on the page | Not on the page for findings |
| **Findings in a file that is not open** | Not on the page | Not on the page |

## The choice: the LSP API of the platform

- **One plugin for the author.** With LSP4IJ every author has a second plugin of another maker, with releases of its own. With the platform there is the plugin of MIG-Ace and the IDE.
- **It covers the editions that authors of MIG-Ace use.** They write Java with Hibernate, and IntelliJ IDEA is the IDE in question. Since 2025.3 there is one IntelliJ IDEA, and the LSP API works in it without a subscription. What the platform leaves out is Android Studio, which nobody uses for a server with Hibernate, and the open source builds, which few install.
- **Everything of the list is there:** findings, completion, hover, quick fixes, go to definition, the colours of M8.2, the progress, files that changed, and a notification of our own for the status.
- **It follows the IDE.** LSP4IJ supports the releases of the last year only, so both ways need a current IDE; the platform's API is tested by JetBrains with each release.

What speaks for LSP4IJ, and is not chosen: the open source builds and Android Studio. If authors ask for them, the same language server can be brought by a second, small plugin on LSP4IJ; nothing of the server would change.

The spec makes the choice a question for the owner only if both ways leave out an edition that many use. Neither does: LSP4IJ leaves out none, and the platform leaves out none that many authors of MIG-Ace use. So no question; the choice is written here for the review.

## The oldest version: 2025.3

- **2025.3 is the first IntelliJ IDEA that is one distribution for everybody,** with the LSP API also for a user without a subscription (the API itself is free from 2025.2.1 on, in the Ultimate distribution).
- **2025.3 brings the progress of the server** (`$/progress`), which M8.2 uses while a state is built.
- **From 2026.1.4 the classes of the API have new names** (`LspIntegrationProvider` for `LspServerSupportProvider`, and so on). The old names are deprecated and still work, so one plugin built against 2025.3 runs on both. The tests run on 2025.3 and on the newest, as M8.3-AC-08 asks.

## What is to find out while building

The pages do not say these, and the page of the editor will list what turns out not to work (M8.3-AC-03):

- whether a finding with the tag "unnecessary" is shown grey;
- whether findings for a file that is not open are listed;
- how the IDE's own YAML support and the plugin share a file `*.migql.yaml` (M8.3-AC-04, the second half of question 8);
- how a test drives the IDE without a screen with a real language server behind it.

## Sources

- JetBrains, IntelliJ Platform Plugin SDK, "Language Server Protocol (LSP)": https://plugins.jetbrains.com/docs/intellij/language-server-protocol.html
- JetBrains Platform blog, "The LSP API Is Now Available to All IntelliJ IDEA Users and Plugin Developers" (September 2025): https://blog.jetbrains.com/platform/2025/09/the-lsp-api-is-now-available-to-all-intellij-idea-users-and-plugin-developers/
- LSP4IJ, repository and requirements: https://github.com/redhat-developer/lsp4ij
- LSP4IJ, "LSP support": https://github.com/redhat-developer/lsp4ij/blob/main/docs/LSPSupport.md
- LSP4IJ, "Developer guide": https://github.com/redhat-developer/lsp4ij/blob/main/docs/DeveloperGuide.md
- LSP4IJ in the marketplace: https://plugins.jetbrains.com/plugin/23257-lsp4ij/
