---
type: finding
date: 2026-12-29
commit: b77c49f
spec: t1-the-ground
severity: rough
status: in a spec
---

# The sample application cannot run on the bookshop that T1 and T3 use

## What I did

Started `samples/spring-boot-bookshop` on a database of `examples/bookshop`.

## What I expected, and why

T1 wants a load on the sample application that touches every table. T3 runs that application on the grown bookshop of T1.

## What I saw

```text
Schema validation: missing column [text] in table [review]
```

The sample has a schema of its own with `book`, `customer` and `review`, and two endpoints. The bookshop calls the column `review_text`, and has orders, order items and more.

## How often

Every time.

## What I think the cause is

They are two schemas with one name. Either the sample grows to the schema of `examples/bookshop`, or T1 and T3 name another application.
