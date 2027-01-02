---
type: finding
date: 2027-01-02
commit: 04c66bf (product as of 3a6c745)
spec: T14 (a year with Keycloak), T10 (pairs)
severity: stops a developer
status: in a spec
---

# A rule came in `finish`, its column is renamed a release later: the proof says "add phase: finish" to the rename, and with it the build says "leave it out"

## What I did

The neighbours of [the foreign key that came late](2027-01-02-key-added-in-finish-and-its-column-renamed-stops-who-skips-a-release.md), which is corrected.

- 1.0.0: `book.r bigint`.
- 1.1.0: a unique constraint on `r`, in the phase `finish`, as the proof asks. Also played: a check, a unique index, a partial one, a unique constraint over two columns, and `not null`.
- 1.2.0: `r` is renamed to `q`. The snippet is the one of `mig make`:

```yaml
- book-rename-column-r:
    column-rename: { table: book, from: r, to: q }
    new-column:
      - alter table book add column q bigint
      - alter table book add constraint book_r unique (q)
```

Somebody may go from 1.0.0 to 1.2.0 at once.

## What I saw

The proof is red, and rightly: 1.0.0 may write what the rule refuses, and on a server PostgreSQL refuses such a write between the phases. What to do about it:

```text
new-constraint: The table book has the new unique constraint mig_n_fc178a9d_book_r. A write of the application may break it.
Instances of the release 1.0.0 run during the phase start. A part that takes from them what they use belongs in the phase finish: add "phase: finish" to it.
```

With `phase: finish` in this part:

```text
error: column-rename carries both phases: … Leave "phase: finish" out.
```

With `not null` the first message names a constraint that nobody wrote, and no way at all:

```text
alter table book validate constraint mig_sync_book_r_set
ERROR: check constraint "mig_sync_book_r_set" of relation "book" is violated by some row
```

## What I expected, and why

The way, which exists and is proven for all of them. The rule goes out of `new-column`, and behind the rename come the rows and the rule, both in `finish`:

```yaml
- rows-right:
    phase: finish
    do: update book set q = …

- rule-behind:
    phase: finish
    do: alter table book add constraint book_r unique (q)
```

For `not null` the test row of `fill: required` needs a value for `q` too. *Zero downtime* says what the list leaves out, the new column does not get; it does not say that this is the answer here.

## How often

Every time, for the six kinds, where the release that added the rule and the one that renames lie in the same walk. The pair is ordinary: in the year with Keycloak it came with a hotfix.

## What I think the cause is

The advice is that of an ordinary part. For a part with `column-rename` the proof knows the line of `new-column` that made the constraint, for the name `mig_n_…` is derived from it. So it could say: "Take the line … out of new-column, and add the rule behind the rename in a part with phase: finish."

`mig make` could write it so from the start, as it does for the foreign key since 3a6c745: it can see that the rule was added in a `finish` of a release that is in the walk.

## The scenario as data

`MIG= node tests/field/make/late-rule-and-the-two-messages.mjs`: three kinds, the message, the message obeyed, and the way. `MIG= RUNNER= node tests/field/make/late-in-finish-then-rename.mjs`: seven kinds on a server, with the writes of the old program between the phases.
