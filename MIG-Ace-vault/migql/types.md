---
type: language
status: direction
---

# Types

The types that MigQL knows. **[direction]** The list is a working assumption: it starts with the types that the catalogue, the bookshop and the website use, and the names of standard SQL that most people know (question 45).

- The name of a type of this list is not case-sensitive: `VARCHAR(20)`, `Varchar(20)` and `varchar(20)` are the same type.
- A type name that is not on this list is the exact name of a type of the schema, such as an enumeration. It follows the rule of [names](names-and-case.md): `Mood` and `mood` are two types.
- A type name in double quotes is always a type of the schema.

| Type | Aliases | Meaning | PostgreSQL |
|---|---|---|---|
| `bigint` | `int8` | a whole number of 64 bits | `bigint` |
| `integer` | `int`, `int4` | a whole number of 32 bits | `integer` |
| `numeric` | `decimal` | a number with a fixed precision and scale: `numeric(12, 2)` | `numeric` |
| `double precision` | `float8` | a floating-point number of 64 bits | `double precision` |
| `character varying` | `varchar` | a text up to a length: `character varying(200)` | `varchar` |
| `character` | `char` | a text of a fixed length: `character(3)` | `char` |
| `text` |  | a text of any length | `text` |
| `boolean` | `bool` | true or false | `boolean` |
| `date` |  | a day | `date` |
| `time without time zone` | `time` | a time of day | `time` |
| `time with time zone` | `timetz` | a time of day with its time zone | `timetz` |
| `timestamp without time zone` | `timestamp` | a day and a time, without a time zone | `timestamp` |
| `timestamp with time zone` | `timestamptz` | a moment: a day and a time, stored in UTC | `timestamptz` |

## Names of several words

- Since M4.4 the names of standard SQL with several words are accepted, and the short names are aliases: a type and its alias are one type. A number stands where standard SQL has it: `character varying(40)`, `timestamp(6) with time zone`. As the value of the parameter `type` of an action, every type of the list can stand in the one-line form `{ … }` where it has no comma.
- The generated SQL writes the short form of PostgreSQL. `with time zone` belongs to `time` and `timestamp` only.

## Gaps

- Details in brackets are numbers only: `varchar(200)`, `numeric(12, 2)`.

## In the code

The list is in `migql/src/types.ts`. A test compares it with this table.
