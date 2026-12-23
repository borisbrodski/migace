# column-rename

Gives a column another name.

## Result

The column has the new name. Its values, its type and its constraints stay.

## Parameters

| Parameter | Meaning |
|---|---|
| `table` | The table of the column. |
| `from` | The name the column has now. |
| `to` | The new name. |

## PostgreSQL

Without rolling upgrades: one statement, `alter table … rename column … to …`.

In a project with rolling upgrades (`ha.enabled`) the action carries both phases, and for the time between them the table has the column under both names:

- `start`: the new column, with the type, the collation and the comment of the old one; a trigger of MIG-Ace and its function, which give both columns the same value in every row that is written; the copy of the values, in portions of 64 blocks of the table, each committed on its own; the mandatory rule where the old column has it, in the four steps of `column-set-not-null`; the unique constraints, foreign keys, check constraints and indexes that name the old column, each again with the new one, under a name that starts with the prefix of the ledger.
- `finish`: the trigger and its function go, the default of the old column and a sequence that belongs to it move to the new one, the old column goes, and the copies get the names of the originals.

After `finish` the table is what the plain rename leaves, apart from the place of the column among the others. A run without a phase does both in one go.

The rule of the trigger: an insert that gives the new column a value sets the old one from it, and every other insert sets the new one from the old; an update follows the column that it changed, the new one where both changed.

The action does not take `phase: finish`: it is in both phases already.

It stops at its first step, and changes nothing, for a column that it cannot rename by way of a second one: a column of the primary key, a column that a foreign key of another table refers to, an identity column and a column that the database computes. Such a column is renamed with the application stopped, in a native part.

## Locks

The plain rename changes only the catalog. The strong lock on the table is held for a moment.

In a rolling upgrade: the copy locks the rows of one portion until the portion ends, and nothing else. The validation of the mandatory rule reads every row under a lock that lets the application read and write. Building the copy of an index or of a unique constraint blocks writes to the table for the time of the build.

## After a failure

The plain action is one step. After a failure nothing is changed, and the next run tries again.

In a rolling upgrade the action is ten steps. A step that failed is rolled back and runs again in the next run of its phase; the steps before it are done. The copy can be repeated: a row that is copied is left alone.

## Notes

- A change of case only, such as `key` to `Key`, is an ordinary rename.
- An older application version that uses the old name stops working after a plain rename.
- In a rolling upgrade the trigger of the action fires for every row that the copy writes, and so do the triggers of the table itself.
- A default of the old column counts for both until `finish`: a row that the new version writes without a value gets the default of the old column.
- The copy of a check constraint or of an index is made from its text in the catalog, with the new name in place of the old one wherever the old one stands as a whole word. A text inside the expression that is spelled like the column is replaced too; the comparison of the proof then shows a difference.

## For administrators

Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. An application version that still uses the old name fails from then on, unless the rename runs with the phases start and finish. After a failure nothing is changed.

## For administrators, in a rolling upgrade

In the phase start the table gets the column a second time under the new name, a trigger of MIG-Ace that keeps both the same for every write, and a copy of the values in portions, each of which locks its rows until it ends; then the mandatory rule, and the constraints and indexes of the old column again on the new one, where the build of an index blocks writes to the table. In the phase finish the trigger and the old column go under an ACCESS EXCLUSIVE lock held for a moment, and the copies get the names of the originals. A step that failed is rolled back and runs again; the copy leaves alone what it has copied.
