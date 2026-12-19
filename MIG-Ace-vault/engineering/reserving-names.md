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
| `migace` | npm package | reserved on 19 December 2026 with version 0.0.1, owned by the npm user `boris.brodski`; see the [journal](../journal/2026-12-19-npm-name-reserved.md) |
| `@openbrod` | npm organisation (scope) | created by the owner on 19 December 2026 |
| `@migace` | npm organisation (scope) | not available: the name is taken as a user or an organisation on npm |

## The npm package `migace`

The placeholder is in `tools/npm-placeholder/`: version 0.0.1, a README, no code.

1. Check that the name is still free: `npm view migace` must answer with error 404. If it does not, stop and tell the owner.
2. Check who is logged in: `npm whoami`. If nobody is, ask the owner to run `npm login` in their own terminal. The session never types, reads or stores a password, a token or a one-time code, and never reads `~/.npmrc`.
3. Show the owner what will be published: `npm pack --dry-run` in `tools/npm-placeholder/`. It must list two files, `README.md` and `package.json`.
4. Publish, after the owner said yes to this step in the session: `npm publish --access public` in `tools/npm-placeholder/`. If npm asks for a one-time code, the owner types it.
5. Check: `npm view migace version` answers `0.0.1`.
6. Write a journal note: the date, the npm user that owns the package, and the answer of step 5.

Publishing cannot be undone after 72 hours, and a version number can never be used again. That is why the placeholder is 0.0.1 and the first real version is 0.1.0.

## The npm scope `@openbrod`

The owner created the organisation `openbrod` on npm. It matches the Maven namespace `org.openbrod` and can hold the other projects of the owner too. The name `migace` was not available as an organisation, so somebody holds it as a user or an organisation; no package is published under it.

What follows for the repository, as a task of [M9.1](../specs/m9-1-npm-package.md):

- The packages of the workspace are renamed from `@migace/…` to `@openbrod/migace-…`: `@openbrod/migace-core`, `@openbrod/migace-migql`, `@openbrod/migace-postgresql`, `@openbrod/migace-cli`. They are still never published. No name with the scope `@migace` stays in the repository, because a stranger could publish under that scope.
- The package that users install stays the unscoped `migace`. Because another account has the name `migace`, the placeholder is published soon.

## The npm account

The account will publish what other people install. It has two-factor authentication switched on, for login and for publishing.
