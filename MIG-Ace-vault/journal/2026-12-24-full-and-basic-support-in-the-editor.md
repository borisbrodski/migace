---
type: journal
date: 2026-12-24
milestones: [M8.2]
---

# Full and basic support in the editor

What the owner asked on 24 December, after [M8.2](../specs/m8-2-names-from-the-state-of-a-part.md) was built, and what was built for it. The decisions are in [Answers after M7.5](../decisions/answers-after-m7-5.md), fifth round. There is no spec for this; the words of the owner are the reference.

## What the owner asked

1. While the state is built, the language server answers the basic requests, such as syntax errors and the completion of keywords.
2. The author sees whether a snippet has full or basic support, "using for example dynamic syntax highlighting of specific keywords or grey out text, if editor supports it. Look, how other LS do that."
3. "What I don't want is full CPU load on file open. Suppose someone opens 10 or more files looking for some snippet. They should open like regular file. Can we start building the state on the first edit e.g.? [...] Like start after 5 sec looking or first edit?"
4. One state for all snippets, built on demand and shared; and an edit in the middle that breaks a later snippet is reported there, also in a file that is not open, as the Java language server does. This part is not built yet when this note is written; see the end.

## How other language servers do it

Looked up on 24 December 2026.

- **The protocol has no message for a file that is looked at.** "Opened" means that the editor holds the text.
- **rust-analyzer, the Java support of Red Hat, TypeScript** load the whole project at the start in the background and show progress. rust-analyzer has a notification of its own for the state of the server, and the Java support names two modes, "lightweight" and "standard", in the status bar.
- **clangd** builds every file that is opened, the file of the newest request first, and shows the code that it does not analyse dimmed, with a notification of its own and a decoration of its extension.
- **Colours that come later.** In all of them the text has the plain colours of the grammar first, and the colours of the analysis when it is ready: the semantic tokens of the protocol, which an editor asks for only for an editor that is shown.
- **Standard forms.** Semantic tokens, a finding with the tag "unnecessary" (shown grey), and the progress of work are parts of the protocol itself. VS Code, IntelliJ IDEA and Eclipse show them without code in the editor.

## What is built

- **Basic answers while a state is built** held already; the tests now ask for them. The numbers are in the [journal of M8.2](2026-12-24-m8-2-names-from-the-state-of-a-part.md#afterwards-basic-answers-while-the-state-is-built).
- **Opening costs nothing.** The names of a snippet start with its first edit, or when the author has looked at it for five seconds. A file that is open and not started is told `waiting`; the status bar of VS Code says "basic support".
- **Which file is looked at.** The language server reads every message of the editor before it handles it (`messageStrategy` of the connection library). A request that names one text document is a question about that file; the file of the last question is the one that is looked at. A notification, such as an edit, is no question.
- **Colours.** A table is a `class` and a column a `property` of the semantic tokens, where the names before or behind its part have it. For that `statesOfParts` gives the names behind the last part too.
- **Grey.** A part that the run did not reach, and a snippet whose names are not checked at all, get a hint with the tag "unnecessary".
- **Progress.** While the first state of a file is built: "MIG-Ace: reading the names of the schema".

## Measured

With a real `mig ls` on this computer, on the bookshop:

| What | Result |
|---|---|
| Ten snippets opened in a row, each with the questions of an editor | nothing built, no folder `.migace/state`; the slowest open with its first answers 108 to 163 ms |
| The names of the last one, at which the author stays | started 4.8 s after the last pause of 0.2 s, which is the five seconds |
| An edit on 200 tables, with the state in memory | checked names after 0.37 to 0.43 s, as before |

In a real VS Code 1.151 on Linux:

| What | Result |
|---|---|
| A snippet that is only opened and shown | its names came 5.4 s after it was opened, in two runs |
| The first edit of a snippet that waits | the error at the wrong table after 0.9 s |
| A snippet that was opened and passed by | still "basic support" and without colours when the author comes back |

So the questions that VS Code asks by itself for a file that it shows are enough as the sign of a look; nothing was added to the extension for it.

## Choices of the session

- **Names that are switched off are not grey.** The owner chose "a part that stays unchecked for a lasting reason is grey", and the words of the session at that moment counted the switched-off names among the reasons. Built otherwise: with `editor.schema-state: off`, or after a limit, the text stays as it is, the status bar says "names are off", and the server says it once. A whole project in grey for a setting that the author chose would be hard to read. For the owner to confirm.
- **A snippet that the baseline has run is grey as a whole** when the author stays at it: its names are not checked at all, which is basic support for good.
- **What a part creates has a colour** from the names behind the part. A part that failed has the names before it only, so the name that it would create stays plain.
- **Native SQL has no colours.** Its text is one token for the grammar. Its names are checked all the same.
- **The five seconds are not a setting.** A number in the code, `look` of `showNames`.
- **The pause at the start of M8.2 is gone.** A snippet that is open when the server starts waits for an edit or a look like every other.

## Mistakes on the way

- **An edit before the names listened was lost.** A command loads its parts after the start, so the listener for edits came after the first edit of a fast author, and of every test with a real process. The server now keeps the edited files and the last question from its start, and tells a listener that comes late.
- **A test that waits for ever is a slow break.** A deliberate break that keeps the names from starting made every test of the file wait 120 seconds, one after the other. The helper that waits gives up after half a minute now, and the breaks of that file stop at the first failure.
- **Three tests of the session were wrong, not the code:** two snippets that did not exist on the disk, a table that the bookshop has already, and in VS Code a snippet with a wrong table that stood before the edited one, so the state of the edited one could not be built.
- **VS Code keeps a document for a while after its tab is closed.** A test that deletes a file and writes it again gets an edit of the old document, not a new one. The two tests of the names in VS Code use files of their own.

## A gap of the break series

See the [journal of M8.2](2026-12-24-m8-2-names-from-the-state-of-a-part.md#a-gap-of-the-break-series-a-built-mig-of-the-copy-loaded-the-packages-of-the-repository).

## One chain of states, and an edit that breaks a later snippet

The owner, the same day: "we can build the state once for all snippets (on demand) and share them, right? [...] each change of a snippet in the middle of the path from baseline to last snippet, the global state starting from this change should be degraded and reevaluated on request. So changing snippet before can introduce error in the snippet after. But LS can't flag these errors for closed or inactive files, right? Java LS should actually be able to do this. Maybe we also can?"

Both are built.

- **The chain.** Until now the key of a state was one digest of everything before the snippet, so the state of one snippet was of no use for another. Now every part on the way has a key that is the digest of the key before it and of the part. A state that is in memory or on the disk under one of these keys is a start. Moving from a snippet to a later one creates and restores no database: the one in memory runs the parts between.
- **The baseline alone is a state.** It is written when a state is built from the dump for the first time. An edit of an early snippet, or snippets of colleagues that a pull puts before one's own, then start from it and not from the dump.
- **The walk.** A language server can publish findings for any file, and ours did so already for the findings of `mig compile`. So the first part behind the edited snippet that fails is reported in the file of its snippet. The run stops there, as everywhere: behind a part that failed no state is known, and nothing is guessed.
- **Three stores of findings for a file:** the plan of the project, the names of the file itself, and what an edit of an earlier snippet left in it. The third is cleared for a file when its own names are worked out, and replaced for every file behind the edited one with each walk. The same finding from two stores is shown once.
- **Closing a file whose edit was not saved** walks again, with the file of the disk, so the later snippet loses a mark that holds no longer.

Measured with a real `mig ls` on a quiet computer:

| What | Result |
|---|---|
| An edit that takes a column away, to the error in the later snippet that is not open | 4.1 s with the first state of the process built on the way; of that, one second is the pause |
| The first state on 200 tables, with the baseline kept as a state of its own | 4.0 s, where it was 3.7 s without that state |
| An edit on 200 tables, in the newest snippet | 0.35 to 0.39 s, as before |

The second number is a cost, paid once for a baseline: one more set of files is written at the first build.

**A mistake on the way.** The first form walked after every edit, also behind the newest snippet, where nothing stands. With the other acceptance tests running beside it, an edit on 200 tables then took 0.60 to 0.74 s in place of 0.4 s: the walk read the project and ran the parts a second time, and the next key waited for it. Now the names of a snippet say whether anything stands behind it, nobody walks behind the newest snippet, and a key takes the walk that waits away.

**In VS Code,** a test showed the walk at work where the session did not expect it: a test before it had written an earlier snippet back to the disk, the walk behind that snippet found the wrong column of a new snippet, and the error stood there after one second, four seconds before the names of that snippet itself were due. The mark is right; the test now measures when the snippet is "checked".

With rolling upgrades the walk follows the phases: behind a snippet without a part for the phase `finish`, the rest of the phase `start` and then the whole phase `finish`; behind one with such a part, the phase `finish` of the snippets behind it. Snippets of another release are not walked.

## Not built

- **The walk builds no state.** It runs only with the state before the snippet in memory, which is where an edit leaves it. A snippet that changes on the disk alone, by a save or by a pull, is walked when that state happens to be in memory, and otherwise not: nothing is built without an edit or a look.
- **The walk stops at the first part that fails,** so one edit marks one later snippet, not every snippet that it breaks.
