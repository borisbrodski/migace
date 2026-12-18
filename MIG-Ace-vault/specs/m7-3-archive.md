---
type: spec
status: open
milestone: M7.3
---

# M7.3 `mig archive`: old snippets leave the active folder

## Goal

All active snippets are in one folder, `migrations/`. Snippets that no database can still need are moved by `mig archive` into an archive folder, sorted by year, and the migration script no longer carries them.

Which snippets are old is not chosen by hand: they are the snippets that the ledger of the baseline records. The baseline stands at the oldest version in production, so every database has run them.

## Non-goals

- Deleting archived snippets.
- Folders by year for active snippets. The owner decided for one folder.

## Builds on

- [Answers after M6.4](../decisions/answers-after-m6-4.md): one folder for active snippets, an archive folder sorted by `<year>/<name>`; a single baseline at the oldest version in production. **[decided]**
- [Ordering, changes and releases](../architecture/ordering-and-releases.md): archived snippets count for the uniqueness of slugs and for references. **[decided]**
- [M7.1](m7-1-release-files.md): the guard of released snippets. [M7.2](m7-2-baselines-and-paths-from-git.md): `mig baseline --at`.

## Choices of this spec

Each is **[direction]**; names are provisional.

1. **The archive is the project setting `archive`**, default `archive/`, next to `migrations/`. A snippet with the time stamp `20260518-1000` is in `archive/2026/`.
2. **A snippet is archived by its place.** A snippet in the archive folder is not in the script. `mig archive` is the only thing that should move one there, and it moves exactly those that the baseline records as done or included, in all their parts.
3. **Archived snippets are still read.** Their slugs stay taken, references to them are checked, and the guard of M7.1 still watches them.
4. **The script knows what it left out.** It carries the `uid` of every archived snippet and refuses a database whose ledger lacks one of them: that database is older than the oldest version the project supports.

## Acceptance criteria

- **M7.3-AC-01** `mig archive` loads the baseline (with several, `--from` is needed), finds the snippets of `migrations/` that its ledger records with every part done, skipped or included, and moves their files to `archive/<year>/`, with the year of their time stamp. It prints the files that it moved. Nothing else in a file changes.
- **M7.3-AC-02** `mig archive --dry-run` prints the same list and moves nothing.
- **M7.3-AC-03** A snippet of which the baseline has run only some parts, and a snippet that the baseline does not know, stay.
- **M7.3-AC-04** After `mig archive`, `mig test` passes, and the baseline is not changed.
- **M7.3-AC-05** The script has no statement of an archived snippet. A test compares the statements of the script before and after for the snippets that stay: they are equal.
- **M7.3-AC-06** A run on a database whose ledger lacks an archived snippet stops before the first part, changes nothing, and says: this database is older than the oldest version that this script supports, with the name of the first missing snippet.
- **M7.3-AC-07** An install on an empty database records the archived snippets as `included`, like the active ones.
- **M7.3-AC-08** A condition `ran <slug>.<part>` on an archived part is true in the script, without a look into the ledger. Its other forms, such as a checksum of a released version, still look into the ledger.
- **M7.3-AC-09** A slug that an archived and an active snippet share is the error of today. A reference to an archived snippet is valid. An edit of an archived, released snippet is the finding of M7.1.
- **M7.3-AC-10** A snippet in `archive/` that the baseline does not record as run is an error at build time: the proof could not run it, and no database is known to have it. The message says: move it back, or move the baseline.
- **M7.3-AC-11** A file in `archive/` outside the folder of its year is a warning with the folder where it belongs.
- **M7.3-AC-12** `mig make` writes into `migrations/` only, and its time stamps are later than every snippet, archived ones included.
- **M7.3-AC-13** `mig baseline --at` (M7.2) reads the project of a revision with the archive of that revision.
- **M7.3-AC-14** The bookshop gets an acceptance test: make a baseline of now, archive, add a snippet with `mig make`, prove. The website pages Snippets, Commands and Configuration describe the archive; the status page says what is built.

## Open points

- `mig ls`, which lists active and archived snippets with their state in the baseline.
