# drop table

Removes a table and its rows.

```text
drop table <table>
```

## Rules

- The rows are gone after this part.
- Older application versions that use the table stop working. Such a part belongs to the phase `finish`.

## For administrators

Removes the table and its rows under an ACCESS EXCLUSIVE lock, held for a moment, and gives its space back at once. After a failure the transaction is rolled back and the table keeps its rows; once the part has committed, only a backup brings the rows back.
