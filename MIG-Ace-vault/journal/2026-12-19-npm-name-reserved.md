---
type: journal
date: 2026-12-19
milestones: [M9.1]
---

# The npm name `migace` is reserved

The task of [Reserving the public names](../engineering/reserving-names.md) is done for the npm package.

| | |
|---|---|
| Date | 19 December 2026 |
| Package | `migace`, version 0.0.1, from `tools/npm-placeholder/`: `README.md` and `package.json`, no code |
| The npm user that owns it | `boris.brodski` |
| `npm view migace version` | `0.0.1` |

## How it went

1. `npm view migace` answered with error 404: the name was free.
2. Nobody was logged in. The session started `npm login --auth-type=web`, which prints a link; the owner logged in in the browser. The session saw no password and no code.
3. `npm pack --dry-run` listed the two files, 640 B packed.
4. The publish needs a one-time code. npm asks for it only in a real terminal, so two tries of the session ended with `EOTP` and published nothing. The owner ran `npm publish --access public` in their own terminal.
5. A few minutes later `npm view migace version` answered `0.0.1`.

## What was noticed

- `npm view migace versions` lists two versions: `0.0.0-stage` and `0.0.1`. While npm was still processing the upload, `0.0.0-stage` was the newest; after that, `0.0.1` is. The session published nothing under that number. It looks like a mark of npm for an upload that is being processed, but that is a guess: the owner can see on the page of the package whether it stays.
- A session without a terminal cannot answer npm's question for the one-time code. For the release of 0.1.0 there is a way that keeps the code away from the session: a dialog on the owner's screen whose answer goes straight to npm, `npm publish --access public --otp="$(zenity --entry --hide-text --title='npm' --text='One-time code for npm publish')"`. The code is never printed, so the session does not see it. `zenity` is installed on the owner's computer. The owner said that publishing `langium-tools` with an agent shows such a dialog; that repository, which releases with `release-it`, does not record how, so this is the same idea and not a copy of it. It is not tried yet: the placeholder was already published when it came up.
- The scope `@openbrod` was created by the owner on the same day. The rename of the workspace packages to `@openbrod/migace-…` is a task of [M9.1](../specs/m9-1-npm-package.md) and is not done yet.
