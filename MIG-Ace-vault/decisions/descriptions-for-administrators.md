---
type: decision
status: decided
date: 2026-12-05
---

# Snippets and parts carry a description, and the script shows it

## Context

The database administrator who runs the migration script on production sees statements, not intentions. When a part fails, or takes a lock for a long time, the administrator must judge quickly what the part was meant to do and what is at risk. The framework that MIG-Ace replaces wrote the description of every snippet and every part into the script as a comment, and administrators relied on it.

## Decision

Decided by the project owner on 5 December 2026:

- **Every snippet and every part can have a description**, the key `doc`. It already existed for the snippet; the part gets it too.
- **The migration script shows each description as an SQL comment**, at the snippet and at the part, so that an administrator who reads the script, or looks for a failed part in it, finds it there.
- **`mig make` writes the descriptions.** With an LLM configured, the LLM writes them, and its question says for whom: administrators who run the script on production.

## Working assumptions of the review

**[direction]**, specified in [M5.6](../specs/m5-6-descriptions-in-the-script.md):

- A description does not count for the checksum, like the name of a part. A description of a released part may be improved without the key `changed`.
- A description may have several lines.
- The notice of a failed part repeats its description, so it reaches the log as well.
- Without an LLM, `mig make` writes a plain description from the facts of the construct: what it changes, which lock it takes, whether it rewrites the table, what a failure leaves behind. The same facts go into the question to the LLM. They live in the `construct.md` of each construct and action, next to the text of the editor.
- A part without a description is allowed.

## Rejected alternatives

| Rejected | Instead |
|---|---|
| Descriptions only in the snippet files | In the script, where the administrator looks |
