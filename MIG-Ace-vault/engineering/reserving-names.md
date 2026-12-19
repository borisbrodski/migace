---
type: engineering
status: decided
---

# Reserving the public names

A task for the implementation session, on the owner's computer. Decided by the owner on 19 December 2026, see [Answers after M7.5](../decisions/answers-after-m7-5.md). Do it once, before [M9.1](../specs/m9-1-npm-package.md) is finished, and write the result into the journal.

## What to reserve

| Name | Where | State |
|---|---|---|
| `org.openbrod` | Maven Central namespace | belongs to the owner; nothing to do |
| `migace` | npm package | to reserve, with the placeholder package |
| `@migace` | npm organisation (scope) | to reserve on npmjs.com, by the owner |

## The npm package `migace`

The placeholder is in `tools/npm-placeholder/`: version 0.0.1, a README, no code.

1. Check that the name is still free: `npm view migace` must answer with error 404. If it does not, stop and tell the owner.
2. Check who is logged in: `npm whoami`. If nobody is, ask the owner to run `npm login` in their own terminal. The session never types, reads or stores a password, a token or a one-time code, and never reads `~/.npmrc`.
3. Show the owner what will be published: `npm pack --dry-run` in `tools/npm-placeholder/`. It must list two files, `README.md` and `package.json`.
4. Publish, after the owner said yes to this step in the session: `npm publish --access public` in `tools/npm-placeholder/`. If npm asks for a one-time code, the owner types it.
5. Check: `npm view migace version` answers `0.0.1`.
6. Write a journal note: the date, the npm user that owns the package, and the answer of step 5.

Publishing cannot be undone after 72 hours, and a version number can never be used again. That is why the placeholder is 0.0.1 and the first real version is 0.1.0.

## The npm organisation `@migace`

The packages of the workspace are named `@migace/core`, `@migace/cli` and so on. They are never published. If a stranger owned the scope, they could publish packages with these names. The owner creates the organisation `migace` on npmjs.com ("Add Organization", free for public packages). The session cannot do this; it reminds the owner and notes in the journal when it is done.

## The npm account

The account will publish what other people install. It has two-factor authentication switched on, for login and for publishing.
