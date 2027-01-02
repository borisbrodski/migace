---
type: finding
date: 2027-01-01
commit: ba7c559 (product as of f840ad9)
spec: T5
severity: stops a developer
status: in a spec
---

# A table with a check such as "email or phone" cannot be changed any more: no test row satisfies the coverage rule

## What I did

```sql
create table customer (
  id bigint primary key, email varchar(40), phone varchar(20),
  constraint ck_c check (email is not null or phone is not null)
);
```

`mig baseline` and `mig release 1.0.0` take it. The next release adds one column, `note varchar(9)`, which has nothing to do with the check.

## What I expected, and why

*Test data*, "The coverage rule": "Each must contain at least one `all` row and one `required` row." I can write a `required` row for this table, with an email. And the page says for other columns that can never be empty that no such row is needed.

## What I saw

The rule is stricter than the page. It wants one row in which **every** optional column is empty, and the check forbids that row.

| What I tried | |
|---|---|
| `fill: required`, `row: { email: 'x' }` | `customer has no row in which every column that may be empty is empty`, `never empty: email` |
| two such rows, one without the phone and one without the email, so that each column is empty once | the same message, now without naming a column |
| `num_nonnulls(email, phone) = 1`, either one or the other | red twice: also `customer has no row with a value in every column` |
| a check `s is not null` on one column, and another column comes | the same message, `never empty: s` |
| `mig make --batch` | no file: "there is no value for email, phone … Run mig make in a terminal to give the value." |
| `mig make` at a terminal, both questions answered | writes the snippet with `fill: required`, `row: { email: 'x', phone: 'y' }`, and **`mig test` refuses it with the same message** |
| dropping the check in one snippet, and adding it again in a second one behind an `update` | red; see the scenario |

I found no way through, and no setting for the rule. What is left to a developer is to change `schema/` and give up the check.

## How often

Every time. With rolling upgrades I played one form: a check `s is not null` comes in `finish`, behind the `update` that fills the column, with the row `{ s: 'x' }` (`checks-later.mjs 'not null as'`). The same message. Such a check is ordinary: a customer with an email or a phone, an order line with a book or a voucher, a payment with one of three references. An application with inheritance in one table has them as a matter of course.

## What I think the cause is

The rule asks for one row with everything empty, where its purpose needs each optional column to be empty in some row. The second line of the table has that. Where a check of the table forbids a column to be empty at all, `s is not null`, the column is mandatory in all but the word, and belongs to the sentence "A column that can never be empty needs no `required` row".

## Beside it

At the question of `mig make`, Ctrl+D ends with `an error of MIG-Ace itself. Please report it.` and a stack trace. An empty answer, which the question offers for "stop", ends with "Run mig make in a terminal to give the value", at a terminal.

## The scenario as data

`MIG=… tests/field/values/one-of-two.sh`

## The same with a column that a trigger fills

Added later on 1 January, product as of b268470. An optional column `name_key` that a `before insert or update` trigger always fills can never be empty either, and `mig test` is red in the same way, also behind a mere `column-rename`:

```text
  ✗ customer has no row in which every column that may be empty is empty
    never empty: name_key
    Add a testdata entry with "fill: required" to 20270102-0900-name-key.
```

The entry that it asks for cannot help, since the trigger fills that row too. What goes is to make the column mandatory. `tests/field/stories/filled.mjs`, the four forms with an optional column.

**Another shape, played on acdd7ed, 2027-01-02 (T14): a table that holds one row.** Settings of an installation stand in such a table, and a unique index on a constant keeps it at one:

```sql
create table shop (id bigint primary key, name varchar(20), city varchar(20));
create unique index one_shop on shop ((true));
```

The rule asks for two rows, `all` and `required`, and the table takes one: `duplicate key value violates unique constraint "one_shop"`, or with one of them only, `shop has no row in which every column that may be empty is empty`. So neither the new table nor a later column of it can be proven. ThingsBoard 4.3 has it, `tb_cluster_single_row`, and I had to leave the index out of `schema/` to go on.
