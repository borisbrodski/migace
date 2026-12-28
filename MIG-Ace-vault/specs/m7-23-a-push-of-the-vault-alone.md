---
type: spec
status: open
---

# M7.23 A push of the vault alone

Decided by the owner on 28 December 2026. A task between two milestones.

In one night the review pushed seven changes of the vault, and each started the whole workflow on the three systems; the pushes of the coder waited behind them.

- **M7.23-AC-01** A push whose commits change nothing outside `MIG-Ace-vault/` runs, on Linux alone, the tests of `tools/` that read the vault (the check of the criteria, of the links, of the numbers of questions and whatever else reads it) and nothing more. Any other push runs everything, as today. One changed file outside the vault makes it a full run.
- **M7.23-AC-02** The rule "no step and no job leaves the workflow" holds for every push that can change what the product does. The file of the test counts and `node tools/workflow-result.mjs` know the reduced run: it is no red run and no missing count, and "the workflow of the last commit is green" for a milestone means a full run.
- **M7.23-AC-03** `CLAUDE.md` says it in one sentence.
