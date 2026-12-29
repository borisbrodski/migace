---
type: journal
date: 2026-12-29
milestones: [M7.25]
---

# M7.25 The first test round, and keywords in native SQL

What was built for [M7.25](../specs/m7-25-the-first-test-round-and-keywords.md), criterion by criterion, in the order that the review set.

## AC-05 `npx mig` runs a stranger's package

- **The package has its command under two names,** `migace` and `mig` (`tools/package/package.mjs`). Through `npx`, only `migace` is safe: it is the name of the package, so `npx` can take it from nowhere else.
- **Fifteen places wrote `npx mig`:** three pages of the website, the README of the repository and of the package, the plain Java sample with its script, the tests of the package and `CLAUDE.md`. All write `npx migace` now. No message of the command named `npx`.
- **The page "Getting started" says why,** without writing the form itself.
- **The test** is `tools/commands/npx.test.ts`: it reads every text file of the repository outside the vault and fails for `npx`, with or without options, followed by `mig` as a whole word. The vault is left out, because it records what was found.
- **The test of the installed package** runs the command as `npx --no-install migace`, and one test asks for both names in `node_modules/.bin`. It ran here with the network: 22 passed.
- A sample or a pipeline that calls the command in a list of arguments, such as `['npx', 'mig']`, is not seen by the test. None exists.
- Deliberate breaks: `m7-25-npx.json`, three, all noticed. The break of the manifest of the package was seen red before the code, and has no entry: the tests of `tools/package` do not run in the copy of a series.
