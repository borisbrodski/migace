# examples/bookshop

The running example as a real project: an online bookshop built with Jakarta EE and Hibernate. The end-to-end tests run on it, and the website takes its examples from it.

| Folder | Content |
|---|---|
| `migace.yaml` | The project file. It names the database of the project and takes every other setting from the defaults. `mig compile` and `mig config` run here. |
| `schema/` | The schema that the application expects now, after all snippets: tables, the sequence, indexes, an index on `lower(title)`, two views, a trigger with its function, a procedure, and the rows that a new database needs. A new database is installed from it. |
| `migrations/` | The snippets of the releases after 1.0.0. |
| `releases/` | The release files 1.1.0, 1.1.1, 1.2.0 and 1.2.1, written by `mig release`. 1.1.1 is the hotfix of the 1.1 line, and 1.2.1 records the correction of `order-status` with its reason. `customer-email` is not released yet. A test makes the files again from the history and compares them. |
| `baselines/1.0.0/1.0.0.sql` | Release 1.0.0, the baseline: a dump of the database of a shop before any snippet ran, with its ledger, which holds no snippet, and with rows: three customers, three books, four orders with their items, and the untidy status values `'shipped '`, `'Paid'` and `'no idea'`. `mig test` migrates it. |

## Differences to the website

The snippets are the ones the website shows. They differ where the tool does not support something yet. Each difference is put back when its feature exists.

| Snippet | Difference | Until |
|---|---|---|
| `repair-order-status` | `when: ran order-status.link-status`, without `from 1.2.0` | a condition can name a release |
| `orders-customer-index` | written as `create index concurrently`, as `mig make` writes it | – |
| `book-price-check` | written with the action `constraint-add-check` | – |
| `orders-ship-by` | brings an order with the mandatory columns only, which the coverage rule asks after `ship_by` is filled for every order | – |

## How the folders fit together

`mig test` proves the bookshop: it builds `schema/` in an empty database, migrates the baseline with the snippets, compares the two, runs the script a second time, and installs on an empty database. A test runs it on every system.

## How the baseline is made

The dump is written by a program, so that it can be made again: `node tools/bookshop-baseline/make.mjs` after `npm run build`. It creates the ledger, runs the schema files of release 1.0.0 and the rows of `tools/bookshop-baseline/`, and writes the database with `pgDump` of PGlite. A test checks that the committed dump is what the program makes. The baseline was not made with `mig baseline` and has no rows of an LLM: its rows are the untidy ones of an old shop, written by hand.

## The sample that is this bookshop

`samples/spring-boot-bookshop/` is a Spring Boot application on this schema. Its project in `src/main/migace/` is a copy of this folder, file for file, in which Hibernate writes `schema/101-generated.sql` from the entities; a test fails when a file here changes and the copy does not. After a change here, copy the file there.

The bookshop needs no extension. Its examples stay close to what most SQL databases have.

## How the baseline would be moved

The bookshop keeps one baseline, 1.0.0. In a project with a git history, where the releases have tags, it moves forward with one command:

```sh
mig baseline 1.2.1 --at 1.2.1
```

MIG-Ace reads the bookshop as it was at the tag `1.2.1`, migrates the baseline 1.0.0 with the script of that time, compares the result with the `schema/` of that time, writes `baselines/1.2.1/1.2.1.sql` and removes `baselines/1.0.0/`. The tests do this in a temporary git repository that they build from this folder; the history of the MIG-Ace repository itself is never used.
