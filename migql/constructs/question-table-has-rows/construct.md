# table … has rows

A question of the part API about the schema of the database as it is now. True when the table has at least one row. False when the table does not exist.

```text
table <table> has rows
```

## Rules

- It stands wherever a condition stands: `when`, `verify-before`, `verify-after`, and the expressions of MigQL statements.
- It is answered in the schema of the run. A relation of the same name in another schema does not change the answer.
- It is generated as a query of the catalogue. Nothing is created in the database.
- Names are exact, as everywhere in MigQL. `not` in front negates it.

## For administrators

Reads at most one row of the table under an ACCESS SHARE lock, which blocks nobody who reads or writes, but waits for a change of the schema that holds an ACCESS EXCLUSIVE lock. In `when` it is asked once, before the first step of the part; in a check or a statement, when that runs.
