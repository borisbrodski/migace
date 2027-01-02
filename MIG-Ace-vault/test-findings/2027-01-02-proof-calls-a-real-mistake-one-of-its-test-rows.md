---
type: finding
date: 2027-01-02
commit: f46bae9 (product as of c6eb588)
spec: T14 (a year with Keycloak)
severity: misleads
status: corrected
---

# The proof stops at a real mistake and says "it is about a test row, not about the rows of an installation"

## What I did

Twice in a year with Keycloak on MIG-Ace, in a project with rolling upgrades, a part of mine was wrong, and `mig test` found it in the walk.

**1. A column that is not there any more.** After the merge of a hotfix a part reads `agent`, which an earlier snippet had renamed.

**2. A fill that makes rows equal.** `update user_device set user_agent = 'unknown' where user_agent is null`, and `(user_id, user_agent)` is unique. A person with two devices without an agent has two equal rows then.

Both stop every customer who has such a database.

## What I saw

```text
✗ 20270102-0411-device-tidy, part user-device-fill-user-agent failed in the walk from the release 26.10.0
  update user_device set user_agent = 'unknown' where user_agent is null
  ERROR: duplicate key value violates unique constraint "user_device_once"
  This proof wrote test rows into user_device, and the statement failed at a row of them: it is about a test row, not about the rows of an installation.
    …
  20270102-0411-device-tidy, part user-device-fill-user-agent is where the database noticed it, not what caused it. Look at the values of these rows first.
```

The same words below `ERROR: column later.agent does not exist`, where no row has anything to do with it, and below a plain typing mistake, `column "rack" does not exist`.

Who believes it changes the test row, until the proof is green, and ships the mistake. In the second case that is one line: `row: { user_id: 'other' }`.

## What I expected, and why

*The proof loop*: a red proof is a failure that a customer would have. The sentence is right where a part adds a rule and a made-up value breaks it, for which it was written. MIG-Ace cannot know which of both it is, so it should not say "not".

## How often

Each time that a statement fails in a walk and names a table into which the proof wrote rows, whatever the error is. Without rolling upgrades the sentence does not come.

## What I think the cause is

`testRowsBehind` in `cli/src/test-rows-behind.ts` looks only whether the statement or the message names such a table. The class of the error says more: an unknown name or type (`42…`) is never about a row. For a violated rule (`23…`) and a value that does not fit (`22…`) a sentence that leaves it open would do: "The proof wrote the rows below. If an installation can have such rows, the part is wrong; if not, change the values of the test row."

## The scenario as data

`MIG= RUNNER= node tests/field/make/it-is-about-a-test-row.mjs`: three mistakes, each in both kinds of project, and what a server with ordinary rows says to each.

**Played again on 1e43668, 2027-01-02 (product as of 78c639a):** it reaches further now. The sentence comes in a project without rolling upgrades too, where it was not before: below `column "rack" does not exist`, a typing mistake, and below a cast that stops at a real `A-12` as at the made-up value. For a unique rule the new words name both ways out, which is the form that the other errors need as well.

**Met again on 1e43668, 2027-01-02,** with a check that the older version may break (`tests/field/ground/releases2.sh`, release 1.4.0). Here the two explanations of one failure say the opposite of each other, four lines apart:

```text
ERROR: check constraint "ck_order_item_price" of relation "order_item" is violated by some row
This proof wrote test rows into order_item, and the statement failed at a row of them: it is about a test row, not about the rows of an installation.
…
The release 1.3.0 allows that, and the check ck_order_item_price refuses it. Such rows are there at an installation when the phase finish begins.
```

The second is right, and it names the repair. Where it is there, the first has to go.

**Tried again on 7bdb998e, 2027-01-02:** right. Below an unknown name nothing is said of test rows any more; below a cast and a unique rule the words name both possibilities and what to do in each. The two explanations of one failure no longer contradict each other.
