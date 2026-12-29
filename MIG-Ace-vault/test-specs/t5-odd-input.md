---
type: test-spec
status: open
---

# T5 The developer's side, with odd input

## Goal

To find what breaks when a project does not look like the bookshop: in `mig make`, `mig compile`, `mig test`, `mig release`, `mig baseline`, `mig archive`, `mig ha enable`, the Gradle plugin and the editor.

## Input to start with

**Names.** Tables, columns, constraints, indexes, views and functions with capital letters, with spaces, with quotes inside, with words that SQL reserves, with letters of other scripts, with the longest length PostgreSQL takes and one more, two that differ only by case, a schema that is not `public`, a prefix of the ledger that is not the default.

**Types and objects.** Every type PostgreSQL has that Hibernate can write: arrays, JSON, ranges, enums, domains, intervals, network addresses, numbers with and without scale, identity and serial, generated columns, partial and expression indexes, exclusion constraints, deferred constraints, partitioned tables, inherited tables, comments on everything. What does `mig make` write for each change of them, and does its own round trip hold?

**Sizes.** A project with 2,000 snippets, with 500 tables, with a snippet of 300 parts, with a native part of 5,000 lines, with a row of test data of 2 MB, with 60 releases, with a baseline of 500 MB (within the million rows). How long does each command take, what does it print while it works, and does the editor stay usable?

**States of a project.** Empty. Without git. With a history that was rewritten. With two branches that both released. With a release file edited by hand, deleted, from an older format. With snippets that have the same time stamp, the same `uid`, the same name. With a baseline that is missing, broken, newer than the newest release. With `migace.yaml` wrong in every way one can think of. In a folder with a space, a non-Latin letter, a very long path; on Windows and macOS if you have them.

**People.** Follow "Getting started" on the website to the letter on an empty computer, and write down every step that did not do what the page said. Then do it as an impatient person would: skip steps, run commands in the wrong order, stop them with Ctrl-C at the worst moment and go on.

**Hibernate.** The Spring sample with entities changed in the ways developers change them: a field renamed, an entity split, an inheritance strategy changed, a relation turned around, a column made lazy, a converter added. Does `mig make` propose what a developer would write, and where does it guess wrong?

**Two limits that only you can hold.** The workflow of the project runs on shared computers and holds only loose ceilings of time. On your computer, measure and write down, ten times each and after every larger change of the editor: the time from opening a snippet in VS Code until the extension is ready (the limit is 2 seconds), and the time from an edit in a snippet of a project with 200 tables until its names are checked (the limit is 1 second; `tests/acceptance/names-speed.test.ts` shows how it is measured). A value over the limit in more than one of ten tries is a finding.

## What to write down

The table of what was played. Every finding. Times for the sizes, as a table that can be compared after a later change.
