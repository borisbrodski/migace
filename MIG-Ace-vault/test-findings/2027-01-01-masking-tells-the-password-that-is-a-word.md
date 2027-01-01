---
type: finding
date: 2027-01-01
commit: 23414e6
spec: T12
severity: rough
status: in a spec
---

# A password that is a word of the message is replaced in the message, which hides the name of the database and tells the password

## What I did

A database `bookshop`, a user `bookshop` and the password `bookshop`, as many a test installation has them, and `migace-runner migrate` on the empty database. Then the same with a password of one letter.

## What I expected, and why

The message of an empty database with the name of the database. The name matters there: the message is about a run that went to a wrong database.

## What I saw

```text
ERROR: The schema public of the database *** is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. …
```

The line above it has the address with `/bookshop` and "as the user bookshop" in clear. So the message loses the one name that it is about, and whoever reads the log knows that the password is the name of the database.

With the password `o`: `The schema public ***f the database b******kstall is empty: it has n*** ledger ***f MIG-Ace`.

## How often

Always, for a password that occurs in the text. Only errors that come from the server are changed so; `status` and the runner's own lines are not.

## What I think the cause is

Every occurrence of the password in an error of the driver is replaced, to keep a password out of the log. That is right for a real one. For a password that is the name of the user, of the database or a few letters, the replacement says more than it hides.

## The scenario as data

`create role bookshop login password 'bookshop'; create database bookshop owner bookshop;`, then `MIGACE_PASSWORD=bookshop migace-runner migrate --yes --url jdbc:postgresql://…/bookshop --user bookshop <script>`.
