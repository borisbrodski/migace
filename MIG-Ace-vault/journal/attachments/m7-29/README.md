# The measurement of M7.29-AC-01

The files of the journal note [What a schema gives back](../../2026-12-31-m7-29-what-a-schema-gives-back.md).

- `odd.sql`: the odd types and forms of the round trip of `mig make`, as one schema. It was loaded behind the files of `examples/bookshop/schema/`.
- `hard.sql`: expressions and clauses that PostgreSQL writes in its own words.
- `measure.sql`: the questions to the catalog, one line for each fact: kind, name, property, value. Run with `psql -X -q -f measure.sql`.
- `bookshop-and-odd-types.txt`, `hard-expressions.txt`: what PostgreSQL 18 answered. PostgreSQL 15, 16, 17 and the PostgreSQL in memory answered the same, but for the one line that the note names.
