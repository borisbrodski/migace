# constraint-add-foreign-key

Adds a foreign key without blocking the table while its rows are checked.

## Result

The foreign key exists and is valid. Every row must point to an existing row of the other table.

## Parameters

| Parameter | Meaning |
|---|---|
| `name` | The name of the constraint. The second step needs it. |
| `table` | The table that gets the foreign key. |
| `columns` | The column that points to the other table, or a list of columns: `[book_id, currency]`. |
| `references` | The table that is pointed to. |
| `referenced-columns` | Optional. The columns of the other table. Without it, its primary key. |
| `on-delete` | Optional. What happens to a row when the row it points to is deleted: `cascade` deletes it too, `set null` empties its columns, `restrict` and `no action` refuse the delete. Without it, `no action`. |

## PostgreSQL

Two steps:

1. The constraint is added as not valid. New and changed rows are checked from now on.
2. The validation of the constraint checks the rows that exist.

## Locks

Step 1 takes a strong lock on both tables for a moment. Step 2 reads the rows under a lock that lets everybody read and write.

## After a failure

- Step 2 fails if a row points to nothing. The constraint stays, not valid. Correct the rows and run again; the run continues with step 2.

## Notes

- The plain statement `alter table … add constraint … foreign key …` under `do` is one step. It checks all rows under its lock.
- The plain statement under `do` takes the same rule at its end: `… references book on delete cascade`.

## For administrators

Adds the foreign key as not valid under a SHARE ROW EXCLUSIVE lock on both tables, held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row points to nothing, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.
