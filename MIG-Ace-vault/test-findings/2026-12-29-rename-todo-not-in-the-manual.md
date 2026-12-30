---
type: finding
date: 2026-12-29
commit: b77c49f
spec: t5-odd-input
severity: rough
status: corrected
---

# The manual does not say how to answer the `todo` of a rename

## What I did

Renamed a column in the entity, then ran `mig make` without a terminal.

## What I saw

The snippet has the right `column-rename` and a `todo` that asks whether it is a rename. `generated-snippets.md` explains only the `todo` for a value: "Replace the `?`, delete the `todo` line". Here there is no `?`. The answer is to delete the `todo` line and keep the action, and I had to guess that.

## How often

Every time without a terminal.
