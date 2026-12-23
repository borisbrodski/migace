# alter table … drop column

Removes one column and its values.

```text
alter table <table> drop column <column>
```

## Rules

- The values are gone after this part. Keep the column for one more release when a repair may still need it.
- Older application versions that read the column stop working.
- In a project with rolling upgrades (`ha.enabled`) the part carries both phases when it has no phase of its own: at `start` the column loses its mandatory rule, at `finish` it goes. So the new version inserts without the column, and the older one still finds it. Written with `phase: finish` the part is the plain drop, all of it at `finish`; then the proof fails when the column is mandatory and has no default, because the new version cannot insert before `finish`.

## For administrators

Takes an ACCESS EXCLUSIVE lock on the table for a moment: the column is only marked as dropped in the catalog, and the table is not rewritten. Its space comes back as rows are written again. After a failure the transaction is rolled back and the column keeps its values.

## For administrators, in a rolling upgrade

In the phase start the column only loses its mandatory rule, under an ACCESS EXCLUSIVE lock on the table held for a moment, so that the new version of the application can write rows without it while the older version still uses it. In the phase finish the column is marked as dropped in the catalog, again under a lock held for a moment, and its values are gone. After a failure the step is rolled back and runs again in the next run of its phase.
