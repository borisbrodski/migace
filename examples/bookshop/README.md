# examples/bookshop

The running example as a real project: an online bookshop built with Jakarta EE and Hibernate. The end-to-end tests run on it, and the website takes its examples from it.

| Folder | Content |
|---|---|
| `schema/` | The schema that the application expects now, after all snippets: tables, the sequence, indexes, the trigram index, two views, a trigger with its function, a procedure, and the rows that a new database needs. A new database is installed from it. |
| `migrations/` | The snippets of the releases after 1.0.0. |
| `baselines/1.0.0/` | Release 1.0.0, the baseline: the database of a shop before any snippet ran. The tests that migrate start from it. |

## Differences to the website

The snippets are the ones the website shows. They differ where the tool does not support something yet. Each difference is put back when its feature exists.

| Snippet | Difference | Until |
|---|---|---|
| `order-status`, part `link-status` | no `batch: 20000 by id` | `batch` is built |
| `order-status`, part `default-unknown` | no `expect-rows: 0..1000` | `expect-rows` is built |
| `orders-ship-by`, part `fill-ship-by` | no `batch: 20000 by id` | `batch` is built |
| `repair-order-status` | `when: ran order-status.link-status`, without `from 1.2.0` | release files exist |
| `orders-customer-index` | written as `create index concurrently`, as `mig make` writes it | – |
| `book-price-check` | written with the action `constraint-add-check` | – |

## How the folders fit together

Migrating `baselines/1.0.0/` with the snippets and installing `schema/` on an empty database end in the same schema. A test checks it.

The extension `pg_trgm` is named in `schema/103-search.sql`, but a run does not create it: a database needs it before the first run.
