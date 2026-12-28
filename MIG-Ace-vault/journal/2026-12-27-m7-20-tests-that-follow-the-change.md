---
type: journal
date: 2026-12-27
milestones: [M7.20]
---

# M7.20: tests that follow the change, as built

Built from the [spec](../specs/m7-20-tests-that-follow-the-change.md) and the [research of the review](2026-12-27-tests-picked-by-a-change.md), on the coder's computer (Linux, 20 cores, Vitest 5.1.2).

## What exists

| Command | What it does | Code |
|---|---|---|
| `npm run test:change` | The lint for the changed files, then one call of Vitest for each package with the tests that the change picks. `-- <revision>` takes the difference to a revision, `-- <older>..<newer>` the difference between two, `-- --list` prints what would run. | `tools/test-change.mjs`, the table in `tools/test-change/test-change.mjs` |
| `node tools/workflow-result.mjs` | The newest runs of the build workflow of `candidate`: green, running, or red with the jobs, the steps and the tests that failed. Ends with the code 1 when the newest finished run is red. | `tools/workflow-result/result.mjs` |
| `node tools/counted.mjs <part> <command>` | A step of the workflow: runs the command and writes the number of tests that passed. | `tools/test-counts/counts.mjs` |
| `node tools/test-counts.mjs check <job>` | The last step of a job: fails when a part ran fewer tests than the committed file has. | the same |
| `node tools/test-counts.mjs take` | Writes the numbers of the newest green run into `tools/test-counts/counts.json`. | the same |

## The table, and where it differs from the spec

The spec says: where a row does not fit what is there, correct it and say so. These rows were corrected or added.

| Row | Why |
|---|---|
| A page of the website picks `tools/website/`, the two page tests of `tools/` and `migql/test/examples/`. The spec had "nothing". | These tests read the pages: the examples of every page are parsed, and the rules of a host page are tests. Together 3 s. |
| The rest of `website/` picks `tools/website/`. | A test reads the navigation. |
| A file of the generators whose imports reach more than 30 files picks `migql/test/generator/` and `migql/test/plan/`. The spec had the generator folder alone. | `plan.ts` and its neighbours are tested in `test/plan/`. Both folders take 12 s. |
| A construct picks `migql/test/constructs/` and the two catalogue tests of the generator. | There is no test per construct: three files go over all of them, in 2 s. |
| "Another source file" picks the test file or the test folder of its name, in every package, not in `cli/` alone. | `migql/src/settled.ts` has `test/settled/`, `databases/postgresql/src/names.ts` has `test/names.test.ts`. |
| Rows by name for ten source files whose tests have another name: the script of the database (`migql/test/script/`, 34 s), the reader of the schema, `mig compile`, the connection to a language model, the functions of MigQL, `expect-rows`, the checksum, the references, the actions, the client contract. | No rule of names finds them. |
| A helper of the tests in a subfolder picks the tests of that folder; a helper at the top of `test/` is left to the workflow. | Found by the trial. A helper of the whole package would pick the whole package. |
| The code that plays the scenarios of a mistake picks `tools/mistakes/`. The tests of the samples, of the package and of a cluster, and the tests in VS Code, are left to the workflow and named. | Found by the trial: they stood under "not placed". |
| The chart picks `tools/kubernetes/chart.test.ts`. The workflow file, `package.json` and the configurations of the root pick all of `tools/`. | The tests of `tools/` read these files. 7 s. |
| A file of `tools/` picks the test of its name beside it, or anywhere in `tools/`, or else the tests of its folder. | `tools/stage.mjs` has its test in `tools/stage/`. |

The choice by imports is asked through the interface of Vitest for Node (`tools/test-change/related.mjs`), because `vitest list --changed` takes the changes from git only and the trial needs the files of a commit. It answers in 130 ms and gave the numbers of the research: 28 files for `calls.ts`, 18 for `canonical.ts`, 85 for a check.

A source file that no row places is named and nothing runs for it. Today that is, among others, `cli/src/test-command.ts` with a slow test only, the files of `migql/src/model/`, and the `index.ts` of a package.

## The trial on twenty commits (M7.20-AC-02)

`node tools/test-change.mjs <commit>^..<commit>` for the twenty newest commits of `candidate` that changed code, with the tests as they are now.

| Commit | What it changed | Picked | Seconds |
|---|---|---|---|
| `cfcd6d0` | three host pages, `Status.java`, the download test | migql 4 files, tools 6, the Java tests | 7 |
| `87d6e70` | criteria by hand, two tools tests | tools 2 | 1 |
| `a06aabc` | the million-row test, the VS Code driver | migql 4, tools 4 | 3 |
| `bc4fea2` | the Gradle build of the runner | the Java tests | 1 |
| `9e73889` | Java tests for Windows, a server test | the Java tests | 1 |
| `6ed7bd0` | the Gradle plugin packs the runner | migql 4, tools 32, both Gradle builds | 17 |
| `dc5d1a5` | break files | tools 2 | 3 |
| `e3fb398` | the vault, a break file | tools 2 | 3 |
| `154e1cf` | the host page, the examples | migql 4, cli 1, tools 4 | 6 |
| `e455174` | `Status.java` | the Java tests | 1 |
| `6772ee1` | the plugin | the plugin's tests | 1 |
| `a8da396` | the download test, stage tools | tools 32, the Java tests | 8 |
| `a802c99` | a slow test | nothing but the lint; the slow test is listed | 1 |
| `e0ef675` | the download, the workflow | tools 32, the Java tests | 10 |
| `a8a199a` | the schema of the runner file | migql 4, cli 5, tools 4, the Java tests | 13 |
| `bc4f39c` | Java, a server test | the Java tests | 1 |
| `b8b8657` | the status query in the script | migql 13, postgresql 1, cli 1, tools 2, the Java tests | 46 |
| `b5c5f96`, `475d50c` | the Java runner | the Java tests | 1 each |
| `95940b2` | the script, the proof, break files | migql 17, cli 1, tools 7 | 40 |

Every commit is under a minute. The Java tests were up to date in these runs, so Gradle skipped them; run again by force they take 8 s for the runner and 6 s for the plugin.

**Would the small set have caught what failed?** These commits were pushed in groups, so the workflow has no run for each. From the rounds that the journal of M9.6 records:

| What failed | Where | In the small set? |
|---|---|---|
| `revisions.slow.test.ts` listed two written files where there are three (after `b8b8657`) | the slow stage, on the coder's computer | No. It is a slow test that no row picks for `compile-command.ts`. The workflow finds it. A row "a command that writes files picks the tests that list them" would be a guess; left out. |
| The coverage rule of the Gradle plugin, 98 % of the lines (after `6ed7bd0`) | `./gradlew check` | No. The small set runs `test`, and the rule is part of `check`. The workflow finds it. |
| 57 Java tests on Windows, the rights of a file; one test with a double quote in an argument | Windows only | No, and no set on Linux can. |
| `/var` and `/private/var` in the download test | macOS only | No. |
| The test on a million rows, the wait for the disk | Windows only, a server test | No. |
| The first suite in VS Code never started | the VS Code job on Linux | No, left to the workflow by name. |

So the small set is what the spec wants it to be: fast, and right about the area that was touched. What it does not see are other systems, the slow stage and the coverage rules, and all of these were found by the workflow in the round after.

## The limit that counts (M7.20-AC-04)

`LIMITS` in `tools/stages/fast-stage.mjs`: the number of test files of the fast stage that start a database or a whole command, today.

| Part | Files |
|---|---|
| `core` | 0 |
| `migql` | 21 |
| `databases/postgresql` | 10 |
| `cli` | 12 |
| `tools` | 9 |
| `editor` | 0 |
| `acceptance` | 7 |

A file counts when its text, or the text of a helper that it imports from the folder of its tests, has one of: `PGlite`, `createDatabase(`, `createBookshopDatabase(`, `workerDatabases(`, `spawn(`, `spawnSync(`, `execSync(`, `execFileSync(`, `execFile(`, `mig([`, `startServer(`, `runCommand(`. This reads text and runs nothing, so it is cheap and can be wrong in both directions: a new helper with another name is not seen until its name is added, and a test that only has such a word in a text counts. A lower count fails too, so that the limit goes down when a test is moved.

The limits in seconds (`TOTAL`, the seconds of each part) and their test are gone. `node tools/fast-stage.mjs` still runs in the workflow on Linux and prints the seconds.

## The testing must not get worse (M7.20-AC-08 to AC-10)

- **Nothing leaves the workflow.** `tools/test-counts/counts.test.ts` names the trigger, the three systems of the build, of the samples and of VS Code, every counted step with its command, the steps that count nothing, and the jobs of the night. No step was removed. The ten test steps of the build and the two of the other jobs now run through `node tools/counted.mjs <part> …`, which runs the same command and passes its exit code on.
- **The counts.** `tools/counted.mjs` reads the number from what the command prints: the line `Tests  N passed` of every run of Vitest in the step, and the line that the tests in VS Code print for each suite. Gradle prints no number, so its result files are read. The last step of each job prints one line, `TEST-COUNTS {…}`, and fails when a part has fewer tests than the committed file for that system, or was not counted. A part whose own step failed is left to that step.
- **The committed file** has for each system and part the number and the most that the part ever had. A number below its most needs a line under `lowered` with the reason; a test of `tools/` checks that, and `take` refuses a lower number without `--why`.
- **How the spec is read here.** The spec says "a test of `tools/` fails when a number drops without a line that says why". The test of `tools/` runs in the middle of the build job, before four of the counted steps, and cannot count itself. So the comparison with the real numbers is the last step of each job, and the test of `tools/` guards the file. Both are red in the workflow.
- **The first numbers.** The file starts empty: the numbers differ by system, and the Java numbers are in no log of an older run. A part without a number passes with a note. After the first green run with the counted steps, `node tools/test-counts.mjs take` writes them, and the test that every part has a number on every system is added then.
- **A red workflow is never left.** `node tools/workflow-result.mjs` ends with the code 1 when the newest finished run of `candidate` is red. A run that is going on does not hide a red one before it.

## Seen while building this

`node tools/workflow-result.mjs --limit 8` on the day it was written showed two red runs among the pushes of the review, both of tests that failed once and passed in the run after:

- macOS, the tests in VS Code: "a column that does not exist at a part is an error with the name that is close …" got every coloured name twice (`4:22 class, 4:22 class, …`). New, and not the start time of question 160.
- Windows, the server stage: "a call that runs while its function is replaced ends with the old body; the next call uses the new one".

Both go to the open questions as tests that fail now and then.

## What the small set missed, in its first hours

Each with the row that would have caught it.

| The change | What failed | The row |
|---|---|---|
| `databases/postgresql/src/script.ts`, the rule of the refused phase (M7.19) | `tests/mistakes/server.test.ts`: the scenario `lock-held` expected a refusal, and a block of the host page showed the old message. The commit after it repaired both. | None before a commit: these are tests on a real server. The script is the one file that every scenario depends on; who changes it plays the scenarios by hand, `npm run test:mistakes:server`. |
| The same file, and four Java files | `tools/break-series/`: seventeen entries of the files of deliberate breaks named texts that the change had removed. Two pushes went out red in the step of the tools. | Added: a changed source file also picks `tools/break-series/` (`ALSO` in the table). |
| The same file, the statement that records a failure outside a transaction (M7.19) | Five tests of `migql/test/server/`: they expected the line of a run that ended without a word where the run is now recorded as failed, and the old words of a step that waits for a lock. The tests had passed on a real server before that statement was added, and were not run again. | Added: the row of the script names the tests on a real server as left to the workflow, with their command, each time the script is changed. No small set can run them. |
| `tests/acceptance/expected/…` | Nothing failed; the file was named as not placed. | Added: a file that the acceptance tests read is left to the workflow by name. A changed acceptance test still runs itself. |
| `MIG-Ace-vault/specs/m7-19-waiting-for-a-run.md`, the status `done` (28 December) | `tools/criteria/`: two criteria of M7.19 that a page and the journal fulfil had no line in the list by hand. One push went out red on the three systems. | Added: a file of `MIG-Ace-vault/specs/` picks `tools/criteria/`. The rest of the vault still picks nothing. |

## Not done

- **M7.20-AC-07** is a note after two weeks of work. It is due on 10 January.
- **Done later the same day:** the numbers of the first green run with the counted steps, run 52160951382 of `4030cfb`, are in `tools/test-counts/counts.json`, and a test of `tools/` asks for a number of every part on every system. On Linux: 4,470 tests of the packages, 299 of the tools, 14 of the extension without VS Code, 22 and 9 acceptance tests, 35 proofs of the scenarios, 370 of the Java runner, 163 on a real server, 20 of the npm package, 116 of the Gradle plugin, 20 of the samples, 19 in VS Code. Windows has one test of the packages, one of the Java runner and five of the plugin fewer, and 12 of the samples; macOS has 271 tests of the tools where the others have 299, and 12 of the samples. Why macOS runs 28 tests of the tools fewer is not looked into yet.
- Of question 161, only (e) is done here, with a test of `tools/` that holds every test which takes the right to write away to the rule; (a) to (d) go with M7.19.

## The workflow

Run 52160951382, of the commit `4030cfb`, is the first green run with everything of this milestone in it: green on Linux, Windows and macOS. Its last steps printed the numbers above. The run of `b05e2aa`, the commit that brought the counted steps, was red in one job: the start of the extension on macOS took longer than its limit, the failure of question 160.
