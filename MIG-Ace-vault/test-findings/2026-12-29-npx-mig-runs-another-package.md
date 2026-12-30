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

## Tried again

Tried again on 2026-12-30, commit `7fc759e`, Node 22.22.2. The danger is still there, and the manual now warns about it:

- `npx mig --version` in a folder without an install **still downloads and runs a stranger's package** (`mig@0.1.3`, a MongoDB migration framework), which stops with "Could not load configuration".
- `npx migace --version` in a folder without an install fails with "could not determine executable to run" — safe, because no package of that name exists on npm.
- After `npm install --save-dev` of the staged package, `npx migace --version` prints `0.1.0-dev` — the command works under its own name.

The page `getting-started.md` now says: "Through `npx`, always write `migace`: npm has a package named `mig` of another author, and in a folder where MIG-Ace is not installed, `npx` with the short name would download that package and run it." No page still teaches `npx mig` without this warning. The finding is corrected: the manual teaches the safe form.
