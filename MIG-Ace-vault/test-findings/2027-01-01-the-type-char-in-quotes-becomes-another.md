---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: rough
status: corrected
---

# A column of the type `"char"` becomes `character(1)`

`c "char"` in `schema/`: `mig make` writes `add column c "char"`, MigQL reads that as `char`, and `mig test` stops with "column book.c: type: expected "char", actual character". A `column-rename` of such a column stops in the same way. The proof finds it, so no customer meets it; the developer has no way in MigQL and is not told to take native SQL. `"char"` is a type of the system catalogs of PostgreSQL, and hardly anybody has it in an application.

Every time.

## The scenario as data

`node tests/field/odd/odd.mjs 'small: a column of the type'`

**Tried again on c956427, 2027-01-01:** corrected: `"char"` with and without `not null default` keeps its quotes, beside `char`, `char(5)` and `"varchar"`. (`"bit"` keeps them as well. For `bit` no test value is generated, and the message says so.)
