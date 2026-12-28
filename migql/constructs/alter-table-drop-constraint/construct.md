# alter table … drop constraint

Removes one constraint of a table: a check, a unique constraint, a foreign key or the primary key.

```text
alter table <table> drop constraint <name>
```

## Rules

- The constraint is named. A constraint without a name of its own has the one that the database chose, such as `review_stars_check`.
- The rows are not touched.
- A unique constraint and a primary key take their index with them.
- A primary key or a unique constraint that a foreign key of another table points to cannot go before that foreign key.
- In an editor, completion offers the constraints that the table has when the part runs, and a name that the table does not have is an error.

## For administrators

Takes an ACCESS EXCLUSIVE lock on the table for a moment and changes only the catalog, without reading a row; a foreign key also locks the table that it points to for that moment. The index of a unique constraint or of a primary key is removed with it. After a failure the transaction is rolled back and the constraint is kept.
