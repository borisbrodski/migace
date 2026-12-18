---
type: spec
status: open
milestone: M7.3
---

# M7.3 Snippets in folders by year

## Goal

A project with many snippets does not keep them all in one folder. `mig make` writes a new snippet into a folder of its year, or of its year and month.

Snippets in sub-folders are found since M1.1. What is new is where the tool writes, and a check that a file is where its time stamp says.

## Builds on

- [Answers after M6.4](../decisions/answers-after-m6-4.md): snippets in `<year>/`; a finer division for large projects. **[decided]**
- [M1.1](m1-1-migql-follow-up.md), AC-04: files in sub-folders are found.
- [M6.1](m6-1-mig-make.md): the files that `mig make` writes.

## Choices of this spec

**[direction]**, the name is provisional.

1. **The project setting `migrations-layout`** has the values `year`, the default, `year-month`, and `flat`. With `year` a snippet is in `migrations/2026/`, with `year-month` in `migrations/2026/12/`, with `flat` in `migrations/`.
2. **The folder comes from the time stamp of the file name.** It says nothing about the order: the order is by time stamp over all folders, and a slug is unique over all folders, as today.

## Acceptance criteria

- **M7.3-AC-01** The setting is built as a project setting, with its three values; `mig config` shows it. Another value is an error.
- **M7.3-AC-02** `mig make` writes every snippet into the folder of its time stamp under the layout, and creates the folder. Snippets written in one run around the turn of a year go to their own years.
- **M7.3-AC-03** A snippet in another folder than the layout says is still found, ordered and run as today. `mig compile` gives a warning at the file with the folder where it belongs. A snippet of `mig make --empty` and the quick fixes follow the layout too.
- **M7.3-AC-04** The order of the snippets, the script, every checksum and the release files do not depend on the layout: a test compiles the bookshop in the three layouts and compares the scripts byte for byte.
- **M7.3-AC-05** Two snippets with the same slug in different folders are the error of today, and the message names both files.
- **M7.3-AC-06** The time stamp that `mig make` chooses is later than every snippet in every folder.
- **M7.3-AC-07** The bookshop moves to `migrations/2026/`. The website shows the folders on the pages Snippets, Getting started and Configuration; the status page says what is built.
- **M7.3-AC-08** Messages and reports show the path with its folder, relative to the project, with `/`.
