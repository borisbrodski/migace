---
type: spec
status: open
milestone: M7.11
---

# M7.11 Releases keep what they shipped

## Goal

A release file holds everything that is needed to rebuild the database of its release: the whole content of its snippets, and the text of its views, functions, procedures and triggers. The proof, the guard and a moved baseline read it from there. No command searches a git history.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round: the snippets as entries of the list `snippets` of the release file; the text of the objects (question 123); git is not given up, but nothing searches a history. **[decided]**
- [M7.1](m7-1-release-files.md), [M7.2](m7-2-baselines-and-paths-from-git.md), [M7.7](m7-7-names-in-releases-and-plain-aliases.md), [M7.9](m7-9-proof-of-rolling-upgrades.md).

## Choices of this spec

Each is **[direction]**; names of keys and options are provisional.

1. **The form.** `snippets` becomes a list. An entry is the snippet itself, as its file has it, moved in with its comments. The recorded checksums, which are the map `snippets` of today, move to the key `checksums`. A snippet under `changed` is in the list as well, with its new content. The file gets a `format` number.
2. **What a release holds:** the snippets that are new in it, and those changed since the release it is based on. A snippet is found by going back along `based-on`.
3. **The objects** are under the key `objects`: for each view, materialized view, function, procedure and trigger of `schema/` its kind, its name and its statement as a block of text. The digests of M7.9 stay and cover procedures too.
4. **A release file of the old form** is read. A command that needs what it lacks stops and names the release and the way to add it (M7.11-AC-09).
5. **The bookshop** gets its four release files written again in the new form. Nothing was released to anybody, so nothing has to be kept.

## Acceptance criteria

The file:

- **M7.11-AC-01** `mig release <version>` writes the form of choice 1 to 3. The file is one YAML document, starts with the line that says not to edit it, has its short keys first and the list last. A JSON Schema for it is committed next to the schema of a snippet and uses that for the entries.
- **M7.11-AC-02** A snippet read back from a release file gives the same parts, with the same checksums, the same test data, the same `doc` and the same comments as its file had at the release. A test does it for every snippet of the bookshop and for snippets with block text, with a comment in the first line, with the line of the schema for editors, and with Windows line ends.
- **M7.11-AC-03** No file under `releases/` ends in `.migql.yaml`, and none carries the name of a snippet. The language server and `mig compile` take nothing under `releases/` for an active snippet.
- **M7.11-AC-04** A release file whose copy of a snippet does not give its recorded checksums stops every command that reads it: the release file was edited, with the file, the snippet and the part.

The guard:

- **M7.11-AC-05** The message for a released snippet that was edited shows what changed: the lines of the released content and of the file, as a short comparison, after the names that it shows today. Long comparisons are cut with a count of the lines left out.

The proof and the paths:

- **M7.11-AC-06** A walk of the proof of rolling upgrades builds the state of its release from the snippets as the release files have them, not from the files of today, and loads the objects of that release from `objects`. This closes question 115, (b) and (c).
- **M7.11-AC-07** `mig test --path <release>,<release>,…` replays an upgrade path from the release files, without git: each step runs the snippets as they were at that release and brings the objects to those of that release. A revision of git in a path still works as in M7.2, and both can be mixed.
- **M7.11-AC-08** `mig baseline <name> --release <release>` moves the baseline to a release from the release files, without git: it loads the baseline, runs the snippets as released up to that release with their test data, and writes a dump that has the objects of that release. `--at <revision>` stays as it is. The checks of M7.5 for a settled state hold for both.
- **M7.11-AC-09** A command that needs the content or the objects of a release file of the old form stops and says: `mig release <version> --at <revision>` adds them from that revision. That command reads the project at the revision, checks that every snippet gives the checksums that the release file records, and writes the file in the new form; with another checksum it changes nothing and names the snippet. This is the one place where a release is completed from git, and the revision is always named by the user.
- **M7.11-AC-10** No command looks through a git history by itself. A test runs every command of this spec in a project folder without a repository, with release files of the new form, and all of them work.

A view and a column, from question 123:

- **M7.11-AC-11** On a real PostgreSQL, without HA: the older release has a view that uses a column; the newer one changes the type of that column in a snippet and has the view in a new form. And the same with a column that a snippet drops and a view that is gone. The upgrade runs, and the proof of `mig test` meets the case because the baseline has the view. If the script fails here today, that is a finding to correct in this milestone: write it to the journal first.

## What to write down

The size of the release files of the bookshop before and after. What a release file of the old form lacked in practice.
