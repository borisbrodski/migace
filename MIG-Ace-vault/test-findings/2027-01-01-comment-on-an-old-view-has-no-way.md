---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: stops a developer
status: corrected
---

# A comment on a view that is there already has no way into a release

## What I did

`comment on view v is 'the view';` comes into `schema/`, for a view that the last release has. The text of the view stays.

## What I expected, and why

*The desired schema*: for views "you only keep their current definition in the schema folder, and you write no snippets for them".

## What I saw

`mig make`: "Left to schema/: view v. Nothing to generate: the snippets reach schema/." Then `mig test`:

```text
✗ A and B differ
different   view v: comment: expected the view, actual nothing
```

A snippet of my own is refused as well: "comments on the view v. Views, functions, procedures and triggers belong in schema/: a run brings them up to date after the snippets." But the run does not bring it, because the text of the view is the same. The only way that I found is to change the text of the view too, by a space for example, and no message says so. The comment on a view that is new in the same release works.

## How often

Every time.

## What I think the cause is

The checksum that decides whether a view is replaced is made from `create view` alone; the comment is in `extras` and does not count.

## The scenario as data

`node tests/field/odd/odd.mjs 'small: a comment of a view'`

**Tried again on 42e6958, 2027-01-01:** right. A new, a changed and a removed comment reaches an old view, and so does one of a trigger; new and changed ones reach a function and a procedure. An upgraded customer has the comments of a new one each time. What is left is a comment that is taken away from a function: [[2027-01-01-comment-taken-from-a-function-stays]].
