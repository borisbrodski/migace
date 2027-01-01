---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T12
severity: misleads
status: in a spec
---

# The manual promises an index for a new `@ManyToOne`, and there is none

## What I did

`/docs/generated-snippets/`, "What is generated", line by line with a Hibernate project.

## What I expected, and why

> | A new `@ManyToOne` | The column, the action `constraint-add-foreign-key` and an index |

## What I saw

Two parts, the column and the foreign key:

```text
    + book-add-column-author-id
    + book-add-book-author-id-fkey
```

That is right as the tool stands: Hibernate writes no index for a foreign key, `schema/` has none, and a snippet that builds one would not pass the proof. But a developer who reads the line does not look for the index any more. PostgreSQL makes none either, and then each delete of an author, and each list of the books of an author, reads the whole table of books. It shows when the table has grown.

The other lines of the table are right.

## How often

Always.

## What I think the cause is

The line describes a wish. What would help more than the corrected line: a note of `mig make` for a new foreign key without an index on its columns, with the line for the schema folder that brings it.

## The scenario as data

`tests/field/first-hour/year/ref-many-to-one-added/`.
