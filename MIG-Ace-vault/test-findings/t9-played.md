# T9 played — what the coder has built or corrected since, tried on the day it came

Node 22.22.2 · Temurin 21 · **engine: rootless Podman 4.9.3, not Docker** · PostgreSQL from the official images, the version as named.

## M7.28, part four: a condition is decided once (AC-08 to AC-10), product as of 5874435

`tests/field/conditions/build.sh` makes two projects, one with and one without phases, each with a release whose parts were left out by their conditions, and a release after it. `decided-once.mjs` then changes the rows so that the conditions are true, and lets the runner, `psql` and the library run the same script again. PostgreSQL 18, with phases also 15.

| Play | Without phases | With phases (`migrate`, `start`, `finish`) |
|---|---|---|
| The same script again: nothing is asked, nothing runs; `status` and both dry runs say so and name the part with its day | 3 of 3 | 9 of 9 |
| With `--decide-again`, `decide_again=yes` or `migrateDecidingAgain()`: what has become true runs, also the part whose condition is "that part ran", only in its own phase, and a dry run says it before | 3 of 3 | 7 of 7 |
| With the word, and nothing has become true: the parts stay left out, the application starts | 3 of 3 | 7 of 7 |
| With the word, and the part fails; after the repair the same script goes on | 3 of 3 | **3 of 7: [a finding](2026-12-31-runner-sends-nothing-after-a-failed-run-with-phases.md)** |
| The next release asks every condition again | 1 of 1 | 1 of 1 |
| `decide_again=maybe` stops the run and leaves no mark | 1 of 1 | 1 of 1 |

So AC-08 and AC-09 hold in every play, and AC-10 but for a run that failed.

## M7.28-AC-06: columns that move to another table, product as of 5874435

`tests/field/make/moves.mjs`: the schema of the bookshop is changed, `mig make` writes the snippet, and the statement that the `todo` proposes is put before the drop word for word. `mig test` judges it; then the script runs on PostgreSQL 18 with 300 rows in every table, and the values are counted.

| Shape | The proposal | Result |
|---|---|---|
| Split, the new table has the key of the old one (the page) | works | 300 of 300 values |
| Split of a column that is a reference itself | works | 300 of 300 |
| Split to two new tables with the same column | one proposal for each, both work | 300 of 300 |
| Split, the new table has a key of its own; without a reference; with another mandatory column | leaves the column out | `mig test` stops: [a finding](2026-12-31-proposed-copy-leaves-out-the-key-of-the-new-table.md) |
| A column goes to a table that points to the old one | works | 300 of 300 |
| A column goes to the table that the old one points to, one row each | works | 300 of 300 on the server. `mig test` stops, rightly: the rows of the baseline have several for one |
| The same, with several rows for one | the same statement | the run stops, "more than one row returned by a subquery", and nothing is lost |
| A table goes, with two references between the two | has `?` in it, as the page says | the build stops at it |
| A table gets another name | no copy: `alter table … rename`, with a `todo` to decide | 300 of 300 |

**In none of the shapes is a value lost without a word, as long as the application is stopped.** With rolling upgrades [150 of 350 values are](2026-12-31-split-in-one-rolling-upgrade-loses-values.md). The build waits at every `todo`, and a proposal that does not fit stops the proof.

## The first hour of a Hibernate project, product as of 5874435

The review asked for it in [the note for the next session](../test-specs/next-session.md). `tests/field/first-hour/first-hour.mjs`: 39 kinds of entities as people write them (`Kinds.java`), each in a project of its own and in two releases. Hibernate 7.4.18 writes the schema; the baseline, `mig make`, `mig test` and the releases go by the pages; then the runner upgrades a database on PostgreSQL 18 in Podman, and the application starts with `ddl-auto=validate`, writes a row of every entity and reads all. At the end the database is compared with a fresh install of the same release.

| Kind, and the change of the second release | Plain | With rolling upgrades |
|---|---|---|
| `@Embedded`, a second one; elements in a list, a set and a map; inheritance with a table for each class, joined or apart; a composite key with a reference to it; identity columns; `@MapsId` | ok | ok, both versions at work between the phases |
| Keys from a table (`GenerationType.TABLE`), new in the release | the row that Hibernate inserts is missing; it works without | the same |
| `@Version`, time stamps, names in quotes with capitals and spaces, 15 types of columns, soft delete, a second table, a base class that gets columns, `@Check`, `@Comment`, indexes and unique constraints without a name | ok, after a value for each `todo` | not proven at the first try, see below |
| `@ManyToMany`, and a list with `@JoinColumn` | ok | the walk fails at the new reference: [known](2026-12-31-new-reference-column-has-no-way-through-the-proof.md) |
| An enum as text; inheritance in one table | the first baseline [stops](2026-12-31-first-baseline-stops-at-an-enum.md), and a dump in its place [is not taken for the same](2026-12-31-dump-rewrites-in-list-and-the-proof-sees-a-difference.md); behind that ok | [the old version fails when it reads the new value](2026-12-31-new-enum-value-stops-the-old-version.md) |
| An enum as a number | ok | the same |
| An enum of the database | [the `todo` gives a wrong reason](2026-12-31-new-label-of-an-enum-is-called-a-conversion.md); with the right line ok | the same as above |
| An enum of the database, new in the release | [two casts are missing](2026-12-31-proof-is-silent-about-objects-it-does-not-compare.md) | the same |
| `@Lob` | [the first baseline stops](2026-12-31-first-baseline-stops-at-a-lob.md) | ok behind that |
| `allocationSize` | ok | [duplicate keys, or the old version does not start](2026-12-31-changed-increment-of-a-sequence-is-proven.md) |
| `@Table(schema = …)`, for one entity or for all | [proven, and the column is missing](2026-12-31-table-of-another-schema-is-proven-unseen.md) | the same |
| `hibernate.default_schema` | stops at the first command | not reached |

**Without rolling upgrades MIG-Ace carries what Hibernate writes well.** Behind the first baseline, no upgrade failed, no application stopped at a table of its own schema, and `mig make` had nothing left to write after its first run.

**With rolling upgrades every mandatory column costs several rounds.** The driver does what the message says, "add phase: finish to it", and comes to one of two next errors: the part stands before others of the phase `start`, or the part that makes the column mandatory fails in `finish`, because the old version has written rows behind the part that fills them. Both follow from what `mig make` writes ([known](2026-12-31-make-does-not-write-phase-finish.md), M7.34-AC-07). The second one is worth a case of its own there: the fill has to come once more in `finish`.

**Two versions on the very columns that change.** An instance of 1.0.0 runs through `start` and writes 300 rows, one of 1.1.0 writes 150 beside it, both read all rows, and a new instance of 1.0.0 starts after them:

| Change | Result |
|---|---|
| A mandatory, unique column gets another name | ok: 450 rows, each version with its own column |
| A reference gets another name | ok, after one `phase: finish` that [no message names](2026-12-31-renamed-reference-stops-at-the-name-of-its-key.md) |
| Mandatory columns with a unique constraint go; an entity goes; a mandatory column becomes optional | ok |
| An optional column becomes mandatory | ok, with a second fill in `finish` |
| New mandatory columns with a default in the entity, or with one between the phases | ok |
| A new mandatory column without a default, `@Version` | proven, and [the new version fails at the rows of the old one](2026-12-31-new-version-reads-empty-values-between-the-phases.md) |
| `int` becomes `long` | not proven, as decided: a new column (question 113) |
| A new constant, another `allocationSize` | see the table above |

Without rolling upgrades all of these pass.

A dump of a real database as the first baseline works, apart from the lists of a `varchar`.

## M7.28-AC-07: the trigger of the bookshop, product as of d8131a7

A database of 1.2.1 and an item of 3 pieces at 2,147,483,647: refused before, by `refresh_order_total()`. After the upgrade to the bookshop of today the order has 6,442,451,931; a change of the item gives 8,589,935,578, and when the item goes the total is the sum of the others. The upgrade replaces the trigger and leaves the function of before in place, as its comment says. PostgreSQL 18, Podman.

## The changes of an ordinary week, product as of b7063b8

Thirteen more kinds for `tests/field/first-hour`, PostgreSQL 18. "Refused" means that `mig test` stops the developer, so no customer meets it.

| Kind, and the change of the second release | Plain | With rolling upgrades |
|---|---|---|
| `HibernateSix`: from `hibernate_sequence` to a sequence for each entity | **proven, and the application cannot write**: [finding](2026-12-31-new-sequence-starts-at-one-for-old-rows.md) | the same, from `start` on |
| `SequenceRenamed`, `IdentityToSequence` | the same | the same |
| `SequenceToIdentity` | the same | not played |
| `TableRenamed`: another name for the table of an entity | the same | refused |
| `Zoned`: `LocalDateTime` to `OffsetDateTime` | works, and [the values depend on who runs it](2026-12-31-converted-times-depend-on-who-runs-the-script.md) | not played |
| `Shorter`, `OrdinalToString`: a conversion with `using` | works as native SQL alone: [finding](2026-12-31-using-is-asked-for-and-not-known.md) | not played |
| `LongerKey`: `Integer` to `Long` for the keys | works | not played |
| `OneToManyJoin`: a join table becomes a column | works | refused, by the cause of [the new reference](2026-12-31-new-reference-column-has-no-way-through-the-proof.md) |
| `TextGrows`: `varchar(255)` to `text` | works | refused (question 176) |
| `SoftDelete`: a new mandatory column | works | refused |
| `UniqueTogether`: a unique constraint over two columns, and an index | works | works |

**Windows line endings** in every file of a project: the same fingerprint and the same script but for the time of the build.

**Rows that a new database needs:** [a finding](2026-12-31-rows-a-new-database-needs-are-missing-in-silence.md).

**The 26 cases with both versions writing** ([T7](t7-played.md#both-versions-write-the-column-that-changes)) and eight more, again with this product: as before, which is right, since none of the findings is `corrected` yet.
