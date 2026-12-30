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

## Tried again

Tried again on 2026-12-30, commit `7fc759e`, Node 22.22.2. The page `generated-snippets.md` now has a section "Every kind of `todo`" with a table of nine kinds, each with what `mig make` met and what to do. The rename case is there:

| The `todo` starts with | What to do |
|---|---|
| `Decide whether the table …` | Keep the part if it is a rename. If it is not, replace the part with a `create table` and a `drop table`, and delete the `todo` line. |
| `Decide whether …` | Keep the `column-rename` if it is a rename. If it is not, write `add column` and `drop column` in its place, and delete the `todo` line. |

I counted the `TODO.*` kinds in the source (`cli/src/make/parts.ts` and the `TODO` object): nine (`columnRename`, `computed`, `domain`, `labels`, `noParts`, `removal`, `tableRename`, `type`, `value`), and the table has nine rows. They match. The finding is corrected: the manual explains every `todo` that `mig make` wrote for me so far.
