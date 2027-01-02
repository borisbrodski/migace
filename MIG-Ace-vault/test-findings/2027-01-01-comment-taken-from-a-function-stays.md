---
type: finding
date: 2027-01-01
commit: 42e6958 (product as of 5646f38)
spec: T5, found in the retry of the comment on an old view
severity: rough
status: corrected
---

# A comment that is taken away from a function or a procedure stays, and the proof is red

## What I did

`function f()` with `comment on function f() is 'old'` in the release 1.0.0. In `schema/` of the next one only the comment is gone.

## What I expected, and why

As with a view, where the same is right since 7d3bfef: the checksum of the object covers its comment, so the run brings it up to date.

## What I saw

`mig make`: "Left to schema/: function f(). Nothing to generate: the snippets reach schema/." Then `mig test`:

```text
✗ A and B differ
different   function f(): comment: expected nothing, actual old
```

The same for a procedure. New and changed comments are right for both, and for views and triggers all three are.

## How often

Every time.

## What I think the cause is

`create or replace function` keeps the comment that the function has, and only a comment in `schema/` is written behind it. It would need `comment on … is null`.

## The scenario as data

`node tests/field/make/comments.mjs 'function: taken away'`

**Tried again on d1fccef, 2027-01-02:** right, the comment is gone after the upgrade.
