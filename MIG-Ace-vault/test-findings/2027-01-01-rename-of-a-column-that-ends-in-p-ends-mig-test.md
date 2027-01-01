---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: stops a developer
status: corrected
---

# `mig test` ends with an error of MIG-Ace itself when a renamed column ends in `p`: zip, shop, step

## What I did

An embedded address gets other names of its columns (`@AttributeOverride`), in a project with rolling upgrades: `street` to `home_street`, `zip` to `home_zip`. `mig make`, both `todo` lines away, `mig test`. Then the same with one table of two columns and one rename:

```sh
mig baseline 1.0.0                 # create table customer (id bigint primary key, zip varchar(10));
mig release 1.0.0 --ha-relevant    # ha.enabled: true
mig ha-baseline 1.0.0
mig make                           # create table customer (id bigint primary key, home_zip varchar(10));
mig test
```

## What I expected, and why

"Proven", as for `street` to `home_street`. `zero-downtime.md` has the rename of a column as the one move that MIG-Ace builds itself.

## What I saw

```text
ha 1.0.0   at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts    ok
ha 1.0.0   test data up to 1.0.0: no rows                   ok
mig test: an error of MIG-Ace itself. Please report it.
error: invalid hexadecimal data: odd number of digits
    at pe.Oe (…/@electric-sql/pglite/dist/chunk-Y6PULSM7.js:1:18272)
```

No table and no column is named, so nobody finds out that the name is the reason. Without rolling upgrades the same rename is proven.

## How often

Always, for the same names. The type, the length, the place in the table and the `uid` do not matter.

| Ends the test | Is proven |
|---|---|
| zip, zap, tip, ip, p, step, shop, home_zip: as the old or as the new name | mail, street, name, price, qty, phone, author_id, zipcode, steps and 20 more |
| line1 to line10 | line1 to line11 |
| mail to voilà | mail to café |

## What I think the cause is

The last byte of the name. `p` is `70` in hexadecimal digits, `0` is `30`, `à` is `C3 A0`. In the arguments of a trigger a zero byte ends each name, so the digits are `…7000`. Who looks for `00` in the text of the digits finds it one digit too early, `…7|00|0`, and the rest has an odd number of digits. I predicted step, shop, line10 and voilà from that before I tried them. Looking only at even places would be right.

The same arguments may be read elsewhere; I saw only `mig test`.

## The scenario as data

`tests/field/first-hour/year/entity-embedded-prefix/`, played with `WAY=rolling node tests/field/first-hour/year.mjs entity-embedded-prefix`.

**Tried again on 5031f46, 2027-01-01:** right. `entity-embedded-prefix` of T10, from the two sets of classes to both applications: 2,578 values with the application stopped and 8,040 in a rolling upgrade, all arrived.
