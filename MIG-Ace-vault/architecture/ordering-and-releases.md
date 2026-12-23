---
type: architecture
status: mixed
---

# Ordering, changes and releases

## Ordering and branching

- Snippets from different branches are merged by plain file merge, and CI decides whether the merged set works. There is no migration graph and no merge migration. **[decided]**
- **Order:** snippets sort by the first release that lists them (releases in version order), then by the timestamp in their name. Snippets that are not released yet come last, by timestamp. This is "branch + timestamp" order. **[direction]**
- Whether the branch is derived from the release files, as written here, or stated in the snippet is **[open]**.
- An installation applies every snippet it has not run, in order, even when some sort before its newest applied snippet. This is normal and is recorded. **[direction]**
- Reordering must always be possible, also after release. **[decided]** Inside a release it is done by changing the timestamp in the name. Optional `before` and `after` constraints exist for cases where a rename is not wanted. **[direction]**
- **References between snippets use the slug**, the name without the timestamp, so that reordering does not break them. **[decided]**
- **Slugs are unique in a project.** The build fails on a duplicate, and it checks that every reference points to an existing snippet and part. Archived snippets count. **[decided]** The ledger and the script use the `uid`.

Why this order and not pure timestamp order: **[direction]**

- On one release line, released history is append-only. The pending snippets of any older release are always the tail of one sequence.
- Every database that comes from an older release line runs the same sequence, whatever its hotfix level. With pure timestamps, each hotfix level gets its own interleaving, and each can break on its own.
- A feature snippet with an old timestamp that is merged after a release no longer sorts into the middle of that release.

What no order can avoid: a snippet merged from an older line is **late** for databases that already ran newer snippets, because a snippet that ran cannot be moved. The build lists the late snippets per supported release.

## Conflicts between release lines

A hotfix snippet `f` on an older line can conflict with a snippet `c` that is already released on a newer line. Nothing on the older line can prevent this, because `c` is not visible there. The conflict shows up when the older line is merged into the newer one. What MIG-Ace does: **[direction]**

1. **Detect it at the merge commit.** The build on the newer line runs both real situations: `f` then `c` (from the releases of the older line) and `c` then `f` (from the releases of the newer line).
2. **Report overlaps even when both runs pass.** A late snippet is compared with every newer snippet that already ran. If both read or write the same columns, the build reports the pair, because the two orders may leave different data.
3. **Resolve it on the newer line.** `c` is marked `changed`, so it is corrected for databases that have not run it and skipped where it ran. `f` gets a version for the newer line in the same way. The ledger records which version really ran.
4. **A condition on order**, such as `when: ran f before c`, lets a repair snippet treat the two histories differently. **[open]**

Recommended process: write a hotfix on the newest line first and port it back. The author then sees `c`. This does not remove the case.

## Changing released snippets

- At run time, a part that already ran is always skipped, whatever its current text says. There is no switch for this. **[decided]**
- The ledger keeps the checksum of the version that really ran, so a repair snippet can target it. **[direction]**
- Formatting never changes a checksum, and an upgrade of MIG-Ace never changes one. The rule and its version are in [Execution and ledger](execution-and-ledger.md). **[decided]**
- **A released snippet is never deleted.** A snippet that a release file lists and that is neither in `migrations/` nor in the archive is an error in every command that compiles, `mig compile` included, and no script is written. A snippet that must not run any more gets `retired`. **[decided]**, [Answers after M6.4](../decisions/answers-after-m6-4.md), 95b.
- **Build guard against accidental edits:** every part of a released snippet must match its hash in at least one release file. Otherwise the part is reported: as a warning while the author works (`mig compile`, `mig make`, `mig baseline`, the language server), as an error in `mig test` and `mig release`. **[decided]**, the two levels on 18 December 2026, see [Answers after M6.4](../decisions/answers-after-m6-4.md). Built with [M7.1](../specs/m7-1-release-files.md).
- **Intentional change:** the author adds `changed: <reason>` to the snippet. The next release records the new hashes, stores the reason and removes the marker, so the guard is active again. **[decided]**
- **Repair snippets** run only where a condition holds, for example where a specific faulty version ran. **[decided]**
- **Repairs that need downtime** must be possible, because a compatibility break will one day go undetected. **[decided]** A snippet can be marked `requires-downtime`. **[direction]**
- **Retired snippets** are never executed again, but stay in the sources because ledgers refer to them. **[direction]**

## Release files

Each release writes one new file. Two branches that release the same cherry-picked snippet create two different files, so no merge conflict arises and no merge driver is needed. **[decided]**

```yaml
# Written by "mig release". Do not edit this file.
format: 2
release: 4.2.0
date: 2027-03-15
fingerprint: s1:5d0c9e7ab1f24c3e8a6b7d90f1e2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4
based-on: [ 4.1.3 ]
checksums:
  01JD3K7M2Q8R5T1V4X6Z9B0C3F: { name: 20270301-0900-orders-priority, parts: { column: v1:3c9e10aa41d2, backfill: v1:a44b07c95e10, default: v1:0d51fe7b2a66, not-null: v1:77a0b4e1c903 } }
changed:
  01JCQ9A0PX3H7K2M8N4R6T1V5W:
    name: 20270110-0900-orders-status
    parts: { add-column: v1:9f3e21ab77c0, backfill: v1:c41d07d2b8f5, not-null: v1:77a0b4e1c903 }
    reason: The backfill overwrote existing statuses. Repaired by 20270115-1200-repair-orders-status
objects:
  - kind: view
    name: v_open_orders
    statement: |
      create view v_open_orders as
        select id, priority from orders where closed_at is null
snippets:
  - migration: 20270110-0900-orders-status
    uid: 01JCQ9A0PX3H7K2M8N4R6T1V5W
    parts:
      - add-column:
          do: alter table orders add column status varchar(20)
      # ... its other parts, and the snippet orders-priority
```

The file is `releases/4.2.0.yaml`. A checksum stands with its rule and 12 digits. **[decided]**

**A release keeps what it shipped.** **[decided]**, [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round; built with [M7.11](../specs/m7-11-releases-keep-what-they-shipped.md).

- The list `snippets` has every snippet that the file records under `checksums` or `changed`, as its file had it at the release: the text of the file, moved in with its comments, without the line `changed:`. The tool reads an entry by taking the indentation away; it does not read the list as YAML. **[decided]** that the snippets are entries of this list; the way of reading is **[direction]**.
- `objects` has every view, function, procedure and trigger of `schema/`, in the order of its files, each with its statement and the comments and grants that belong to it. **[decided]**, question 123. A materialized view is not among them: a snippet changes it, so the baseline and the snippets give it. **[direction]**
- With both, the database of a release is built from the release files alone: the baseline, the snippets up to the release, its objects. The proof of rolling upgrades, `mig test --path` and `mig baseline --release` do so. Nothing searches a git history. **[decided]**
- The checksums guard the copy: a file whose copy of a snippet does not give them, a record without a copy and a copy without a record each stop every command that reads the file. **[direction]**
- `digests` guards the texts (M7.15): the digest of the copy of every snippet, by its `uid`, and of the statement of every entry of `objects`, by its kind and name, as `t1:` and 12 digits of the SHA-256 of the text. The checksums cover what a database runs; the digests cover every character, a comment and a `doc` too. A text that does not give its digest, a text without a digest and a digest without a text each say that the file was edited. The key stands before `objects` and is left out of a release without snippets and objects. It is part of format 2: that format had reached no release of MIG-Ace when the key came. **[direction]**
- The digests of `definitions`, which the proof of rolling upgrades compares, follow from `objects` for a release that was made without `ha.enabled`. Only a file of the form before has neither.
- No file under `releases/` ends in `.migql.yaml`, and none carries the name of a snippet. **[decided]**
- `format` says the form. A file without it is of the form before M7.11, with the checksums under `snippets`: it is read, the guard works with it, and a command that needs what it lacks names `mig release <version> --at <revision>`, which completes the file from a revision that the user names. **[direction]**

- `fingerprint` is the fingerprint of the migration script of the release ([M7.4](../specs/m7-4-fingerprint-of-the-script.md)): the value that is saved and committed. A release file written before M7.4 has none. **[direction]**
- A release file records the name of every snippet, `<time stamp>-<slug>`, as data under `checksums`: `<uid>: { name: …, parts: { … } }`. **[decided]** that the name is recorded, [Answers after M6.4](../decisions/answers-after-m6-4.md), 98; the form is **[direction]**, [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md). Nothing was released before, so no older form is read.
- A released snippet whose name differs from the name of every newest record of it is a finding of the guard, with the two levels of an edit and the same way out, `changed: <reason>`. The name carries the time stamp, and the time stamp is the order. So a snippet can still be moved by its time stamp (question 88), a released one only with a reason. A move into the archive changes no name. `mig release` then lists the snippet under `changed` with its new name, also when no part differs.
- Every message of the guard names a snippet by its name and its `uid` together: `20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W)`. **[decided]**
- A release file lists only snippets that are new or changed. **[decided]**
- A snippet is listed when its current part hashes are not already recorded identically in a release file present in the tree. **[direction]**
- `based-on` names the releases this one builds on. The full content of a release is its own entries plus those of everything it builds on. **[direction]**
- When a release builds on two releases that disagree about a snippet, the snippet is always written into the new file. **[direction]**
- A snippet listed in no release file is unreleased and can be edited freely. **[direction]**

## Archiving

A command moves old snippets into a backup directory and moves the starting schema forward. **[decided]** It also sets `upgrade-from` in the project file to the new starting release, because older releases can no longer be upgraded directly. **[direction]** The archived identities stay in an index, and an installation that has not reached the new starting point is told which release to install first. **[direction]**
