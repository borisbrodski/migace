---
type: decision
status: decided
date: 2026-12-05
---

# Answers after M5.4

## Context

The specs [M6.1](../specs/m6-1-mig-make.md) and [M6.2](../specs/m6-2-llm-names.md) asked the project owner two questions, 82 and 83. The owner answered them on 5 December 2026. The same day the owner decided that snippets and parts carry descriptions for administrators, see [the decision](descriptions-for-administrators.md).

## Decisions

| Topic | Decision |
|---|---|
| 82 Test data in a generated snippet | `mig make` writes test data entries. With an LLM configured, the LLM gives them realistic values. The LLM gets the whole schema with its comments, and more where it fits, up to the length of context that is configured, so that it understands what the tables are for. |
| 83 Renames | `mig make` needs a detection of renames. Hints for renames given as options, or an interview that goes through the candidates, may come later. |
| 83 Removals | A removal is nothing special: development works on test data, and snippets are reviewed. In a terminal, `mig make` asks to confirm a removal of data. `--batch` accepts everything and prints a note that says what was removed without confirmation. |

### What follows

- **82.** The spec [M6.3](../specs/m6-3-llm-test-data.md) gives the entries their values. Without an LLM, the entries of M6.1 stay without values.
- **82.** "More where it fits" is, as **[direction]**: the descriptions of the snippets that are being written, and of the snippets that touched the same tables. The context is built in one place and used by every question to the LLM: rows of a baseline (M5.4), names and descriptions (M6.2), and test data (M6.3). Never a row of a database, never a value that an author gave.
- **82.** The length of context is a machine setting, provisionally `llm.context-length`, in tokens.
- **83.** M6.1 keeps its detection of candidates and its question for each. With `--batch`, a rename candidate becomes a `todo`: accepting it either way would guess, and the build fails until someone decides. **[decided]** by the owner on 5 December: wherever `mig make` has no information, it writes a `todo`. Hints as options are listed in [After the prototype](../after-the-prototype.md).
- **83.** A removal that is not confirmed in the terminal is written as a `todo`, so that the snippets and `schema/` cannot silently disagree.

## Rejected alternatives

| Rejected | Instead |
|---|---|
| The LLM sees only the table that it writes rows for | The whole schema with comments, up to the length of context |
| A removal is written without a question also in a terminal | Confirmed in a terminal; accepted with a note by `--batch` |
