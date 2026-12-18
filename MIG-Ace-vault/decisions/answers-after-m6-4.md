---
type: decision
status: decided
date: 2026-12-18
---

# Answers after M6.4

## Context

The [review of 18 December](../journal/2026-12-18-review-of-m5-5-to-m6-4.md) asked question 90: `mig make` repeats the whole text for administrators in every generated part.

## Decision

Decided by the project owner on 18 December 2026:

- The `doc` that `mig make` writes is **short by default**.
- It is **customizable**. The choice can be checked in with the project, or made by one user for all their projects, as `git config` and `git config --global` do.
- Flexible configuration as a whole is to be discussed with the owner; nothing more is decided yet.

## Releases

Decided by the project owner on 18 December 2026:

- MIG-Ace must know which parts were released with which checksums. `mig release <version>` writes this into a file, in YAML. It runs in the release process of a project, for example in its release pipeline.
- Release branches that are never merged back come later: MIG-Ace could search the git history for the patterns of release branches. So `mig release` works with the release files in the tree (question 87, way b). A snippet that an older release in the tree shipped and that is gone still fails; a hotfix that was never merged is not found yet.
- "Short" in the answer to 90 means a general description of a few words, such as `Adds the column customer.phone`.

## Working assumptions of the review

**[direction]**, specified in [M6.5](../specs/m6-5-corrections.md):

- The setting is provisionally `make.doc`, with `short` (the sentence of the change) and `full` (the sentence and the text for administrators of the construct, as today). It is a machine setting, so it may stand in `migace.yaml` as the default of the team, and in the local file, the user file, a variable or an option for one user.
- With `short`, the migration script adds the text for administrators of the construct to the comment of the part, after the `doc`, so the administrator loses nothing. A `doc` that an author or an LLM wrote stands as written.

## Rejected alternatives

| Rejected | Instead |
|---|---|
| The whole text of the construct in every generated part, always | Short by default, with a setting |
