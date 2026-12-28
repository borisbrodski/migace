# column-rename

Gives a column another name.

## Result

The column has the new name, and its values.

Without `new-column` everything else stays too, as far as one statement of the database keeps it: see below for a project with rolling upgrades. With `new-column` the part says what the column has under its new name, and that is what it has afterwards: its mandatory rule, its default, its check constraints, its indexes and its unique constraints.

## Parameters

| Parameter | Meaning |
|---|---|
| `table` | The table of the column. |
| `from` | The name the column has now. |
| `to` | The new name. |

## The description of the new column

`new-column` stands beside the action, in the same part. It is a list of statements, written as under `do`: what you would write if the column were new.

```yaml
parts:
  - rename-mail:
      column-rename: { table: customer, from: mail, to: email }
      new-column:
        - alter table customer add column email varchar(255) not null default ''
        - create index ix_customer_email on customer (email)
        - alter table customer add constraint uq_customer_email unique (email)
        - alter table customer add constraint ck_customer_email check (email like '%@%')
        - postgresql: create index ix_customer_email_lower on customer (lower(email)) where email is not null
```

- The first statement adds the column of the rename: `alter table <table> add column <to> <type>`, with `not null`, `default`, `check (…)` and `unique` where the column has them.
- Every other statement is an index or a constraint of the table that names the new column: `create index`, `create unique index`, `alter table … add constraint … unique (…)` and `alter table … add constraint <name> check (…)`. A check constraint of the list has a name.
- An index that MigQL cannot write, one with an expression or a condition, stands in the SQL of the database, under the name of the database: `- postgresql: create index …`. It is one `create index` on the table of the rename.
- A foreign key and a primary key are not written there. The rename gives the new column the foreign keys of the old one itself.
- The type is the type of the old column. Another type stops the part, in every form of the rename: a rename copies the values as they are, and a change of the type is a part of its own.
- A default that the list does not give is the default of the old column. The collation and the comment of the old column stay in every case.

What the description says differently from the old column is a change on the way: another default, more or fewer indexes, another check constraint, a mandatory rule where every row has a value.

`mig make` writes the description when it writes a rename: what the old column has, with the new name of the column in it.

## PostgreSQL

Without rolling upgrades: one statement, `alter table … rename column … to …`. With `new-column` a second statement follows: it stops when the type is another one, drops the check constraints, unique constraints and indexes of the column that the description does not name, makes those that it names and the column lacks, and sets the default and the mandatory rule as the description has them. An index or a constraint with a name of the description is taken as the one that is meant.

In a project with rolling upgrades (`ha.enabled`) the action carries both phases, and for the time between them the table has the column under both names:

- `start`: the new column, with the collation and the comment of the old one; a trigger of MIG-Ace and its function, which give both columns the same value in every row that is written; what the description gives the new column, built while the column is empty and in the order of the list, each index with `create index concurrently if not exists` in a statement of its own, each unique constraint from such an index, and each check constraint as one that is not valid yet, all under a name that starts with the prefix of the ledger; the foreign keys that name the old column, each again with the new one and not valid yet; the copy of the values, in portions of 64 blocks of the table, each committed on its own; the validation of those foreign keys and check constraints; the mandatory rule, in the four steps of `column-set-not-null`.
- `finish`: the trigger and its function go, the default is set, a sequence that belongs to the old column moves to the new one, the old column goes with its indexes and constraints, and what `start` built gets its names: the indexes and constraints those of the description, the foreign keys those of the originals.

The script builds what the part says, and reads nothing from `schema/`: the script of a later release gives the part the same steps. A unique index of the description that is `nulls not distinct` is built plain, and the build warns that the option is lost: a column that is still empty cannot have it.

Without `new-column` the new column is built alone: with the type, the mandatory rule and the default that the old one has in the database, and without an index or a constraint. What the old column had of those goes with it at `finish`, and the proof of `mig test` names what is then missing against `schema/`.

After `finish` the table is what the same part leaves without rolling upgrades, apart from the place of the column among the others. A run without a phase does both in one go.

The rule of the trigger: an insert that gives the new column a value sets the old one from it, and every other insert sets the new one from the old; an update follows the column that it changed, the new one where both changed.

The action does not take `phase: finish`: it is in both phases already.

It stops at its first step, and changes nothing, for a column that it cannot rename by way of a second one: a column of the primary key, a column that a foreign key of another table refers to, an identity column and a column that the database computes. Such a column is renamed with the application stopped, in a native part.

A column with the new name that is there already is taken, when it has the type of the old one and holds no value. Otherwise the action stops.

## Locks

The plain rename changes only the catalog. The strong lock on the table is held for a moment.

In a rolling upgrade: an index is built under a lock that lets the application read and write, and the constraint takes its index under a strong lock held for a moment. The copy locks the rows of one portion until the portion ends, and nothing else. The validation of a foreign key and of the mandatory rule reads every row under a lock that lets the application read and write.

## After a failure

The plain action is one step. After a failure nothing is changed, and the next run tries again.

In a rolling upgrade the action is eleven steps without a description. With one it is seven, four more for the mandatory rule, one more where the list has an index or a constraint, one more for every index, and two more for every unique constraint and every check constraint of the list. A step that failed is rolled back and runs again in the next run of its phase; the steps before it are done. The copy can be repeated: a row that is copied is left alone. A build of an index that did not end leaves an index that is not valid; the next run drops it and builds it again.

A part that got its description after it ran has other steps than it had. So in a script with phases a part counts as done when its last step is done, whatever number that step had.

## Notes

- A change of case only, such as `key` to `Key`, is an ordinary rename.
- An older application version that uses the old name stops working after a plain rename.
- In a rolling upgrade the trigger of the action fires for every row that the copy writes, and so do the triggers of the table itself.
- A default of the old column counts for both until `finish`: a row that the new version writes without a value gets the default of the old column.
- An index or a constraint that the old column has and the description does not name is not built again; it goes with the old column.
- An index or a constraint that a later part made under a name of the description is kept, and the one of the rename goes: a database that jumps over releases runs both in one go.
- An index or a constraint of the old column that a later part drops between the two phases is not given to the new column: the phase `start` notes which names of the description the table has, in the comment of the function of its trigger, and the phase `finish` drops its own one where such a name is gone. So a database that jumps over the release of a rename and over a later release that dropped an index of the column ends without that index, in one go and in two phases.
- The plan of a release, which brings a database of the proof to that release, has the plain rename with its second statement: its way is the past and runs in one go.

## For administrators

Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. An application version that still uses the old name fails from then on, unless the rename runs with the phases start and finish. After a failure nothing is changed.

## For administrators, in a rolling upgrade

In the phase start the table gets the column a second time under the new name, a trigger of MIG-Ace that keeps both the same for every write, and a copy of the values in portions, each of which locks its rows until it ends; before the copy the indexes and constraints that the part gives the new column are built, the indexes with "concurrently", which lets the application write, and afterwards comes the mandatory rule. In the phase finish the trigger and the old column go under an ACCESS EXCLUSIVE lock held for a moment, and what the phase start built gets its names. A step that failed is rolled back and runs again; the copy leaves alone what it has copied, and an index whose build did not end is dropped and built again.
