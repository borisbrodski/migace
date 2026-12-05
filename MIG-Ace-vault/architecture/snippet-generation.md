---
type: architecture
status: mixed
---

# Snippet generation

MIG-Ace generates snippets for most simple schema changes. This is a main feature, not a convenience. **[decided]**

- `mig make` runs the same comparison as the proof loop and writes snippets for the differences. **[decided]**
- The snippet name is optional. With an LLM configured, the LLM chooses names and decides the number of snippets. **[decided]**
- Without an LLM, one snippet is written per table. The option `--single-snippet` writes one snippet, and the tool mentions this option whenever it writes several. **[decided]**
- For decisions it cannot make, such as the value of a new mandatory column for existing rows, the tool asks interactively. **[decided]**
- The tool never checks whether a table has rows. Production data is not visible at build time, so every table is assumed to have rows. **[decided]**
- In `--batch` mode, or when no console is attached, it does not ask. It writes a `todo` into the snippet and reports it clearly. **[decided]** This holds for every decision it has no information for, a rename candidate included; only a removal is accepted, with a note.
- While a `todo` is present, building the migration script fails. **[decided]**
- A possible rename (one column removed, a similar one added) is asked about, not guessed. **[decided]** Hints as options come later.
- A removal of a column or a table is confirmed in a terminal. `--batch` accepts it and prints a note. **[decided]**
- A generated snippet has test data entries; with an LLM they get realistic values, and every part a description for administrators. **[decided]** See [Answers after M5.4](../decisions/answers-after-m5-4.md) and [the decision on descriptions](../decisions/descriptions-for-administrators.md).
- A new index on a table that exists before the snippet is written as `create index concurrently`. The generator of SQL never adds the word itself; the zero-downtime check reports a plain `create index` on such a table. **[decided]**
