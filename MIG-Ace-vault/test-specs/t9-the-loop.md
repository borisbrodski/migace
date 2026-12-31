---
type: test-spec
status: open
---

# T9 The loop

Asked for by the owner on 31 December 2026: when the specs T1 to T8 are done, the tester goes on without an end, in rounds, with small deviations from the specs and with ideas of its own. This note says how a round goes, so that a week of it leaves findings that are true and a repository that can still be read.

## A round

1. **Pull and build.** `git pull --rebase`, the pinned versions, `npm ci`, `npm run build`, `npm run stage`, new images of the applications where a release changed. Write the commit into the note of the round.
2. **Read what changed:** `git log` since the round before, the journal notes of the coder, and [The next session](next-session.md), which the review writes again when it has something to say. A finding that the review marked `corrected` is played again first, from its scenario file, and gets a line "Tried again" with the commit and the result.
3. **The regression corpus.** Every scenario of the corpus (T8) whose finding is corrected is played in every round. A corrected finding that fails again is a finding of its own, with the word "again" in its title.
4. **The search** of T8, with the time that is left: first what the coder changed, then the pairs that are not covered, then what was never reached, then near what failed, then the walks.
5. **Something that no spec says.** In every round give a tenth of the time to an idea of your own: a setting nobody used, two features that were never played together, a page of the manual followed to the letter, the oldest and the newest PostgreSQL, a database of 2,000 tables, a clock that jumps, a disk that is slow, a release made on Windows line endings, an editor when the plugins exist. Write down the idea also when it found nothing.
6. **Close the round:** one note `test-findings/rounds/<date>-<number>.md` with what the round played (numbers, not a list), what it found, what it did not get to, and the state of the map of T8. Then the next round.

## Rules of the loop

- **A finding is checked before it is written:** played again from a fresh state, shrunk (T8), held against the pages and the decisions. If a rule of the vault says that MIG-Ace behaves as meant, it is no finding; if the rule seems wrong to you, that is a finding of another kind, and say so.
- **One finding for one cause.** When a new failure has the cause of a finding that is open, add a section to that finding with the new scenario; do not write a second file. When you cannot tell, write the new one and name the other.
- **Do not test again what is with the coder** (`status: in a spec`) until it is `corrected`, except through the regression corpus after the correction.
- **Commits:** one for each finding, one for the tools of a round, one for its note. Not one for every play. Push at the end of a round, or once an hour, whichever comes first.
- **The repository stays small:** logs, dumps, images and records of clients stay on your computer; a finding quotes the lines that matter. A scenario file and the script that plays it are what goes into `tests/field/`.
- **The computers stay yours:** nothing outside them is touched, nothing is published, no secret is written anywhere. A database, a namespace, a container that a round made is removed by the round, and a round begins by removing what a round before left when it was cut off.
- **When something of yours breaks** (the cluster, the disk, a tool), repair it and say so in the note of the round; do not write findings about MIG-Ace from a computer that is not well. A number that was measured while something else used the computer is marked so.
- **When you are not sure whether to go on with a line of search,** go on with the one that has found something before.

## What the owner reads

The notes of the rounds. So their first lines say, in words: how many scenarios, how many findings and of what weight, and the one thing of this round that the owner should know.
