# alter table … drop column

Removes one column and its values.

```text
alter table <table> drop column <column>
```

## Rules

- The values are gone after this part. Keep the column for one more release when a repair may still need it.
- Older application versions that read the column stop working. Such a part belongs to the phase `finish`.

## For administrators

Takes an ACCESS EXCLUSIVE lock on the table for a moment: the column is only marked as dropped in the catalog, and the table is not rewritten. Its space comes back as rows are written again. After a failure the transaction is rolled back and the column keeps its values.
