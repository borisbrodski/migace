---
type: finding
date: 2026-12-29
commit: b77c49f
spec: t5-odd-input
severity: misleads
status: in a spec
---

# "Getting started" leaves out steps that the tool then asks for

## What I did

Followed the page to the letter in a new folder, with the packages of `npm run stage`.

## What I expected, and why

To reach the end of the page without another page.

## What I saw

1. `mig make` refuses because there is no `migace.yaml`. The page shows the file in the tree and does not say that you create it.
2. `mig make` refuses again because there is no baseline. The word is not on the page.
3. "The next build regenerates `schema/101-generated.sql`": the Gradle plugin does not do that. The sample has a task of its own for it.
4. The Java call stops on an empty database and asks for `installIfEmpty()`. The page says that the call applies what is missing.

Each message of the tool names the way out. Only the page needs the change.

## How often

Every time.
