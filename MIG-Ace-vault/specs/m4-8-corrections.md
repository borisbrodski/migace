---
type: spec
status: open
milestone: M4.8
---

# M4.8 Corrections after the review of M4.4 to M4.7

## Goal

The one defect and the two weak points of the [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) are corrected. The spec is small on purpose. It comes before M5.1.

The spec grows when the owner answers questions 67, 68 and 72 to 74. Their criteria are added then, see the open points.

## Non-goals

- Triggers during a run. They wait for question 67.
- The order of an install. It waits for question 68.
- Any change to the choices of M4.7. They wait for questions 72 to 74.

## Builds on

- [M4.7 Data parts](m4-7-data-parts.md).
- [The review](../journal/2026-11-29-review-of-m4-4-to-m4-7.md).
- [Stable state and release](../engineering/stable-state-and-release.md), for the break series.

## Acceptance criteria

### The range of a portion

- **M4.8-AC-01** A part with `batch` whose statement contains the text `@migace_range@`, for example in a string, runs and changes the rows that the statement names. The text arrives in the rows as written. Today the part fails with a syntax error.
- **M4.8-AC-02** The script does not search the text of a statement for a marker. The statement of a batched part is given to the script in two pieces, the text before the range and the text after it, and the script joins them around the range of the portion.
- **M4.8-AC-03** The ledger and the log show the statement of a batched part as today: the statement as it runs without `batch`, without a range. The checksum of the part does not change. No line of the committed list of checksums changes.
- **M4.8-AC-04** The break series has a break for the join of the two pieces, and a test notices it.

### The break series

- **M4.8-AC-05** `tools/break-the-script.mjs` makes its breaks in a copy of the repository, not in the working tree. While the series runs, `git status` of the working tree shows nothing that the series did.
- **M4.8-AC-06** The series ends with a list of the breaks that no test noticed, and with an exit code that is not zero when the list is not empty. This holds as today.
- **M4.8-AC-07** [Stable state and release](../engineering/stable-state-and-release.md) no longer says that nothing may be committed during the series.

### One criterion per test

- **M4.8-AC-08** A test names the criterion that it proves. The tests of M4.6 that name a range ("M4.6-AC-24 to M4.6-AC-33", "37 to 40") name one criterion each, or the few that the one test proves, one by one.
- **M4.8-AC-09** A check in `tools/` lists every criterion of the specs with status done that no test names. It runs with `npm test`. Criteria that describe the process, the website or the journal are listed in the check by hand, each with a reason.

## Open points

**Answered on 4 December 2026**, see [Answers after M4.7](../decisions/answers-after-m4-7.md): 67, 72, 73, 74, and 68 for parts. Their criteria are still to be written into this spec. The list below is the state before the answers.

These wait for the owner. The recommendation of the review is in the [journal](../journal/2026-11-29-review-of-m4-4-to-m4-7.md).

- **Question 67.** With way (b): a data part switches the triggers of the user off for its table inside its own transaction.
- **Question 68.** With the recommendation: an install runs the files of `schema/` in the order they were written, objects included.
- **Questions 72 to 74.** With the recommendation nothing changes in the code. The status of M4.7 changes from draft to done.
