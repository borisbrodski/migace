---
type: spec
status: open
milestone: M10.1
---

# M10.1 Two views of the documentation

## Goal

The website shows MIG-Ace from two views: that of the developer who writes migrations, and that of the host who runs them. Each reads a whole path in their own words and never has to read the other one.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round: two views, many things described twice, in other words and with another accent; two kinds of operation, automated and by hand, both documented. **[decided]**
- The pages of `website/src/pages/docs/` as they are.

## Choices of this spec

Each is **[direction]**.

1. **Two paths and a shared part.** The documentation starts with one question: do you write migrations, or do you run an application that brings them? Each answer leads to a path with its own first page and its own order. The glossary, the status and the quality page are shared.
2. **A page belongs to one view.** A page of the host does not use the words of MigQL and does not send the reader to a page of the developer to understand a step, and the other way round. A link to the other view is offered at the end, as "how this looks from the other side".
3. **The host is the person who answers for the database and the cluster:** an administrator of a database, an operator of a platform, or somebody who runs the application at home. The pages do not assume Kubernetes; it has its own pages inside the path.

## Acceptance criteria

- **M10.1-AC-01** Every page of the documentation has `audience: developer`, `host` or `both` in its front matter. The navigation shows the two paths; a page with `both` is in the shared part. A test fails for a page without it.
- **M10.1-AC-02** The path of the host has, each as a page of its own, in this order: what MIG-Ace does to a database and what it never does (its own schema only, its tables, the rights it needs); the first install into an empty database; an upgrade with the application stopped; an upgrade without downtime, with `start`, `finish` and who decides when; the three ways to run `start` in a cluster and the two ready sets of values; doing every step by hand; what a failed run leaves and how to go on; a database that is older than the oldest supported version; the messages of the runner and of the start check, each with what to do; the rights in the database and in the cluster; OpenShift; settings of the connection that an application with rolling upgrades needs.
- **M10.1-AC-03** The path of the developer keeps the pages of today, put in order: the first project, snippets and MigQL, test data, the proof, generated snippets, releases, changes that are safe in a rolling upgrade and how to write the others, the Gradle plugin, the editor.
- **M10.1-AC-04** A table in the vault, `website/two-views.md`, lists every topic that both views have, with its two pages. For each such topic both pages exist, and neither is a copy: a test fails when two pages share more than a few sentences word for word.
- **M10.1-AC-05** Every command and every message on a page of the host is real: the acceptance tests of M7.13 and M7.14 run the commands of these pages, and the texts of messages are taken from the code by the build of the website, not typed.
- **M10.1-AC-06** A page of the host has no word of this list unless it explains it in the same sentence: snippet, part, MigQL, checksum, baseline, walk. The test of the website has the list.
- **M10.1-AC-07** The start page of the website offers both paths above the fold, and each first page says in three sentences what the reader will be able to do at the end of the path.
- **M10.1-AC-08** The pages follow the writing rules of the website that exist; the review of the owner is on the two first pages before the rest is written: build these two, push, and stop for the answer.

## What to write down

Topics that turned out to need a third view, such as a person who only reviews migrations.
