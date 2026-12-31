---
type: finding
date: 2026-12-31
commit: 0ae3e54 (product as of 5874435)
spec: T7
severity: misleads
status: in a spec
---

# A renamed reference stops in `finish` at a constraint that does not exist, because Hibernate names its key anew

## What I did

A `@ManyToOne` gets another column name, in a project with rolling upgrades:

```java
@JoinColumn(name = "about_id") Book about;      // was: book_id, book
```

Hibernate makes the name of an unnamed foreign key from the names of table and column, so the key has another name too: `fk70yrt09r…` becomes `fkb9yhwy3i…`. `mig make`, and the `todo` answered with "yes, renamed":

```yaml
- review-rename-column-book-id:
    column-rename: { table: review, from: book_id, to: about_id }
    new-column:
      - alter table review add column about_id bigint not null

- review-rename-fk70yrt09r4r54tcgkrwbeqenbs:
    native:
      postgresql: alter table review rename constraint fk70yrt09r4r54tcgkrwbeqenbs to fkb9yhwy3i1ifq1vl2jycippil9
```

## What I expected, and why

That this is proven, or that the message names the part to change. For an index or a unique constraint of the column, `mig make` takes care of the names in `new-column`.

## What I saw

```text
ha 1.0.0   finish: stopped                                  FAILED
  ✗ 20261231-1314-review, part review-rename-column-book-id failed in the walk from the release 1.0.0
    […33 lines of PL/pgSQL…]
    ERROR: constraint "mig_n_52d5ef09_fkb9yhwy3i1ifq1vl2jycippil9" for table "review" does not exist
```

The part that it names is right as it is. The second one is wrong, by its phase: it gives the **old** key the new name in `start`, and `finish` of the first part then looks for a copy that belongs to that name. With `phase: finish` at the second part everything is proven, and both applications work side by side on PostgreSQL 18. Nothing in the message leads there, and no rule of a walk sends a rename of a constraint to `finish`.

## How often

Every time that Hibernate names the key and rolling upgrades are on. Without them the snippet is right as `mig make` wrote it.

## What I think the cause is

The first part finds the copies of the foreign keys by a digest of the name of the original, which it reads from the catalog again in `finish`. Any part between the phases that renames the original breaks that.

A name that `mig make` knows from `schema/` could stand in the rename itself, as those of the indexes do.

## The scenario as data

`HA=1 node tests/field/first-hour/first-hour.mjs RenamedReference`, without its entry in `answers.json`.
