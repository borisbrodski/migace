---
type: language
status: direction
---

# Functions in expressions

The functions a MigQL statement or a condition may call. **[direction]** The list starts with the functions the website uses and the ones a subquery needs, and grows when a real migration needs a function. No function of the project or of another schema is ever on it, see [Answers after M4.7](../decisions/answers-after-m4-7.md).

A call of any other function is an error that names the function and points to this list. A function that only one database has belongs in a `native` part.

Names of functions are not case-sensitive.

**[decided]** by the project owner on 19 December 2026, see [Answers after M6.4](../decisions/answers-after-m6-4.md):

- The list of MigQL is its own. It does not follow the functions of PostgreSQL, because more databases come later.
- It is short. Every function of it can be mapped on every supported database, to a function of that database or to one that MIG-Ace writes.
- The names are those that are common in SQL.
- A function has aliases, so that an author who knows another database reads and writes the name they know, for example `len` for `length`, `nvl` and `ifnull` for `coalesce`, `substr` for `substring`. An alias has the meaning of the main name. It counts for a checksum as it is written, and on each database it generates the function that is nearest to its name, see [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md). Which aliases exist is **[direction]** and waits for a spec.

| Function | Aliases | Meaning | PostgreSQL |
|---|---|---|---|
| `upper(text)` | `ucase` | the text in upper case | `upper(text)` |
| `lower(text)` | `lcase` | the text in lower case | `lower(text)` |
| `trim(text)` | | the text without spaces at its start and its end | `trim(text)` |
| `substring(text, start, length)` | `substr` | a piece of the text; the first character has the position 1 | `substring(text, start, length)` |
| `length(text)` | `len`, `char_length` | the number of characters | `length(text)` |
| `coalesce(value, …)` | `nvl`, `ifnull` | the first value that is not null | `coalesce(value, …)` |
| `days(number)` | | a number of days, to add to a date or to subtract from it | `make_interval(days => number)` |
| `count(*)` | | the number of rows of a subquery | `count(*)` |
| `max(value)` | | the largest value of a subquery | `max(value)` |
| `min(value)` | | the smallest value of a subquery | `min(value)` |
| `sum(value)` | | the sum of the values of a subquery | `sum(value)` |

The aliases are **[direction]**, built with [M7.5](../specs/m7-5-corrections.md) and changed with [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md):

| Alias | Main name | Generates on PostgreSQL |
|---|---|---|
| `ucase` | `upper` | `upper` |
| `lcase` | `lower` | `lower` |
| `substr` | `substring` | `substr` |
| `len` | `length` | `length` |
| `char_length` | `length` | `char_length` |
| `nvl` | `coalesce` | `coalesce` |
| `ifnull` | `coalesce` | `coalesce` |

- An alias has the meaning of its main name. On each database it generates the function that is nearest to its name: PostgreSQL has `substr` and `char_length`, so they generate themselves; the others generate the function of their main name. A call by an alias and a call by the main name may be different SQL with the same meaning.
- An alias is nothing special for a checksum. **[decided]** It counts as it is written: `len(x)` and `length(x)` have different checksums, and a change from one to the other in a released part is an edit for the guard, like any other. The addition to rule `v1` that M7.5 made is gone.
- An alias is never a function of the list, a key word, or a word of the part API. A test checks the whole list.
- The editor offers the main names and, after them, the aliases, each marked with `Alias of …`. Hover on an alias names the main function.
- `mig make` writes the spelling that the project uses most, where it has a free choice: see [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md).

These are written with their own syntax and are not functions of this list:

| Syntax | PostgreSQL |
|---|---|
| `cast(value as type)` | `cast(value as type)` |
| `next value for sequence` | `nextval('sequence')` |
| `current_date` | `current_date`: the date of now |
| `current_timestamp` | `current_timestamp`: the date and the time at the start of the transaction |
| `case when … then … else … end` | the same |

`current_date` and `current_timestamp` are written without parentheses, as in standard SQL and in HQL. They are key words: a column with such a name is written in quotes, `"current_date"`. `now()` is PostgreSQL's spelling of `current_timestamp` and is not part of MigQL. **[decided]** by the owner on 17 December 2026, see [Answers after M6.2](../decisions/answers-after-m6-2.md).

## The part API

Questions about the schema of the database as it is now, for `when`, `verify-before` and `verify-after`. **[decided]** that they exist, see [Answers after M4.7](../decisions/answers-after-m4-7.md). **[direction]** for the list and the spelling.

They are part of MigQL, not functions in the database. The generator writes each one as a query of the catalogue, in the schema of the run. Nothing is created in the database. Names are exact, as everywhere in MigQL.

| Question | True when | Since |
|---|---|---|
| `table review exists` | the table exists | M3 |
| `column book.isbn exists` | the column exists | M3 |
| `index book_title_idx exists` | the index exists | M3 |
| `constraint book.book_price_positive exists` | the table has a constraint of that name | M4.8 |
| `sequence book_seq exists` | the sequence exists | M4.8 |
| `column book.isbn is nullable` | the column may be empty; `is not nullable` for the opposite | M4.8 |
| `column book.price has type numeric(10,2)` | the column has that type; two names of one type, such as `int` and `integer`, are the same | M4.8 |
| `table review has rows` | the table has at least one row | M4.8 |

Every question can be negated with `not`. A question about a table or a column that does not exist is false.

## Native SQL

A native statement may call the functions that come with PostgreSQL, and nothing else. **[decided]** A function of `schema/`, of another schema or of an administrator is an error at build time. The build reads the statement with PostgreSQL's parser, and the code of a `do` block with its PL/pgSQL parser. `execute` of a text built at run time is an error, because no parser can read it.

A function that runs without being named, such as a trigger, a default or a check constraint, is not a call of the part and is not checked.

## In the code

- The names, their descriptions and the aliases are in `migql/src/functions.ts`. The check uses that list.
- The PostgreSQL form of a function that is spelled differently is in `migql/generators/postgresql/expressions.ts`.
- A new function is added in both places and in this note, with a test for each.
