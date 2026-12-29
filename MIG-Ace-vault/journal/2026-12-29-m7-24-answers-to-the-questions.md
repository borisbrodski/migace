---
type: journal
date: 2026-12-29
milestones: [M7.24]
---

# M7.24 Answers to the questions 158 to 167

What was built for [M7.24](../specs/m7-24-answers-to-the-questions-158-to-167.md), part by part. Part four came first, out of the order that the review set: the workflow was red by the test that it cures.

## Part four: limits of time in the workflow (AC-18 to AC-20)

### Why first

The run of `4ef3515`, the repair of M7.26, was green in every job but one: the start of the extension on macOS took 6.4 seconds, above the 4 seconds that the test allowed there. A second try of the job failed the same way. A third try would have been luck, and the owner's answer to question 160 was already the cure.

### What was built

- **`tools/testing/time.ts`** has the two kinds of time in a test. `holdsTheLimit(what, took, limit)` is for a limit that a criterion gives for the computer of a user: it prints `MEASURED <what>: <took> ms (the limit for a computer of a developer is … ms; the ceiling of this test is … ms)` and fails at three times the limit. `happensWithin(what, took, within)` is for something that must happen within a time: the time is what is tested, and it has no factor.
- **The limits of criteria that go through `holdsTheLimit`:** the start of the extension (2 s; the ceiling is 6 s, and 12 s on macOS), a finding after typing in a snippet of 200 lines (0.5 s; this one the spec does not name, it is the same kind), an edit on a schema of 200 tables (1 s), and `mig --version` and `mig compile` of the installed package (0.5 s and 2 s, on Linux as before).
- **Twenty-three other comparisons** in the tests on a server, of the language server, of the thread of the databases and of the break series go through `happensWithin`, with a sentence that says what must happen.
- **The check (AC-19)** is in `tools/testing/time.test.ts`. It was first a list of names of variables that hold a time (`took`, `elapsed`). The tests had a time under eleven other names (`longest`, `slowest`, `starting`, `gaveUpAfter`), so the check is turned around: every upper bound in a test counts as one of a time unless it is plainly about something else, a length, a place in a text, a size, a line, a state. A new comparison of a time is found whatever its variable is called. A lower bound ("not before 4.5 seconds") is left alone: a slow computer cannot make it fail.
- **`node tools/workflow-result.mjs --measured`** prints what the tests of the newest finished full run measured, job by job.
- **The coding rules** have the rule in two sentences.

### What the workflow measured before

From the run of `4ef3515`: the start of the extension took 0.8 s on Linux, 1.2 s on Windows and 6.4 s on macOS. An edit on 200 tables took 0.4 to 0.7 s on macOS.

### Tests

`tools/testing/time.test.ts`, `tools/workflow-result/result.test.ts`. Deliberate breaks: `m7-24-times.json`, thirteen, all noticed. The tests that changed ran here: the tests in VS Code, the acceptance tests, and the five files of the server stage as a dry run on PostgreSQL 14.
