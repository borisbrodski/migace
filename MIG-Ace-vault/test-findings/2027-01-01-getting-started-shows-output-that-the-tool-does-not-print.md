---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T12
severity: misleads
status: in a spec
---

# *Getting started* and *Generated snippets*: the output blocks are not what the tool prints, and a promised message does not exist

## What I did

The page from top to bottom, without Gradle, in an empty folder: `migace.yaml`, `schema/`, `mig baseline 1.0.0`, the new column in `schema/`, `mig make` at a terminal with the answer `'BRONZE'`, `mig test`, and once more without the part that fills. Steps 5 and 6, the build and Java, are not played here.

## What I expected, and why

What the page shows. It is the first page that a new developer works through, and a reader who sees something else asks what they did wrong. `status.md` calls these commands built.

## What I saw

| The page | The tool |
|---|---|
| `Comparing schema/ with the migrated release 1.0.0`, `+ column customer.loyalty_level varchar(10), mandatory` | `schema A built from schema/`, `1.0.0 loaded from baselines/1.0.0/`, `1.0.0 migrated: 0 snippets, 0 parts` |
| `The new column is mandatory. Rows that already exist need a value. Which value should they get? (an expression, or empty to decide later)` | `Value for the rows of customer that exist, column loyalty_level varchar(10) (empty: decide later):` |
| `mig make` writes `…-customer-loyalty.migql.yaml` | `…-customer.migql.yaml`; the other name comes with `mig make customer-loyalty`, as the page says below |
| parts `add-column`, `fill-existing`, `make-mandatory` | `customer-add-column-loyalty-level`, `customer-fill-loyalty-level`, `customer-set-not-null-loyalty-level`, each with a `doc` |
| `update customer set loyalty_level = 'BRONZE'` | the same with `where loyalty_level is null` |
| `mig test`: `schema B release 1.0.0 with data loaded`, `migrate`, `compare A = B, no differences`, `Proven. Fingerprint s1:9f3c…e1a7` | fourteen lines of another form, and `Proven with 1 baseline.` without a fingerprint |
| without the part that fills: `3 rows in customer have no loyalty_level` | `ERROR: check constraint "customer_loyalty_level_not_null" of relation "customer" is violated by some row`, and no number of rows |

The last one is more than form: the page promises the line that tells a developer what is wrong, and the real message speaks of a constraint that the developer never wrote.

*Generated snippets* has the same old form of the question for a value and of `mig make --batch`, and two more:

| The page | The tool |
|---|---|
| `- column customer.mail varchar(255)`, `+ column customer.email varchar(255)`, `Is this a rename of customer.mail to customer.email? [y/N]` | `Is this a rename of column customer.mail to customer.email? [y/N]`, without the two lines |
| `mig compile` with a `todo`: `✗ 20260302-0900-customer-loyalty, part fill-existing`, `TODO: …`, `No migration script was written.` | `migrations/20270101-0702-customer.migql.yaml:11:5: error: a todo is left: Choose a value for the rows of customer that exist` |

What this page says about a removal (a question, and a `todo` after "no"), about a check that tells no value, and about `--empty`, is so.

Two steps that *Getting started* leaves out: the empty folder `migrations/` has to be there ("the folder migrations/ of the setting migrations does not exist. Create it"), and the first `mig release 1.0.0`.

*Moving columns to another table* has the real output of today, so two kinds of blocks stand side by side on one website.

## How often

Each time.

## What I think the cause is

The page seems to be older than the output, and no test holds its blocks against the tool.

## The scenario as data

`create table customer (id bigint not null, name varchar(100) not null, email varchar(200), primary key (id));`, and `loyalty_level varchar(10) not null` in the next release.
