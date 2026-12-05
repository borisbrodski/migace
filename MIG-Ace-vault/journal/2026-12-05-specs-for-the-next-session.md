---
type: journal
date: 2026-12-05
milestones: [M5.5, M5.6, M6.1, M6.2, M6.3]
---

# The specs for the next session

After the [review of M4.8 to M5.4](2026-12-05-review-of-m4-8-to-m5-4.md) the project owner decided on descriptions for administrators and answered questions 82 and 83. Five specs are ready. No open question blocks them.

## Order of work

| Spec | Content | Criteria |
|---|---|---|
| [M5.5](../specs/m5-5-corrections.md) | The findings of the review: a native part cannot touch views, functions, procedures or triggers, `cascade` is refused, switching a trigger off and on stays allowed; materialized views in the model; the proof names what it does not compare; `table … has rows` without XML; `cli/` in the mutation runs | 16 |
| [M5.6](../specs/m5-6-descriptions-in-the-script.md) | `doc` of a part; the descriptions of snippets and parts as comments in the script, script format 1 kept; the description in the notice of a failed part; a text for administrators in every construct | 15 |
| [M6.1](../specs/m6-1-mig-make.md) | `mig make` without an LLM: parts for every kind of difference, actions where they exist, native parts where MigQL cannot say it, renames asked, removals confirmed, `todo` wherever there is no information, one snippet per table, descriptions, test data entries, the check after writing | 38 |
| [M6.2](../specs/m6-2-llm-names.md) | The LLM groups and names snippets and parts and writes their descriptions for administrators | 16 |
| [M6.3](../specs/m6-3-llm-test-data.md) | Realistic values for the test data entries; one context for every question to the LLM: the whole schema with comments, up to `llm.context-length` | 18 |

## Decisions behind them

- [Snippets and parts carry a description, and the script shows it](../decisions/descriptions-for-administrators.md)
- [Answers after M5.4](../decisions/answers-after-m5-4.md): realistic test data with an LLM; renames asked, hints later; removals confirmed in a terminal and accepted with a note by `--batch`; a `todo` wherever `mig make` has no information.

## Worth knowing before M6.1

- The comparison of `core/` finds renames only by labels and by names that differ in case. The rename candidates of M6.1 are a separate, wider rule: same table, same type, same nullability.
- The page Generated snippets of the website describes `mig make` as if it were built. Where the tool differs, the journal lists it, as for the earlier milestones.
- `npm run test:llm` needs the local model of the owner, as in M5.4.
