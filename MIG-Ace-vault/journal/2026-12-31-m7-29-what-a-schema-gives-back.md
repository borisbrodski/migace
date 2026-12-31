---
type: journal
date: 2026-12-31
---

# M7.29 What a schema gives back, and a format for it

By the coder. Spec: [M7.29](../specs/m7-29-the-schema-a-database-should-have.md), AC-01 and AC-02. The order of 31 December says: measure, propose, and stop there. Nothing of the format is built.

## AC-01 The measurement

**What was asked.** The same schema was loaded into PostgreSQL 15.20, 16.16, 17.12 and 18.7 from the official images, each in a container, and into the PostgreSQL in memory, which is PostgreSQL 18.7 in PGlite 0.5.17. Then the catalog of each was asked the same questions, one line for each fact: the kind of an object, its name, a property, and the value as PostgreSQL gives it back. The questions use what a reader of a schema uses: `format_type`, `pg_get_expr`, `pg_get_constraintdef`, `pg_get_indexdef` for a whole index and for each of its columns, `pg_get_viewdef`, and the columns of `pg_constraint`, `pg_index`, `pg_sequence`, `pg_enum` and `pg_type`. The files are in [attachments/m7-29](attachments/m7-29/README.md).

Two schemas:

- **The bookshop with the odd types** of the round trip of `mig make`: 242 facts. An enum, two domains, a sequence with every option, two identities, two generated columns, twenty-odd types with and without length, defaults of every kind, checks, a foreign key that is deferrable, eight indexes (two columns with an order, an expression, a condition, `gin`, `hash`, included columns, an operator class).
- **Hard expressions**: 188 facts. Everything that PostgreSQL is known to write in its own words: `extract`, `substring … from … for`, `position`, `trim`, `overlay`, `at time zone`, `is distinct from`, `between symmetric`, `like … escape`, `similar to`, the operators of JSON, `in` and `any`, `case`, casts, a collation, literals of a date, a time stamp and an interval, `unique nulls not distinct`, `match full`, `on delete set null (column)`.

**The result between the versions.**

| What | The same text on all five? |
|---|---|
| Types and their lengths (`format_type`) | yes |
| Whether a column is mandatory | yes |
| Defaults | yes |
| Check constraints, as a definition and as an expression | yes |
| Generated columns | yes |
| Identities, with the values of their sequence | yes |
| Primary keys and unique constraints | yes |
| Foreign keys: the definition, and the rules as the catalog holds them | yes |
| Indexes: the definition, each column or expression, the condition, the method, the operator class, the included columns | yes |
| Enums, domains with their default and their check, sequences | yes |
| The columns of a view with their types; the arguments and the result of a function | yes |
| **The text of a view** | **no**: PostgreSQL 15 writes `o.customer_id` where 16, 17 and 18 write `customer_id`, in a view that reads one table. A view that joins two tables is the same on all five. |

Of 430 facts, one differs, and it is the one that the spec expected. **For an expression of a table, "structural" needs no parser of our own: the text that the catalog gives back is the same on every version.** PostgreSQL does not keep what the author wrote. It keeps a tree and prints it, and that printing has not changed from 15 to 18 for anything in these sets: `a in (1, 2)` is `(a = ANY (ARRAY[1, 2]))` everywhere, `between symmetric` is four comparisons everywhere, a negative number is `'-1'::integer` everywhere.

**What does change the text: the session that asks.** The same catalog, asked on PostgreSQL 17 with another setting of the session:

| Setting | Facts of 188 that differ | What differs |
|---|---|---|
| `datestyle = 'German, DMY'` | 8 | the literal of a date or a time stamp: `'01.01.2020 00:00:00'` for `'2020-01-01 00:00:00'` |
| `intervalstyle = 'iso_8601'` | 3 | the literal of an interval: `'P1D'` for `'1 day'` |
| `timezone = 'Asia/Tokyo'` | 1 | the literal of a time stamp with a time zone: `'2026-01-01 09:00:00+09'` |
| `search_path = ''` | 3 | the name of a table of the schema: `public.hard` for `hard`, in a foreign key and in a view |
| `standard_conforming_strings = off` | 10 | a text with a backslash, which is written with two |
| `quote_all_identifiers = on` | 91 | every name, in quotes |
| `extra_float_digits = 0` | 0 | nothing in these sets |

So what makes the text the same is not a rule for versions. It is that the procedure reads the catalog with fixed settings, and that the build reads its own database with the same: the date style `ISO, MDY`, the interval style `postgres`, the time zone `UTC`, the schema of the run alone in the search path, `standard_conforming_strings` on, `quote_all_identifiers` off. The script sets and gives back settings of the session already; these join them. An object of a schema that `extra_schemas` names is written with its schema by both sides, because that schema is not the first of the path.

**Two more things about the form.**

- PostgreSQL prints a `case` over several lines, with spaces at their start. An expression in the description has every run of white space as one space.
- A type comes back as one text, `character varying(100)`, `numeric(3,1)`, `timestamp(3) with time zone`, `character varying(10)[]`. The model has it in two parts already, the type and its details.

**What the measurement did not cover.**

- A column that is computed and not stored (`virtual`), a constraint that is not enforced, and a key without overlaps exist in PostgreSQL 18 alone. A project that supports 15 cannot have them.
- A schema that is reached by an upgrade in place of an install. The proof of `mig test` compares exactly that with the model in every run, text for text, and has done so since M5.2. What it compares is what the catalog gives back on one version; this measurement adds that the versions agree.
- Collations of ICU and other providers, extensions, partitioned tables, policies, rules. The model does not have them.

## AC-02 A proposal for the format

Provisional names throughout. The example is the bookshop's `customer` and `orders` as `schema/` has them.

```json
{
  "format": 1,
  "tables": {
    "customer": {
      "columns": {
        "id": { "type": "bigint", "mandatory": true },
        "name": { "type": "character varying", "length": 100, "mandatory": true },
        "email": { "type": "character varying", "length": 255, "mandatory": false },
        "created_at": { "type": "timestamp without time zone", "mandatory": true },
        "loyalty_level": { "type": "character varying", "length": 10, "mandatory": true }
      },
      "primary-key": { "name": "customer_pkey", "columns": ["id"] }
    },
    "orders": {
      "columns": {
        "id": { "type": "bigint", "mandatory": true },
        "customer_id": { "type": "bigint", "mandatory": true },
        "status": { "type": "character varying", "length": 20, "mandatory": true },
        "created_at": { "type": "timestamp without time zone", "mandatory": true },
        "total_cents": { "type": "bigint", "mandatory": true },
        "status_id": { "type": "bigint", "mandatory": true },
        "ship_by": { "type": "date", "mandatory": false }
      },
      "primary-key": { "name": "orders_pkey", "columns": ["id"] },
      "foreign-keys": {
        "fk_orders_status": {
          "columns": ["status_id"],
          "references": { "table": "order_status", "columns": ["id"] },
          "on-update": "no action", "on-delete": "no action"
        },
        "orders_customer_id_fkey": {
          "columns": ["customer_id"],
          "references": { "table": "customer", "columns": ["id"] },
          "on-update": "no action", "on-delete": "no action"
        }
      },
      "indexes": {
        "ix_orders_customer": { "columns": [{ "column": "customer_id" }], "unique": false, "method": "btree" }
      }
    }
  }
}
```

The rest of the bookshop adds what these two tables do not have:

```json
"review": {
  "columns": {
    "stars": { "type": "integer", "mandatory": true }
  },
  "checks": {
    "review_stars_check": { "expression": "((stars >= 1) AND (stars <= 5))" }
  }
}
```

**The rules of the proposal.**

- **A thing with a name is a key.** Tables, columns, constraints and indexes are objects whose keys are the names. The order of the columns of a table has no meaning and is not there. Where an order has a meaning, the value is a list: the columns of a key, of a foreign key, of an index.
- **A type is the type of the model, with its numbers as numbers:** `length` for a text, `precision` and `scale` for a number, `precision` for a time, and `array` with the number of dimensions for a list. `numeric(3,1)` is `{ "type": "numeric", "precision": 3, "scale": 1 }`. No value is there where the type has none.
- **A property that has its plain value is left out,** as the model leaves it out: no default, no identity, not computed, not deferrable. A property that every object of the kind has is always there: `mandatory`, `unique`, `method`.
- **A column of an index is an object:** `{ "column": "note" }` or `{ "expression": "lower((note)::text)" }`, with `descending`, `nulls` (`first`, `last`), `operator-class` and `collation` where they are not the plain ones. Included columns are a list of their own, `include`. The condition of a partial index is `condition`, an expression. `nulls-not-distinct` where it is set.
- **An expression is the text that PostgreSQL gives back,** read with the fixed settings of the measurement, with every run of white space as one space. That holds for a default, for the expression of a computed column, for a check, for an expression and a condition of an index, and for the check and the default of a domain. No digest anywhere. Nothing was found that the five versions write in two ways, so no question goes to the owner from here.
- **The rules of a foreign key are words:** `on-update` and `on-delete` with `no action`, `restrict`, `cascade`, `set null`, `set default`; `deferrable` with `initially immediate` or `initially deferred` where the key is deferrable; `match` where it is `full`; the columns of `set null (…)` where the rule names some.
- **An identity** is `identity`, `always` or `by default`. The values of its sequence are not in the description: the model does not have them today. They can join it, the measurement found them the same.
- **Beside the tables:** `sequences` with their type and values, `enums` with their labels in their order, `domains` with their type, whether they are mandatory, their default and their checks. Views, functions, procedures and triggers are AC-03 and not proposed here; the measurement says for them that the columns of a view and the signature of a function are the same on all five, and the text of a view is not.

**Not in the description, and never compared:** tablespaces and the settings of storage; owners and rights; statistics; the order of the columns of a table; comments; the tables of the ledger and every object with the prefix of MIG-Ace; the values that a sequence has reached; the rows.

**Open, for the review.**

1. Keys in place of lists make a rename look like a thing that is gone and a thing that is new. That is what it is for a check of a database, which knows no history.
2. `length`, `precision` and `scale` as numbers need a rule for each family of types in `core/`, which knows no database. The model's one text, `typeDetails`, is the other way: `"details": "3,1"`. The proposal takes the numbers because the spec says structure wherever a thing has structure.
3. The name of a constraint that PostgreSQL chose itself, such as `orders_customer_id_fkey` and `review_stars_check`, is in the description as every other name. It was the same on all five. Whether a database that somebody restored with other names should fail the check is the owner's to say; with the names as keys it does.
