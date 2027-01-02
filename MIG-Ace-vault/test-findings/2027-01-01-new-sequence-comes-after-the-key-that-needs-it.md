---
type: finding
date: 2027-01-01
commit: 788737a
spec: T10
severity: rough
status: in a spec
---

# A natural key becomes a surrogate: the sequence is created after the part that fills the key

## What I did

`country` has the natural key `code`. In the next release it gets `id` as its key, from the sequence `country_seq`, as Hibernate does it. `mig make`, then the answer to the one `todo`, "Choose a value for the rows of country that exist": the next number of the sequence, `nextval('country_seq')`.

## What I expected, and why

That the sequence which the same change brings is there when the key is filled. Until this morning it was: the same answer was proven with the product of before 41c71e3.

## What I saw

Two snippets, in this order:

```text
20270101-1449-country        … add-column-id, fill-id (todo), set-not-null-id, add-country-pkey …
20270101-1450-country-seq    create-sequence, start-behind-the-rows
```

```text
  ✗ 20270101-1438-country, part country-fill-id failed on baseline 1.0.0
    ERROR: relation "country_seq" does not exist
```

## How often

Every time, in `key-natural-to-surrogate` and `key-embedded-id-to-surrogate` of T10.

## What I think the cause is

M7.39-AC-15 sets a new sequence behind the highest key, so its parts have to stand behind the rows. The creation went along with it. Creating the sequence first and setting it last would allow both.

There is a way, and it is a good one: number the rows in the part, and the sequence is set behind them by itself.

```sql
update country set id = o.n from (select code, row_number() over (order by code) as n from country) o where o.code = country.code
```

With that both changes are proven, and the application works. The `todo` could propose it where the column becomes the key.

## The scenario as data

`WAY=plain node tests/field/first-hour/year.mjs key-natural-to-surrogate`; its `change.json` has the way that goes.
