---
type: journal
date: 2027-01-01
---

# M8.8: the editor after its first day

Spec: [M8.8](../specs/m8-8-the-editor-after-its-first-day.md). This note grows with the criteria.

## AC-01: names behind a rename in a project with rolling upgrades

[Finding](../test-findings/2027-01-01-no-names-behind-a-rename-in-a-rolling-project.md): in a project with `ha.enabled` the editor said "this part fails in the database of the editor: invalid transaction termination" at a `column-rename`, and checked no name behind it, in that snippet and in every later one. The bookshop itself has such a rename, so with rolling upgrades switched on it had no names at all behind that snippet: the test reproduced it with nothing but the setting.

**The cause:** the rename in two phases commits after each portion of its copy, and the editor runs the parts in one transaction that it takes back.

**The repair:** for the names of an editor a rename is compiled in its plain form, the one statement that leaves the same columns (`plainRenames` of `partsOfSnippet` in `migql/generators/postgresql/plan.ts`, which `cli/src/ls-names.ts` asks for). The parts behind it then meet the column under its new name alone, as they do after the phase `finish`.

**What the form in two phases says stays.** A rename that says nothing about its new column, where the column has an index or a constraint, is an error of the editor with its quick fix (M7.21). That mark comes from the form in two phases, so the part is compiled in both forms and keeps it. The first version of the repair lost that error, and no test noticed; there is one now.

**A part with `batch`** was no failure before and is none now, with rolling upgrades and without; a test holds it.

**Still to do of AC-01:** the test over every construct of the catalogue, with `ha.enabled` and without, that the editor never reports a failure which only its own transaction causes. It needs the step from a compiled part to what the editor runs as a function of its own, which is inline in `ls-names.ts` today.

Tests: `cli/test/ls-names.slow.test.ts`, "A rename of a column in a project with rolling upgrades". Breaks: `tools/break-series/breaks/m8-8-names-behind-a-rename.json`, two, both noticed.

## A test in VS Code that failed once on macOS (2 January 2027)

In the run of `3a6c745` the job `vscode (macos-latest)` failed in the suite `several`: "two projects in one window: each has a language server of its own, and the same snippet has the findings and the names of its own project", `false !== true` at one assertion. The commit changes the rename in two phases and the reader of `schema/`, nothing of the editor or the language server; the same test passed on Linux and Windows in that run and on macOS in every run before. The log says why: on that runner the finding of shop-a came after 11.8 seconds, and twelve seconds after shop-b was opened its status still said "names are not checked yet". The test waited a fixed twelve seconds and then asked the completion for the tables of shop-b, which had no names yet. It is a test that depended on time, not a defect of the editor: the test waits now until the status no longer says that the names are not checked yet, up to two minutes more, and fails with a sentence of its own when they never come. On this computer the suite passes, with "0 ms more".

## A time of the language server that a loaded runner missed once (2 January 2027)

In the run of `b5db15b` the Linux build failed in `tests/acceptance/language-server.test.ts`: "a syntax error is shown while the state is built: it took 1196 ms, and must happen within 1000 ms". The fast stage runs twice in that job, once for its seconds and once counted; the first time the same test passed a minute before. The commit changes the script and a `todo` of `mig make`, nothing of the language server. The job is started again.

The second of the test is not a limit of a criterion with a ceiling: it is what tells a server that answers while the database works from one that is blocked by it, which took more than a second before the database got a thread of its own. So it stays as it is for now. If it fails a second time on a computer of the workflow, the measure is to change and not the number: the answers with the database at work against the answers without it, in the same run.

## Two tests that read every file, and the five seconds of a test (2 January 2027)

In the run of `ee79e2b` the macOS build failed in the tests of the tools: "are named with the old scope in no file of the repository" and "the links of a note of the vault all lead to a file that exists" each ran into the five seconds that a test has when it names no time. Neither compares a time; each reads every file, of the repository or of the vault, and the vault has grown by many notes in two days. Both have two minutes now. Nothing of the product is concerned.

## A wait of four seconds that a Windows runner outlasted (2 January 2027)

In the same run of `8d18e5f` the Windows build failed in `migql/test/server/hard-cases.test.ts`: "without a parameter a step waits for the lock without an end". The test held a lock, started a run, slept four seconds and gave the lock back; on that runner the run had not reached its first try by then, so it waited for nothing and its first line was "done". The sleep had been raised once before for the same reason. The test asks the server now until a session waits for a lock, and gives the lock back two and a half seconds later, which is four reports. Nothing of the product is concerned.

## Every colour twice: a defect of the language server that the workflow found (2 January 2027)

In the run of `270fec6` the job `vscode (macos-latest)` failed in "a column that does not exist at a part is an error …": the colours of the checked names came as `4:22 class, 4:22 class, 4:40 property, 4:40 property, …`, each twice. This time it was no wait of the test. The provider of Langium keeps one list of tokens for each file, and `MigqlSemanticTokenProvider` waits in the middle of filling it, for the colours of native SQL. Two requests for the colours of one file that overlap, such as the one of the editor and the one of the test on a slow computer, fill the same list, and the answer has the colours of both. An author would have seen nothing wrong, since the colours lie on each other, but the answer was twice as long as it should be, and a delta against it is wrong.

The provider answers one request after the other now (`inTurn` in `migql/src/lsp/migql-semantic-token-provider.ts`), for the whole file, a range and a delta alike. Test: `migql/test/lsp/semantic-tokens.test.ts`, three requests at once; break: `tools/break-series/breaks/m8-8-colours-asked-twice-at-once.json`.

## The repair of the colours fell below the limit of the coverage (2 January 2027)

The run of `c538fc8` failed on all three systems in `npm run test:coverage`: 98.99 % of the functions against the limit of 99 %. The repair of the colours had three small functions that no test called: the answer for a range, the answer for a change against an earlier answer, and a handler that only a failed answer reaches. The first two have a test now, which asks for all three kinds at once; the handler is gone, because the next answer waits with one function for an answer that was given and for one that failed. The run here has 5732 tests and misses no limit. I had not run the coverage before that push; the small set of a change does not run it.
