---
type: journal
date: 2026-12-29
milestones: [M7.23]
---

# M7.23 A push of the vault alone

What was built for [M7.23](../specs/m7-23-a-push-of-the-vault-alone.md).

## How it works

- **Two workflows, told apart by GitHub's own filter of paths.** The build has `paths-ignore: ['MIG-Ace-vault/**']`: GitHub starts it for a push unless every changed file of the push is in the vault. The new workflow `vault.yml` has `paths: ['MIG-Ace-vault/**']`. So no script of ours decides what a push changed, and one file outside the vault makes it a full run.
- **A push that changes the vault and something else runs both.** The tests of the vault then run twice, once in each; they take seconds.
- **The reduced run** is one job on Linux: `npm ci` and `npm run test:vault`.
- **The runs at night and by hand** are not pushes: the filter does not touch them.

## The tests that read the vault

`npm run test:vault` runs three things:

- `tools/vault/`, new: every link of a note leads to a file that exists, and the numbers of the questions stand once each and in order. The spec names these two checks as if they existed; they did not.
- `tools/criteria/`: the criteria of the done specs.
- `tools/website/two-views.test.ts`: the pages that the vault lists.

The full run still runs them, as a part of `npm run test:tools`.

**Findings of the new checks:** no broken link. The questions 107 and 108 stood in the wrong order; they are swapped. A link that starts with `/` is a page of the website and is not checked here.

## The result of the workflow, and the counts (AC-02)

- `node tools/workflow-result.mjs` lists a run of the vault alone with the others, marked "(the vault alone)". The list goes on to the newest full run that has finished.
- The branch is red when the newest finished run is red, or the newest finished full run. A green run of the vault says nothing about the product, so it does not hide a red full run before it.
- The last line names both: "…is green: 7777777, a run of the vault alone. The newest finished full run is green: bbbbbbb." A milestone is done by the full run.
- `node tools/test-counts.mjs take` already took a green run of the build workflow alone, and the check of the counts is a step of the build. A reduced run counts nothing and misses nothing.

## What only a real push shows

The filters are GitHub's. Whether a push of the vault alone starts `vault.yml` and not the build is seen with the first such push after this one; the status of the spec waits for it.

## Tests

`tools/vault/vault.test.ts`, `tools/vault/workflow.test.ts`, `tools/workflow-result/result.test.ts`. Deliberate breaks: `m7-23-vault.json`, seventeen, all noticed.
