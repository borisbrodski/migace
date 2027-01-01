---
type: test-spec
status: open
---

# T10 A year of a Hibernate project

Your first hour and your ordinary week found more than any other play: the first baseline at an enum and at a lob, the new sequence that starts at 1, the times that depend on the computer, `using`, the new value of an enum, the changed increment. Each was a change that a developer makes in an entity class without a thought about the database. This spec makes that a system: every change that a Hibernate project makes in a year, from the entity classes to two running versions of the application.

## The way of one change

1. Two sets of entity classes, before and after. Hibernate writes both schemas; you write none by hand.
2. A project at the "before", released, with a database that has rows as an application of a year leaves them: thousands of rows, deleted rows, keys far above the number of rows, values at the edge of their types, texts in several scripts, times of summer and winter.
3. `mig make`, the answers to its questions as a developer would give them after reading the `todo` and the page it names and nothing else, `mig test`, `mig release`.
4. The upgrade, twice: with the application stopped, and as a rolling upgrade in which the real application of the version before and the real application of the new version both work, on the very entity that changed, between the phases: each saves, loads, changes and deletes.
5. Afterwards: the new application starts with `hibernate.hbm2ddl.auto=validate`; it saves, loads, changes and deletes one of each entity; every value that either version wrote is where the new version reads it; the schema is the one of a fresh install. And the old application, between the phases: the same four.

A change passes when all of 5 holds and no step needed something that no page and no message told. Everything else is a finding, with the step at which a developer or a host would have noticed, and whether they would have noticed at all.

## The changes

Play each alone, then the pairs that a developer makes together (a field renamed and its type changed; an entity split and a reference added; two changes of one column in two releases that a customer takes in one upgrade, as your two renames were).

- **Fields:** added (optional, mandatory, with a default of the entity, with a default of the column), removed, renamed, another type (each pair of the basic types of Java that Hibernate maps, also the wrappers and the primitives), another length, precision or scale, `nullable` in both directions, `unique` in both directions, `@Column(columnDefinition)`, `@Lob` in both directions, `@Convert`, `@Enumerated` in its three mappings and between them, a constant added, removed, renamed and reordered, `@Temporal` and the types of `java.time`, each against each, `@Version` added, `@CreationTimestamp`, `@Formula`, `@Generated`, an array, a JSON column.
- **Keys:** each `GenerationType` against each, another `allocationSize`, another sequence, a sequence shared and then not, a key that gets another type (`Long` to `UUID`), a composite key with `@EmbeddedId` and with `@IdClass`, a natural key that becomes a surrogate.
- **References:** each of `@ManyToOne`, `@OneToOne`, `@OneToMany`, `@ManyToMany` added and removed, optional in both directions, a changed `@JoinColumn`, a changed join table, `orphanRemoval` and the cascades as far as the database sees them, `@OnDelete`, a reference that turns round, a reference to the entity itself, `@MapsId`, `@OrderColumn`, `@ElementCollection` of basics and of embeddables.
- **Entities:** added, removed, renamed with `@Table` and without, moved into another schema (MIG-Ace refuses that; see what it says), `@Embedded` added, an embeddable that becomes an entity and the other way round, `@AttributeOverride`, `@SecondaryTable`, a split of an entity into two and a join of two into one, the three strategies of inheritance, a new subclass in each, a change from one strategy to another, a changed discriminator, `@MappedSuperclass` with a new field, `@Where`/`@SQLRestriction` and soft delete, `@Audited` with Envers and its tables.
- **The project:** Hibernate 5 to 6 to 7, another naming strategy (`SpringPhysicalNamingStrategy` and the default), another dialect version, `hibernate.globally_quoted_identifiers`, `hibernate.default_schema`, names that need quotes and names at 63 bytes, `@Index` and `@UniqueConstraint` at the table, `@Check`, a view as an entity (`@Subselect`, `@Immutable`), a function and a trigger beside the entities.

## What to write down

One table for the whole list: the change; what `mig make` wrote (parts, `todo`s); proven or not; the upgrade with the application stopped; the rolling upgrade, old version and new version; the finding, where there is one. The table is the first thing that the owner reads of this spec: it is the answer to "can a Hibernate team use this".

The tools stay in `tests/field/first-hour/`, one folder for each change with its two sets of classes, so that every line of the table can be played again with one command.
