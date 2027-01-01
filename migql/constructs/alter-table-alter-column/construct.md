# alter table … alter column

Changes one property of an existing column.

```text
alter table <table> alter column <column> set not null
alter table <table> alter column <column> drop not null
alter table <table> alter column <column> type <type>
alter table <table> alter column <column> set data type <type>
alter table <table> alter column <column> type <type> using <expression>
alter table <table> alter column <column> set default <value>
alter table <table> alter column <column> drop default
```

## Rules

- One statement changes one property.
- `type` and `set data type` mean the same.
- `using` gives the conversion of the values that are there: an expression of MigQL over the column, such as `using length(mail)`. Without it the database converts as a cast does, and refuses a type to which it has no such cast. An expression that MigQL does not have is written as a `native` part with the whole statement.
- `set not null` needs every row to have a value. Fill the rows in an earlier part.

## Actions

- `do` runs `set not null` as one statement. It reads the whole table under a lock that blocks everybody. The action [`column-set-not-null`](../column-set-not-null/construct.md) has the same result in four steps that do not.

## For administrators

Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes. A new or dropped default and `drop not null` change only the catalog and hold it for a moment; `set not null` reads every row while it holds it, and a new type rewrites the table and its indexes unless the old values fit as they are, such as a longer `varchar`. After a failure the transaction is rolled back and the column is as before.
