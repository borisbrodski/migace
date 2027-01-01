# T10 played: a year of a Hibernate project

Can a Hibernate team use this? **With the application stopped: yes, if it reads what `mig make` wrote, and one kind of change has to be watched. With rolling upgrades: for new fields, new sequences and most removals; not for a changed type, and not for a renamed table.**

193 changes of entity classes, each played twice from the two sets of classes to the running application: Hibernate 7.4.18 writes both schemas, `mig make`, the answers of a developer, `mig test`, `mig release`, a database on PostgreSQL 18 with a year of rows, the upgrade, and both versions of the application that save, load, change and delete. Every value that an application wrote is compared with what each version reads afterwards, and the schema with a fresh install. All of it was played on 1 January 2027, on builds from 1be5f25 to a3dfa99. A change that broke was played again with a better answer of mine or a newer build, and the table has the last result.

| | right | right by hand | by the change itself | finding | no way | not judged | open |
|---|---|---|---|---|---|---|---|
| Application stopped | 135 | 27 | 15 | 8 | 1 | 7 | 0 |
| Rolling upgrade | 53 | 8 | 23 | 37 | 66 | 6 | 0 |

**In the afternoon of 1 January** 61 lines that had needed a hand or had a finding were played again with the application stopped, with 788737a (M7.40-AC-01 to AC-07). Eleven became right by nothing but the answers to the `todo`s, among them the two naming lines that lost every row in the morning. None became worse. The count above is made by `tests/field/first-hour/count-year.py`.

The table is kept current: on 1 January at one o'clock six plays went from *finding* to *right* with the product as of 5031f46, those of an audited entity, of an embedded value with other names, and of an order column. The thirteen rolling lines that need "a trigger by hand" have [[2027-01-01-trigger-for-a-moved-column-starts-after-the-copy|no safe form within one release]].

- **Right**: every value arrived, both applications worked, and the developer did no more than answer the `todo`s.
- **Right by hand**: the same, but something had to be written into the snippet that no `todo` proposes as it is needed: a conversion with `using`, the start of a new sequence, a copy between tables.
- **By the change itself**: the rows or the values go, or the old version cannot know them. No tool can help.
- **No way**: `mig test` refuses every form that I tried. Nothing is lost.
- **Not judged**: my comparison cannot tell, mostly because the rows have new keys.

## What the owner should know

1. **Repaired with the application stopped, M7.40; a rolling upgrade still cannot rename a table. What it was:** **rows are lost without a word when a name and something else change together.** A naming strategy, which is one line in the settings, drops each table with two words in its name and creates it anew, empty. No `todo`, and "Proven". The same for a renamed field that also gets longer. This is the worst of T10: [[2027-01-01-rename-with-one-more-change-is-a-drop-without-a-todo]]. A `@ManyToOne` that becomes a `@ManyToMany` loses its links in the same way: [[2027-01-01-links-are-lost-when-a-reference-becomes-many]].
2. **Each new sequence starts at 1**, beside rows that are there already: with another name, one for each entity, from an identity, from a table of numbers. The application then fails at its first saves. All are right with one line more, and it is the same line each time: [[2026-12-31-new-sequence-starts-at-one-for-old-rows]], which has the form for rolling upgrades now.
3. **No type can change in a rolling upgrade**, 52 of the 66 in the column *no way*, not even `varchar(50)` to `varchar(100)`. That is known and planned (M7.36). Until then it is the first thing that a team with rolling upgrades runs into: 51 of the 184 changes are changes of a type.
4. **A table cannot get another name in a rolling upgrade**, and the view that would bridge it is refused: [[2027-01-01-rename-that-leaves-a-view-is-refused]]. No page says it.
5. **A new table or a removed one stops deletes of the other version** between the phases, as long as its foreign key has no `on delete`: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]], [[2027-01-01-removed-table-stops-the-deletes-of-the-new-version]]. Few rows, but an error that a user sees.
6. **From Hibernate 6 to 7** nothing is in the way. **From 5 to 7** named sequences are fine, identities need the line of point 2, and with enums the proof stops at a row that MIG-Ace made up itself: [[2027-01-01-new-enum-check-fails-at-a-made-up-row-of-the-baseline]].

## How to play a line again

```sh
node tests/field/first-hour/year.mjs <name>        # the small name in the first column; WAY=plain or WAY=rolling
python3 tests/field/first-hour/table.py <results>  # the table, from RESULTS=<file> of the plays
```

What the developer wrote is in `tests/field/first-hour/year/<name>/change.json`, and the verdicts of the lines that are not clean are in `verdicts.json` beside them.

## Fields

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| A primitive boolean<br>`field-added-boolean` | 3 parts, 1 `todo` | right, 1,802 values | right, 5,901 values |
| A field with a columnDefinition<br>`field-added-column-definition` | 1 part | right, 1,802 values | right, 5,894 values |
| A mandatory field with a default in the column<br>`field-added-default-of-column` | 1 part | right, 1,802 values | right, 6,118 values |
| A mandatory field with a value in the class<br>`field-added-default-of-entity` | 3 parts, 1 `todo` | right, 1,802 values | right, 6,004 values |
| A field that must have a value<br>`field-added-mandatory` | 3 parts, 1 `todo` | right, 1,802 values | right, 6,204 values |
| A field that may be empty<br>`field-added-optional` | 1 part | right, 1,802 values | right, 6,243 values |
| A primitive int, which cannot be empty<br>`field-added-primitive` | 3 parts, 1 `todo` | right, 1,802 values | right, 6,190 values |
| A list of texts as an array<br>`field-array-added` | 2 parts | right, 1,882 values | right, 6,654 values |
| A field gets a converter that writes another text<br>`field-converter-added` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| @Formula comes<br>`field-formula-added` | 0 parts | right, 1,722 values | right, 5,070 values |
| A column that the database computes<br>`field-generated-added` | 1 part | not judged: the database computes the value, and the comparison takes what the entity held in memory | not judged: the database computes the value, and the comparison takes what the entity held in memory |
| A JSON column<br>`field-json-added` | 1 part | right, 1,802 values | right, 5,613 values |
| @NaturalId comes<br>`field-natural-id-added` | 1 part | right, 2,583 values | right, 7,605 values |
| A mandatory field goes<br>`field-removed-mandatory` | 1 part | right, 1,722 values | by the change itself: the old version cannot load an empty value, and the new one writes them |
| An optional field goes<br>`field-removed-optional` | 1 part | right, 1,722 values | right, 5,838 values |
| A mandatory and unique field goes<br>`field-removed-unique` | 2 parts | right, 1,722 values | by the change itself: the old version cannot load an empty value, and the new one writes them |
| A field gets another name<br>`field-renamed` | 1 part, 1 `todo` | right, 2,583 values | right, 8,037 values |
| A field gets another name and a wider type<br>`field-renamed-and-retyped` | 4 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| The field gets another name, the column keeps its own<br>`field-renamed-column-kept` | 0 parts | right, 2,583 values | right, 7,731 values |
| A mandatory and unique field gets another name<br>`field-renamed-mandatory-unique` | 1 part, 1 `todo` | right, 2,583 values | right, 7,770 values |
| @CreationTimestamp and @UpdateTimestamp come<br>`field-timestamps-added` | 4 parts, 1 `todo` | right, 1,882 values | right, 6,680 values |
| @Version comes<br>`field-version-added` | 3 parts, 1 `todo` | right, 1,722 values | right, 5,090 values |

## Types

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| BigDecimal becomes long<br>`type-bigdecimal-to-long` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| BigInteger becomes Long<br>`type-biginteger-to-long` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| boolean becomes an enum<br>`type-boolean-to-enum` | 3 parts, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| boolean becomes an int<br>`type-boolean-to-int` | 1 part, 1 `todo` | by the change itself: `true` is read as 1, which is right | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| Boolean becomes a String<br>`type-boolean-to-string` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| byte[] becomes a @Lob<br>`type-bytes-to-lob` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| char becomes a String<br>`type-char-to-string` | 2 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| LocalDate becomes LocalDateTime<br>`type-date-to-localdatetime` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| double becomes BigDecimal<br>`type-double-to-bigdecimal` | 2 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| Duration becomes long<br>`type-duration-to-long` | 1 part, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| float becomes double<br>`type-float-to-double` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| Instant becomes LocalDateTime<br>`type-instant-to-localdatetime` | 1 part, 1 `todo` | right by hand, the same moment, in the zone that the answer names | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| Instant becomes OffsetDateTime<br>`type-instant-to-offset` | 0 parts | right, 2,583 values | right, 7,758 values |
| Instant becomes ZonedDateTime<br>`type-instant-to-zoned` | 0 parts | right, 2,583 values | right, 7,833 values |
| int becomes BigDecimal<br>`type-int-to-bigdecimal` | 2 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| int becomes long<br>`type-int-to-long` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| int becomes a String<br>`type-int-to-string` | 2 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A longer String<br>`type-length-longer` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A shorter String<br>`type-length-shorter` | 1 part, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| An array becomes JSON<br>`type-list-to-json` | 1 part, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A @Lob becomes byte[]<br>`type-lob-to-bytes` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A @Lob String becomes a plain one<br>`type-lob-to-string` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| LocalDateTime becomes LocalDate<br>`type-localdatetime-to-date` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| LocalDateTime becomes Instant<br>`type-localdatetime-to-instant` | 1 part, 1 `todo` | right by hand, the same moment, in the zone that the answer names | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| LocalTime becomes a String<br>`type-localtime-to-string` | 1 part, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| long becomes Duration<br>`type-long-to-duration` | 2 parts, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| long becomes int<br>`type-long-to-int` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A mandatory field becomes optional<br>`type-mandatory-to-optional` | 1 part | right, 2,583 values | right, 7,860 values |
| OffsetTime becomes LocalTime<br>`type-offsettime-to-localtime` | 0 parts | by the change itself: no change of the schema; the same moment, read in the zone of the application | by the change itself: as with the application stopped |
| An optional field becomes mandatory<br>`type-optional-to-mandatory` | 2 parts, 1 `todo` | right, 2,583 values | finding: [[2026-12-31-new-version-reads-empty-values-between-the-phases]] |
| More digits before the point<br>`type-precision-more` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| int becomes Integer, so it may be empty<br>`type-primitive-to-wrapper` | 1 part | right, 2,583 values | by the change itself: the old version cannot load an empty value, and the new one writes them |
| Fewer digits behind the point<br>`type-scale-less` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| More digits behind the point<br>`type-scale-more` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| short becomes int<br>`type-short-to-int` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String with digits becomes an int<br>`type-string-to-int` | 3 parts, 2 `todo` | by the change itself: an empty value becomes 0: the answer of the play | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String becomes JSON<br>`type-string-to-json` | 1 part, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String becomes an array of them<br>`type-string-to-list` | 1 part, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String becomes a @Lob<br>`type-string-to-lob` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String becomes a LONG32VARCHAR<br>`type-string-to-long32` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String becomes one without a limit<br>`type-string-to-text` | 1 part | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A String becomes a URL<br>`type-string-to-url` | 0 parts | by the change itself: no change of the schema; the old texts are no URLs | by the change itself: as with the application stopped |
| A String with a UUID becomes a UUID<br>`type-string-to-uuid` | 1 part, 1 `todo` | finding: [[2027-01-01-new-enum-check-fails-at-a-made-up-row-of-the-baseline]], the made-up text is no uuid | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| @Temporal(DATE) becomes TIMESTAMP<br>`type-temporal-date-to-timestamp` | 1 part, 1 `todo` | by the change itself: the time of day was never stored | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A timestamp with six digits behind the second gets three<br>`type-timestamp-precision` | 1 part, 1 `todo` | by the change itself: PostgreSQL rounds to the new precision | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A field becomes unique<br>`type-unique-added` | 1 part | right, 2,583 values | right, 8,043 values |
| A field is no longer unique<br>`type-unique-removed` | 1 part | right, 2,583 values | right, 7,737 values |
| java.util.Date becomes Instant<br>`type-utildate-to-instant` | 1 part, 1 `todo` | right by hand, in the zone that the answer names; the hour that October has twice cannot be told apart | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| java.util.Date becomes LocalDateTime<br>`type-utildate-to-localdatetime` | 0 parts | by the change itself: no change of the schema; the same moment, read in the zone of the application | by the change itself: as with the application stopped |
| UUID becomes a String<br>`type-uuid-to-string` | 1 part, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| Integer becomes int, so it may not be empty<br>`type-wrapper-to-primitive` | 2 parts, 1 `todo` | right, 2,583 values | by the change itself: the new version cannot load the empty values that the old one still writes |

## Enums

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| A constant more, stored as a type of the database<br>`enum-named-constant-added` | 1 part, 1 `todo` | finding: [[2026-12-31-proof-is-silent-about-objects-it-does-not-compare]], the casts that Hibernate creates | not judged: stops at a question that the play did not answer |
| A constant goes, stored as a type of the database<br>`enum-named-constant-removed` | 1 part, 1 `todo` | finding: [[2026-12-31-proof-is-silent-about-objects-it-does-not-compare]], the casts that Hibernate creates | not judged: stops at a question that the play did not answer |
| From a type of the database to a text<br>`enum-named-to-string` | 3 parts, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A constant more, stored as a number<br>`enum-ordinal-constant-added` | 2 parts | right, 2,583 values | finding: [[2026-12-31-new-enum-value-stops-the-old-version]] |
| The constants change their order, stored as numbers<br>`enum-ordinal-reordered` | 0 parts | by the change itself: the numbers mean something else; the schema does not show it | by the change itself: the old version goes on writing the old value |
| From a number to a text<br>`enum-ordinal-to-string` | 3 parts, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A constant more, stored as a text<br>`enum-string-constant-added` | 2 parts | right, 2,583 values | finding: [[2026-12-31-new-enum-value-stops-the-old-version]] |
| A constant goes; its rows become SAD<br>`enum-string-constant-removed` | 2 parts | right by hand, 2,583 values | by the change itself: the old version goes on writing the old value |
| A constant gets another name<br>`enum-string-constant-renamed` | 2 parts | right by hand, 2,583 values | by the change itself: the old version goes on writing the old value |
| From a text to a type of the database<br>`enum-string-to-named` | 3 parts, 1 `todo` | finding: [[2026-12-31-proof-is-silent-about-objects-it-does-not-compare]], the casts that Hibernate creates | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| From a text to a number<br>`enum-string-to-ordinal` | 3 parts, 1 `todo` | right by hand, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |

## Keys

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| Another allocationSize<br>`key-allocation-size` | 1 part | right, 1,722 values | finding: [[2026-12-31-changed-increment-of-a-sequence-is-proven]] |
| A composite key gets a part more<br>`key-embedded-id` | 5 parts, 1 `todo` | not judged: proven and the application works; the rows have new keys, so the comparison cannot pair them | no way: the key itself changes; no order of the parts that I found is proven |
| A composite key becomes a surrogate<br>`key-embedded-id-to-surrogate` | 6 parts, 1 `todo` | not judged: proven and the application works; the rows have new keys, so the comparison cannot pair them | no way: the key itself changes; no order of the parts that I found is proven |
| An identity gets a wider type<br>`key-identity-int-to-long` | 1 part | right, 1,722 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| From an identity to a sequence<br>`key-identity-to-sequence` | 3 parts | right, 1,722 values | right by hand, 5,212 values, far ahead of the old numbers; as `mig make` writes it: [[2027-01-01-in-a-rolling-upgrade-the-proven-start-of-a-sequence-collides]] |
| The key gets a wider type<br>`key-int-to-long` | 1 part | right, 1,722 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| The key becomes a UUID<br>`key-long-to-uuid` | 2 parts, 1 `todo` | not judged: proven and the application works; the rows have new keys, so the comparison cannot pair them | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A natural key becomes a surrogate<br>`key-natural-to-surrogate` | 7 parts, 1 `todo` | not judged: proven and the application works; the rows have new keys, so the comparison cannot pair them | no way: the key itself changes; no order of the parts that I found is proven |
| Each entity gets a sequence of its own<br>`key-sequence-own` | 3 parts, 1 `todo` | right by hand, 3,444 values, [[2027-01-01-proof-refuses-a-sequence-that-keeps-its-position]] | right by hand, 9,712 values, far ahead of the old numbers; as `mig make` writes it: [[2027-01-01-in-a-rolling-upgrade-the-proven-start-of-a-sequence-collides]] |
| Another name of the sequence<br>`key-sequence-renamed` | 1 part, 1 `todo` | right, 1,722 values | right by hand, 5,238 values, far ahead of the old numbers; as `mig make` writes it: [[2027-01-01-in-a-rolling-upgrade-the-proven-start-of-a-sequence-collides]] |
| Two entities share a sequence from now on<br>`key-sequence-shared` | 2 parts, 1 `todo` | right, 3,444 values | right by hand, 9,716 values, far ahead of the old numbers; as `mig make` writes it: [[2027-01-01-in-a-rolling-upgrade-the-proven-start-of-a-sequence-collides]] |
| From a sequence to an identity<br>`key-sequence-to-identity` | 2 parts | right by hand, 1,722 values | right by hand, 5,130 values |
| From a sequence to a table of numbers<br>`key-sequence-to-table` | 2 parts | right by hand, 1,722 values | right by hand, 5,124 values |
| From a table of numbers to a sequence<br>`key-table-to-sequence` | 3 parts | right, 1,722 values | right by hand, 5,166 values, far ahead of the old numbers; as `mig make` writes it: [[2027-01-01-in-a-rolling-upgrade-the-proven-start-of-a-sequence-collides]] |

## References

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| Collections of basics come<br>`ref-elements-added` | 6 parts | right, 3,684 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| A collection of embeddables comes<br>`ref-elements-embeddable-added` | 2 parts | right, 3,524 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| An embeddable in a collection gets a field<br>`ref-elements-embeddable-field-added` | 3 parts | right, 4,305 values | right, 11,185 values |
| @OrderColumn comes<br>`ref-elements-order-column-added` | 5 parts, 1 `todo` | right by hand, 4,305 values | not judged: the play gave the new column a default from another table, which PostgreSQL does not take |
| A collection of basics goes<br>`ref-elements-removed` | 1 part | right, 3,444 values | finding: [[2027-01-01-removed-table-stops-the-deletes-of-the-new-version]] |
| A collection of basics gets another name<br>`ref-elements-renamed` | 3 parts, 2 `todo` | right, 4,305 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| The field of a reference gets another name, and its column with it<br>`ref-field-renamed` | 2 parts, 1 `todo` | right, 5,147 values | finding: [[2026-12-31-renamed-reference-stops-at-the-name-of-its-key]] |
| Another @JoinColumn<br>`ref-join-column-renamed` | 2 parts, 1 `todo` | right, 5,143 values | finding: [[2026-12-31-renamed-reference-stops-at-the-name-of-its-key]] |
| A @ManyToMany comes<br>`ref-many-to-many-added` | 3 parts | right, 3,542 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| Another column of the join table<br>`ref-many-to-many-column-renamed` | 2 parts, 1 `todo` | right, 5,143 values | no way: a column of a key; the page says so |
| A @ManyToMany goes<br>`ref-many-to-many-removed` | 1 part | right, 4,264 values | finding: [[2027-01-01-removed-table-stops-the-deletes-of-the-new-version]] |
| Another join table<br>`ref-many-to-many-table-renamed` | 4 parts, 1 `todo` | right, 5,143 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| An optional @ManyToOne comes<br>`ref-many-to-one-added` | 2 parts | right, 3,542 values | right, 10,549 values |
| A mandatory @ManyToOne comes<br>`ref-many-to-one-added-mandatory` | 4 parts, 1 `todo` | right, 3,542 values | not judged: the play gave the new column a default from another table, which PostgreSQL does not take |
| A @ManyToOne becomes mandatory<br>`ref-many-to-one-mandatory` | 2 parts, 1 `todo` | right, 5,143 values | finding: [[2026-12-31-new-version-reads-empty-values-between-the-phases]] |
| A mandatory @ManyToOne becomes optional<br>`ref-many-to-one-optional` | 1 part | right, 5,147 values | right, 14,333 values |
| A @ManyToOne goes<br>`ref-many-to-one-removed` | 2 parts | right, 4,264 values | right, 11,983 values |
| A mandatory @ManyToOne goes<br>`ref-many-to-one-removed-mandatory` | 2 parts | right, 4,268 values | right, 12,584 values |
| A @ManyToOne becomes a @ManyToMany<br>`ref-many-to-one-to-many` | 5 parts, 1 `todo` | right, 5,143 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| A @ManyToOne becomes a @OneToOne<br>`ref-many-to-one-to-one-to-one` | 1 part | by the change itself: one of two books that had the same author loses it: the answer of the play | finding: [[2026-12-31-finish-stops-at-a-check-that-old-rows-break]], the old version writes a second book for one author |
| A new entity with @MapsId<br>`ref-maps-id-added` | 2 parts | right, 1,836 values | by the change itself: only the new version has the entity; but [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| @OnDelete comes<br>`ref-on-delete-added` | 2 parts | right, 5,143 values | right, 13,844 values |
| A @OneToMany with a @JoinColumn comes<br>`ref-one-to-many-join-column-added` | 2 parts | right, 3,542 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| A @OneToMany with a join table comes<br>`ref-one-to-many-join-table-added` | 3 parts | right, 3,542 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| A @OneToMany goes from a join table to a @JoinColumn<br>`ref-one-to-many-table-to-column` | 3 parts, 1 `todo` | right, 5,225 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| An optional @OneToOne comes<br>`ref-one-to-one-added` | 3 parts | right, 3,542 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| A @OneToOne becomes a @ManyToOne<br>`ref-one-to-one-to-many-to-one` | 1 part | right, 5,233 values | right, 15,142 values |
| A reference to the entity itself comes<br>`ref-to-itself-added` | 2 parts | right, 3,542 values | right, 10,550 values |
| The reference goes from the other side<br>`ref-turned-round` | 6 parts | right, 4,458 values | finding: [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |

## Entities

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| A new entity<br>`entity-added` | 2 parts | right, 1,784 values | by the change itself: only the new version has the entity; but [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| @Audited with Envers<br>`entity-audited` | 4 parts | right, 1,722 values | right, 5,184 values |
| An audited entity gets a field<br>`entity-audited-field-added` | 2 parts | right, 1,802 values | right, 5,546 values |
| The discriminator gets another column<br>`entity-discriminator-column` | 1 part, 1 `todo` | right, 5,166 values | right, 15,318 values |
| The discriminator gets another value<br>`entity-discriminator-value` | 2 parts | right by hand, 5,166 values | by the change itself: the old version goes on writing the old value |
| An embedded value becomes an entity<br>`entity-embeddable-to-entity` | 7 parts, 2 `todo` | right by hand, 2,039 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| An @Embedded value comes<br>`entity-embedded-added` | 2 parts | right, 1,802 values | right, 6,170 values |
| An embedded value gets other names of columns<br>`entity-embedded-prefix` | 2 parts, 2 `todo` | right, 2,578 values | right, 8,040 values |
| A second one with @AttributeOverride<br>`entity-embedded-twice` | 2 parts | right, 2,658 values | right, 8,185 values |
| An entity becomes an embedded value<br>`entity-entity-to-embeddable` | 7 parts, 1 `todo` | not judged: the addresses have no key any more, so the comparison cannot pair them | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| Two fields become an embedded value, the columns stay<br>`entity-fields-to-embedded` | 0 parts | right, 2,818 values | right, 8,776 values |
| The class above gets a field<br>`entity-joined-field-added` | 1 part | right, 5,326 values | right, 15,414 values |
| A new subclass<br>`entity-joined-subclass-added` | 2 parts | right, 5,259 values | by the change itself: the old version cannot load a row of a subclass that it does not know |
| A subclass goes, with its rows<br>`entity-joined-subclass-removed` | 1 part | by the change itself: rows of the removed subclass stay in the parent table, and Hibernate cannot load them | by the change itself: the old version goes on writing rows of the removed subclass |
| Another strategy of inheritance<br>`entity-joined-to-single-table` | 8 parts, 3 `todo` | right, 5,166 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| Two entities become one<br>`entity-joined-up` | 3 parts, 1 `todo` | by the change itself: the entity is gone, and its rows with it | by the change itself: the entity is gone, and its rows with it |
| A @MappedSuperclass gets a mandatory field<br>`entity-mapped-superclass-field` | 6 parts, 2 `todo` | right, 3,604 values | right, 11,333 values |
| An entity goes to another schema<br>`entity-moved-schema` | 1 part | finding: [[2027-01-01-table-in-another-schema-is-dropped-and-proven]] | finding: [[2027-01-01-table-in-another-schema-is-dropped-and-proven]] |
| An entity goes<br>`entity-removed` | 2 parts | by the change itself: the entity is gone, and its rows with it | by the change itself: the entity is gone, and its rows with it |
| A class gets another name, and its table too<br>`entity-renamed` | 3 parts, 2 `todo` | right, 1,722 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| An entity that others refer to gets another name<br>`entity-renamed-referred` | 4 parts, 2 `todo` | right, 5,143 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| A class gets another name, the table keeps its own<br>`entity-renamed-table-kept` | 0 parts | right, 1,722 values | right, 5,190 values |
| @SQLRestriction with a field<br>`entity-restriction` | 1 part | right, 1,802 values | right, 6,248 values |
| Fields go to a @SecondaryTable<br>`entity-secondary-table-added` | 3 parts, 1 `todo` | right, 2,583 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| Fields come back from a @SecondaryTable<br>`entity-secondary-table-removed` | 2 parts, 1 `todo` | right, 2,583 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| The class above gets a field<br>`entity-single-table-field-added` | 1 part | right, 5,326 values | right, 15,849 values |
| A new subclass<br>`entity-single-table-subclass-added` | 3 parts | right, 5,259 values | by the change itself: the old version cannot load a row of a subclass that it does not know |
| A subclass goes, with its rows<br>`entity-single-table-subclass-removed` | 3 parts | by the change itself: stops at the new check while there are rows of the removed subclass; nothing is lost | by the change itself: the old version goes on writing rows of the removed subclass |
| Another strategy of inheritance<br>`entity-single-table-to-joined` | 8 parts, 2 `todo` | right by hand, 5,166 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| Another strategy of inheritance<br>`entity-single-table-to-table-per-class` | 3 parts, 1 `todo` | right by hand, 5,166 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| @SoftDelete comes<br>`entity-soft-delete` | 4 parts, 1 `todo` | right, 1,722 values | by the change itself: the old version does not know that a row is marked as deleted |
| An entity is split into two<br>`entity-split` | 4 parts, 2 `todo` | right, 2,060 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |
| The class above gets a field<br>`entity-table-per-class-field-added` | 2 parts | right, 5,326 values | right, 16,137 values |
| A new subclass<br>`entity-table-per-class-subclass-added` | 1 part | right, 5,259 values | by the change itself: only the new version has the entity; but [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] |
| A subclass goes, with its rows<br>`entity-table-per-class-subclass-removed` | 1 part | by the change itself: the entity is gone, and its rows with it | by the change itself: the entity is gone, and its rows with it |
| Another strategy of inheritance<br>`entity-table-per-class-to-joined` | 5 parts, 2 `todo` | right by hand, 5,166 values | finding: needs a trigger by hand, as the `todo` says; the play copied twice, [[2026-12-31-split-in-one-rolling-upgrade-loses-values]] |

## The project

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| @Check at a field<br>`project-check-added` | 1 part | right, 2,583 values | right, 7,914 values |
| @Comment at the class and a field<br>`project-comment-added` | 2 parts | right, 2,583 values | right, 7,749 values |
| A default schema comes<br>`project-default-schema` | 0 parts | no way: the schema does not exist, and Hibernate does not create it; the message names it | no way: the schema does not exist, and Hibernate does not create it; the message names it |
| A trigger that fills a column beside the entities<br>`project-function-and-trigger` | 1 part | not judged: the database computes the value, and the comparison takes what the entity held in memory | not judged: the database computes the value, and the comparison takes what the entity held in memory |
| From Hibernate 5.6 to 7, the classes stay<br>`project-hibernate-5-to-7` | 13 parts, 7 `todo` | finding: [[2027-01-01-new-enum-check-fails-at-a-made-up-row-of-the-baseline]], at the checks of the enums | finding: [[2027-01-01-new-enum-check-fails-at-a-made-up-row-of-the-baseline]], at the checks of the enums |
| From Hibernate 5.6 to 7 with identities<br>`project-hibernate-5-to-7-identity` | 3 parts | right by hand, 1,722 values | finding: [[2026-12-31-new-sequence-starts-at-one-for-old-rows]] |
| From Hibernate 5.6 to 7 with a sequence that has a name<br>`project-hibernate-5-to-7-named-sequence` | 0 parts | right, 1,722 values | right, 5,188 values |
| From Hibernate 6.6 to 7, the classes stay<br>`project-hibernate-6-to-7` | 2 parts, 1 `todo` | right, 21,487 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| @Index at the table<br>`project-index-added` | 2 parts | right, 2,583 values | right, 7,683 values |
| An @Index gets another name<br>`project-index-renamed` | 1 part | right, 2,583 values | right, 7,761 values |
| Names of 63 letters<br>`project-names-63` | 2 parts | by the change itself: PostgreSQL cuts the name, and Hibernate does not find the column | by the change itself: PostgreSQL cuts the name, and Hibernate does not find the column |
| Names with underscores<br>`project-naming-strategy` | 7 parts, 5 `todo` | right, 5,120 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| globally_quoted_identifiers comes<br>`project-quoted-identifiers` | 4 parts, 3 `todo` | right, 1,722 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| @UniqueConstraint of two columns<br>`project-unique-constraint` | 1 part | right, 2,583 values | right, 7,725 values |
| A view as an entity<br>`project-view-as-entity` | 0 parts | right, 1,722 values | right, 5,178 values |

## Two changes at once

| The change | `mig make` | Application stopped | Rolling upgrade |
|---|---|---|---|
| An entity and one of its fields get other names<br>`pair-entity-and-field-renamed` | 4 parts, 3 `todo` | right, 2,583 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| A field goes, and another one of the same type comes that is no rename<br>`pair-field-removed-and-added` | 1 part, 1 `todo` | right by hand, 1,802 values | right by hand, 6,782 values |
| A field gets another name and a longer type<br>`pair-renamed-and-longer` | 2 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| A field gets another name and becomes mandatory<br>`pair-renamed-and-mandatory` | 3 parts, 2 `todo` | right, 2,583 values | finding: [[2026-12-31-new-version-reads-empty-values-between-the-phases]] |
| A field gets another name and becomes unique<br>`pair-renamed-and-unique` | 2 parts, 1 `todo` | right, 2,583 values | right, 7,824 values |
| Fields go to a new entity and become mandatory there<br>`pair-split-and-mandatory` | 4 parts, 1 `todo` | finding: [[2026-12-31-proposed-copy-leaves-out-the-key-of-the-new-table]] | finding: [[2026-12-31-proposed-copy-leaves-out-the-key-of-the-new-table]] |
| Two fields of one type get other names<br>`pair-two-fields-renamed` | 2 parts, 2 `todo` | right, 3,444 values | right, 10,572 values |
| A field gets another name and an index<br>`pair-renamed-and-index` | 2 parts, 1 `todo` | right, 2,583 values | right, 7,749 values |
| A field gets another name, and a new field of the same type takes the old one<br>`pair-renamed-and-name-used-again` | 1 part | finding: [[2027-01-01-old-name-used-again-puts-the-values-under-the-wrong-field]] | finding: [[2027-01-01-old-name-used-again-puts-the-values-under-the-wrong-field]]; two releases |
| A field with an enum gets another name, and the enum a constant<br>`pair-enum-renamed-and-constant-added` | 3 parts, 1 `todo` | right, 2,583 values | finding: [[2027-01-01-what-stands-beside-a-rename-is-refused-in-a-rolling-upgrade]] |
| A reference gets another name and becomes mandatory<br>`pair-reference-renamed-and-mandatory` | 4 parts, 2 `todo` | right, 5,143 values | finding: [[2026-12-31-renamed-reference-stops-at-the-name-of-its-key]] |
| A field gets a longer type and becomes mandatory<br>`pair-longer-and-mandatory` | 3 parts, 1 `todo` | right, 2,583 values | no way: a type change, [[2026-12-31-longer-varchar-goes-in-a-circle]] |
| An entity gets another name and a new field<br>`pair-entity-renamed-and-field-added` | 4 parts, 2 `todo` | right, 2,663 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| An entity gets another name and loses a field<br>`pair-entity-renamed-and-field-removed` | 4 parts, 2 `todo` | right, 2,583 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |
| Two entities, one of which refers to the other, get other names<br>`pair-two-entities-renamed` | 8 parts, 5 `todo` | right, 5,143 values | no way: [[2027-01-01-rename-that-leaves-a-view-is-refused]], no way for a renamed table |

What else can be new on a column that gets another name in the same commit: 27 kinds, `tests/field/make/on-renamed.mjs`. With the application stopped 26 are proven as `mig make` writes them, and one fails at a made-up row of the baseline; [a check that changes](2027-01-01-changed-check-comes-before-the-rename-of-its-column.md) came before the rename until ca5d9bf. In a rolling upgrade [five have to be written differently](2027-01-01-what-stands-beside-a-rename-is-refused-in-a-rolling-upgrade.md).

## Two changes of one column in two releases, taken in one upgrade

Every pair of 13 changes, from a bare column and from one with a default, a check and a unique constraint: 146 chains, `tests/field/stories/chains.mjs`, PostgreSQL 18. 1.0.0 goes to 1.2.0 at once.

| | Right | Refused by the build | Red in the proof | Proven, and wrong |
|---|---|---|---|---|
| Application stopped | 146 | 0 | 0 | **0** |
| Rolling upgrade | 87 | 4 | 55 | **0** |

With the application stopped the jump left the same rows and the same schema as the two steps, each time. In a rolling upgrade both versions wrote between the phases. Of the 55 that were red, 32 have a longer type, and the others meet [the order of a jump](2027-01-01-jump-over-two-releases-has-an-order-that-no-page-tells.md) or drop a mandatory column. I played the 55 on a server all the same: 46 came out right there, 9 wrong, so for these 9 the proof was the only warning.
