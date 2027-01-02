---
type: finding
date: 2027-01-01
commit: eab04e0
spec: T14, Keycloak 26.4.7 to 26.8.4
severity: misleads
status: in a spec
---

# The copy that a `todo` proposes as a native part makes the proof ask for rows of every table

## What I did

T14 with Keycloak. In 26.8 the link of an identity provider to its organization moves from a column to a table of its own. `mig make` sees it and proposes the copy in the `todo`, and this is very good. It says: "The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part." I did that. The baseline has real rows, as [the proof loop](https://migace.openbrod.org/docs/proof-loop/) advises: 2,558 rows that Keycloak 20 wrote itself.

## What I expected, and why

The proof. [Test data](https://migace.openbrod.org/docs/test-data/) says under "The coverage rule": "Only affected tables are checked: those whose columns changed, and those that a data part wrote to." The part writes to one table.

## What I saw

70 errors about 48 tables, none of which the snippet touches:

```text
  ✗ realm_smtp_config has no row with a value in every column
    Add a testdata entry with "fill: all" to 20270101-2129-identity-provider-2.
```

It is meant so: [Native SQL](https://migace.openbrod.org/docs/native-sql/) says "It cannot tell which rows a native data statement changed. After such a part, the test data of all tables is checked, not only of one." I found that sentence after the 70 errors. The page about the rule does not have it, the message does not say why it asks, and the `todo` sends the developer exactly there.

A baseline of made-up rows has both rows of every table, so nobody sees it there. It meets the one who did what the manual advises and took real rows.

The way through was to write the copy in MigQL, without the clause. This is right when the application is stopped. **In a rolling upgrade there is no such way**: the lock is needed there, and with it 70 entries of test data for tables that have nothing to do with it.

## How often

Every time. In small: one table `untouched` with one row, and a copy from `book` to `book_publisher`. In MigQL proven; as a native part red, `untouched has no row in which every column that may be empty is empty`; without `for key share` too, so it is the native part and not the clause.

## What I think the cause is

The rule is right for a native statement that nobody reads. But MIG-Ace does read native SQL: the editor knows the names of its tables. An `insert into <table>`, `update <table>` or `delete from <table>` names what it writes to; only a call, a `do` block and a cascade do not. If it stays as it is: one sentence on the page of the rule, and the reason in the message.

## The scenario as data

`node tests/field/make/native-copy-rows.mjs`
