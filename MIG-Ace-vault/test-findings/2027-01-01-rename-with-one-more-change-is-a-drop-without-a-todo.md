---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: loses or damages data
status: corrected
---

# A rename together with any other change is a drop and an add without a `todo`: a naming strategy empties every table

## What I did

A Hibernate project takes a naming strategy, the one that Spring Boot uses by default:

```properties
hibernate.physical_naming_strategy=org.hibernate.boot.model.naming.PhysicalNamingStrategySnakeCaseImpl
```

No class changes. `orderline (id, booktitle, unitprice, replacedby_id)` is now `order_line (id, book_title, unit_price, replaced_by_id)`. `mig make --batch`, `mig test`, the release, the upgrade of a database with 600 rows on PostgreSQL 18, the application of the new release. The same with `hibernate.globally_quoted_identifiers=true`, where `orderline` becomes `"OrderLine"` and `booktitle` becomes `"bookTitle"`, and with a field that gets another name and a longer type, `mail varchar(50)` to `email varchar(100)`.

## What I expected, and why

*Generated snippets*, on the question for a rename: "Without the question, a rename would look like 'drop one column and add another', and the e-mail addresses would be lost." And by decision 83, `mig make` writes a `todo` wherever it has no information.

## What I saw

`create table order_line`, `drop table orderline`, no `todo`, "Proven with 1 baseline". After the upgrade:

```text
OrderLine: a row is missing: 620 times, such as OrderLine#1
```

and for the renamed field

```text
Customer.email, written by the old version: 211 times, such as "it's4" is read as null
```

The only sign is the line "Removed without confirmation: table orderline", which is right for a table that goes. With rolling upgrades it is the same, and then both versions write into different tables in between.

## How often

Always. Where the recognition ends, each row a project of its own:

| Old | New | `mig make` |
|---|---|---|
| `orderline (price)` | `order_line (price)` | `todo`: renamed? |
| `line (booktitle, unitprice)` | `line (book_title, unit_price)` | two `todo`: renamed? |
| `orderline (booktitle, unitprice)` | `order_line (book_title, unit_price)` | **nothing**, drop and create |
| `orderline (booktitle, price)` | `order_line (book_title, price)` | `todo`: copy `price`. Not a word of `booktitle` |
| `book_tags (book_id, tags)`, a renamed `@ElementCollection` | `book_labels (book_id, labels)` | `todo`: copy `book_id`. Not a word of `tags`, the content |
| `client (name)` | `customer (name, mail)` | `todo`: copy `name`, no question for a rename |
| `mail varchar(50)` | `email varchar(50) default '-'` | `todo`: renamed? |
| `mail varchar(50)` | `email varchar(100)` | **nothing**, drop and add |
| `mail varchar(50) not null` | `email varchar(50)` | **nothing**, drop and add |
| `mail varchar(50)` | `email varchar(50) not null` | `todo`: "Choose a value for the rows". Who writes one has lost the addresses |

## What I think the cause is

A candidate has to be equal in everything but the name. Two things would catch the cases that hurt most:

- **Names.** `orderline`, `order_line` and `"OrderLine"` are equal without underscores and capitals. That is no guess but the whole work of a naming strategy, and the tables of a project all change at once.
- **A column that goes and one that comes, in the same table, in the same snippet,** with types of one family: a `todo` that asks, as for equal types. Who means a drop and an add deletes one line.

And `mig make --batch` could say at a drop that stands beside a create in the same run: "if this is a rename, the rows go".

## The scenario as data

`tests/field/first-hour/year/project-naming-strategy/`, `project-quoted-identifiers/`, `pair-renamed-and-longer/`, `pair-renamed-and-mandatory/`, `pair-entity-and-field-renamed/`.

**Tried again on 788737a, 2027-01-01:** right with the application stopped, by nothing but the answers to the `todo`s: `project-naming-strategy` (5,120 values, 5 `todo`s), `project-quoted-identifiers` (1,722), `pair-renamed-and-longer`, `pair-renamed-and-mandatory` and `pair-entity-and-field-renamed` (2,583 each). In the first two every row of the table was lost this morning. In a rolling upgrade a table still cannot get another name, and the two naming lines end there.
