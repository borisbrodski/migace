---
type: finding
date: 2026-12-31
commit: d3cff79 (product as of c53057b)
spec: T7
severity: misleads
status: in a spec
---

# Two branches that both ran `mig make` for one table cannot be built after a clean merge, and no page prepares for it

## What I did

Two branches of one project, as a line 1.x and a line 2.x, or as two developers. Each changes the table `book` in `schema/` and runs `mig make --batch --no-llm`. Git merges without a conflict. Then `mig test`.

## What I expected, and why

`releases-and-branches.md`, "**Branches merge without ceremony**": "Git sees two new files and has nothing to resolve. The snippets run in name order. … There are no merge migrations to write." And two branches that release on their own and are merged later are the example of that page.

## What I saw

`mig make` names a snippet after its table: `20261231-0320-book` on one branch, `20261231-0321-book` on the other.

```text
$ mig test
migrations/20261231-0320-book.migql.yaml:2:12: error: The slug "book" is also used by 20261231-0321-book.migql.yaml. Slugs must be unique in a project, because snippets refer to each other by slug.
```

**Nothing released yet:** the developer renames one of the two files and its `migration:` line, and goes on.

**Both released, 1.1.0 on one branch and 2.0.0 on the other:** the rename alone is refused, with a message that names the way out: `if the change is intended add "changed: <reason>" to the snippet`. With that line the merged release is proven and recorded. I played it to its end on PostgreSQL 18: a database at 1.1.0 and one at 2.0.0 both went to the merged 2.1.0, each ran only the part it lacked, a second run found nothing to do, and both ended with the same columns.

So nothing breaks. What is wrong is the promise, and the way to the answer has three steps, each found by a failure: the error of the equal names, a rename that is refused, and a `changed:` that the page describes for another purpose.

`mig compile` accepts the renamed snippet without `changed:` with exit code 0, where `mig test` and `mig release` refuse it. A build that only compiles does not notice.

## How often

Every time two branches use `mig make` for the same table with names as they come. Tables that change often are the ones that change on both branches. In the tree of T7 it happened at the first merge: `book-2` on 1.x (released in 1.2.0) and `book-2` on 2.x (released in 2.0.0).

A name given to each snippet avoids it: `mig make <name> --single-snippet`. The page does not say that a team with branches should do this.

## What I think the cause is

The slug has to be unique, but `mig make` makes it from what the branch at hand has. Names that two branches will not choose alike, such as that of the first part, `book-add-column-isbn`, would keep the promise of the page. Otherwise a paragraph under "Branches merge without ceremony" would do: what the error looks like, the rename, and `changed:` when both are released.

## The scenario as data

```json
{ "project": "examples/bookshop", "branches": { "a": ["book.isbn", "release 1.1.0"], "b": ["book.subtitle", "release 2.0.0"] }, "then": ["merge a into b", "mig test"] }
```

**Met again on 8a5d3ab, 2027-01-02, in the year with Keycloak (T14):** at the first hotfix of the year, `user-device-2` on `main` and on the branch of the hotfix. `mig make` with a name of one's own avoids it.
