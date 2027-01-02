---
type: finding
date: 2027-01-01
commit: cfd59a1 (product as of 417b7e4)
spec: T14, Mastodon 4.0.15
severity: misleads
status: in a spec
---

# `insert` with `rows` takes no `current_timestamp`, and the message sends to a form that does not exist there

## What I did

T14, Mastodon 4.0 brings three roles with the release, each with the time at which it was made. [Statements](https://migace.openbrod.org/docs/statements/) shows "Several rows at once":

```yaml
  - three-roles:
      insert:
        into: user_roles
        rows:
          - { name: 'Admin', position: 100, created_at: current_timestamp }
```

## What I expected, and why

Three rows. `current_timestamp` is a value of MigQL, and the form for one row, `values:`, takes it.

## What I saw

```text
error: A flow map holds only literals, names and table.column. Write the values in the block form, one line per column.
```

I did that:

```yaml
        rows:
          - name: 'Admin'
            position: 100
            created_at: current_timestamp
```

```text
error: Expected "{", but found "name".
error: Unknown key "position". Allowed here: .
```

So `rows` has no block form, and the advice leads into the next error, whose list of allowed keys is empty. The way is one part for each row, with `insert into … values (…)`; `values (…), (…)` in SQL is refused too, `Unexpected ","`.

Close to it: `now()` is an unknown function, and the message lists twelve others and a page. That it is called `current_timestamp` here stands on that page, and would fit into the message.

## How often

Every time. Rows that come with a release have a `created_at` in every Rails, Laravel or Spring Data project.

## What I think the cause is

The message is written for `values:` and is used for `rows:` as well. Either `rows` learns the block form, or the message says what goes.

## The scenario as data

The two snippets above, on a table `user_roles (id, name, position, created_at)`.
