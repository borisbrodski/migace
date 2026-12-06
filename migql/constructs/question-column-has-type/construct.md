# column … has type …

A question of the part API about the schema of the database as it is now. True when the column has the type. Two names of one type are the same: `int` and `integer`, `varchar(20)` and `character varying(20)`. The length, the precision and the scale count. False when the column does not exist.

```text
column <table>.<column> has type <type>
```

## Rules

- It stands wherever a condition stands: `when`, `verify-before`, `verify-after`, and the expressions of MigQL statements.
- It is answered in the schema of the run. A relation of the same name in another schema does not change the answer.
- It is generated as a query of the catalogue. Nothing is created in the database.
- Names are exact, as everywhere in MigQL. `not` in front negates it.

## For administrators

Reads only the catalog of PostgreSQL and takes no lock on the table. In `when` it is asked once, before the first step of the part; in a check or a statement, when that runs.
