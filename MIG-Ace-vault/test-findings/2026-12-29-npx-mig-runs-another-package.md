---
type: finding
date: 2026-12-29
commit: b77c49f
spec: t5-odd-input
severity: misleads
status: corrected
---

# `npx mig` runs a stranger's package where MIG-Ace is not installed

## What I did

```sh
npx mig --version      # in a folder without a local install
```

## What I expected, and why

MIG-Ace, or an error that it is not installed. The manual uses `npx mig` throughout.

## What I saw

npm has a package `mig` of another author, a "MongoDB migration framework". `npx` downloads and runs it, and it stops with "Could not load configuration".

This happens in the wrong folder, or in a pipeline that forgot `npm ci`. It runs code that nobody chose.

## How often

Every time without a local install.

## What I think the cause is

The command and the package have different names. `npx --no-install mig`, or `npx migace` with a command of that name, would be safe.
