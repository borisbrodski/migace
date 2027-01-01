---
type: spec
status: open
milestone: M8.8
---

# M8.8 The editor after its first day with the tester

From the tester's T13 of 1 January 2027: a day of work in VS Code, branches and several projects, every quick fix judged by `mig test`, and 44,697 unfinished texts on the checks of MigQL; see the [journal](../journal/2027-01-01-the-sixth-batch-sorted.md). It belongs in front of the other editors: each of them gets the same language server.

## Builds on

[M8.2](m8-2-names-from-the-state-of-a-part.md), [M8.5](m8-5-the-editor-after-the-answers.md), [M8.7](m8-7-branches-and-several-projects.md).

## Criteria

- **M8.8-AC-01 Names behind a rename in a project with rolling upgrades.** The editor says "this part fails in the database of the editor: invalid transaction termination" at a `column-rename`, and checks no name behind it, in that snippet and in every later one ([finding](../test-findings/2027-01-01-no-names-behind-a-rename-in-a-rolling-project.md)). The rename in two phases commits after each portion of its copy, and the editor runs a part in a transaction that it takes back. For its names the editor compiles a part in the form that leaves the same tables and columns and commits nothing: the plain rename, which `stopped` of the plan has, and a part with `batch` without its portions. A test holds that the editor never reports a failure which only its own transaction causes, for every construct, with `ha.enabled` and without. First of this spec: one rename switches the names off for a whole project.
- **M8.8-AC-02 A text that is not finished.** While somebody types, findings speak of "undefined" or show an exception of the program ([finding](../test-findings/2027-01-01-unfinished-text-gets-findings-about-undefined.md)). A check of a part, a parameter or a bound without a name is left out, because the parser has said it already; the four checks that throw are repaired; and the work on one document is guarded, so that a document at which a check throws does not end the language server for the others, and says so in one finding at its first line. The tester's tool of unfinished texts becomes a test of the slow stage: every prefix of every snippet of the bookshop and of the expected files of the constructs, with the two rules that no finding has the word "undefined" and no check throws.
- **M8.8-AC-03 A checkout that nobody reports.** After a checkout that the editor does not report, the findings of the branch before stay ([finding](../test-findings/2027-01-01-a-checkout-that-is-not-reported-leaves-old-findings.md)). When a file is opened or saved, and when the editor asks about a file after a pause, the language server looks whether the files of the project still have the times and sizes of the state that it keeps, and builds again where not. This is M8.7-AC-02 for the case in which no notice comes; the play with two windows on one project belongs to it: the states of `.migace/state/` are written so that two servers never read half a file.
- **M8.8-AC-04 Quick fixes write what can be read.** The quick fix for a check writes YAML that cannot be read where the condition has a colon, a `#` or begins with a quote ([finding](../test-findings/2027-01-01-quick-fix-of-a-check-writes-broken-yaml.md)). Every quick fix writes a value through the writer of `mig make`, which chooses a literal block where YAML needs one (M7.41-AC-13 is the same function). "Move the part to the phase finish" offers to move the parts behind it too where they would otherwise stand in `start` behind a part of `finish` (M7.34-AC-08). The tester's play, every quick fix applied and then `mig test`, becomes a test: what a quick fix writes is read again and does what its title says.
