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

- `start`: the new column, with the type, the collation and the comment of the old one; a trigger of MIG-Ace and its function, which give both columns the same value in every row that is written; the indexes and the unique constraints that `schema/` gives the new column, built while the column is empty, each index with `create index concurrently if not exists` in a statement of its own and each unique constraint from such an index, under a name that starts with the prefix of the ledger; the foreign keys that name the old column, each again with the new one and not valid yet; the copy of the values, in portions of 64 blocks of the table, each committed on its own; the validation of those foreign keys; the mandatory rule where the old column has it, in the four steps of `column-set-not-null`.
- `finish`: the trigger and its function go, the default of the old column and a sequence that belongs to it move to the new one, the old column goes with its indexes and constraints, and what `start` built gets its names: the indexes and unique constraints those of `schema/`, the foreign keys those of the originals.

The indexes and unique constraints are read from `schema/` when the script is built. An index counts when the new column is among its columns and no expression and no condition of it uses the column. A unique constraint or a unique index that is `deferrable` or `nulls not distinct` is built plain, and the build warns with the option that is lost: a column that is still empty cannot have it.

After `finish` the table is what the plain rename leaves, apart from the place of the column among the others. A run without a phase does both in one go.

The rule of the trigger: an insert that gives the new column a value sets the old one from it, and every other insert sets the new one from the old; an update follows the column that it changed, the new one where both changed.

The action does not take `phase: finish`: it is in both phases already.

It stops at its first step, and changes nothing, for a column that it cannot rename by way of a second one: a column of the primary key, a column that a foreign key of another table refers to, an identity column and a column that the database computes. Such a column is renamed with the application stopped, in a native part.

It stops there too for a column that a check constraint uses, and for one that an index uses in an expression or in its condition: their text is not written again with another name in it. The message names the constraint or the index. The author does these by hand: a part before the rename adds the new column with the type of the old one, another one adds the constraint or creates the index for it, and the rename takes the column that is there. It takes such a column only when it has the type of the old one and holds no value, and it still stops when the old column has a check constraint and the new one has none, and the same for such an index.

## Locks

The plain rename changes only the catalog. The strong lock on the table is held for a moment.

In a rolling upgrade: an index is built under a lock that lets the application read and write, and the constraint takes its index under a strong lock held for a moment. The copy locks the rows of one portion until the portion ends, and nothing else. The validation of a foreign key and of the mandatory rule reads every row under a lock that lets the application read and write.

## After a failure

The plain action is one step. After a failure nothing is changed, and the next run tries again.

In a rolling upgrade the action is eleven steps, one more for every index and two more for every unique constraint of the new column. A step that failed is rolled back and runs again in the next run of its phase; the steps before it are done. The copy can be repeated: a row that is copied is left alone. A build of an index that did not end leaves an index that is not valid; the next run drops it and builds it again.

The number of steps follows from `schema/`, which changes from release to release. So in a script with phases a part counts as done when its last step is done, whatever number that step had.

## Notes

- A change of case only, such as `key` to `Key`, is an ordinary rename.
- An older application version that uses the old name stops working after a plain rename.
- In a rolling upgrade the trigger of the action fires for every row that the copy writes, and so do the triggers of the table itself.
- A default of the old column counts for both until `finish`: a row that the new version writes without a value gets the default of the old column.
- An index or a unique constraint that the old column has and `schema/` does not give the new one is not built again; it goes with the old column.
- The plan of a release, which brings a database of the proof to that release, has the plain rename: its way is the past and runs in one go.

## For administrators

Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. An application version that still uses the old name fails from then on, unless the rename runs with the phases start and finish. After a failure nothing is changed.

## For administrators, in a rolling upgrade

In the phase start the table gets the column a second time under the new name, a trigger of MIG-Ace that keeps both the same for every write, and a copy of the values in portions, each of which locks its rows until it ends; before the copy the indexes and unique constraints that schema/ gives the new column are built with "concurrently", which lets the application write, and afterwards comes the mandatory rule. In the phase finish the trigger and the old column go under an ACCESS EXCLUSIVE lock held for a moment, and what the phase start built gets its names. A step that failed is rolled back and runs again; the copy leaves alone what it has copied, and an index whose build did not end is dropped and built again.
