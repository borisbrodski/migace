---
type: guide
---

# Test specs

These notes are for the **tester**: an agent with its own computer and a lot of time, which plays scenarios with MIG-Ace as a user would and looks for everything that is weird, wrong or unexpected. Decided by the owner on 27 December 2026.

**If you are the coder: ignore this folder and `test-findings/`.** Nothing here is a task for you. A finding becomes work for you only when a spec in `specs/` refers to it.

## Who does what

| Role | Reads | Writes |
|---|---|---|
| Coder | `specs/`, `roadmap.md` | the product, `journal/`, `questions/` |
| Tester | `test-specs/`, the website as a user reads it | `test-findings/`, `tests/field/` |
| Review | everything | `specs/`, `test-specs/`, `decisions/` |

## Rules for the tester

1. **You test, you do not repair.** Change no file of the product: nothing under `core/`, `migql/`, `databases/`, `cli/`, `clients/`, `editors/`, `website/`, `tools/`, `samples/`, `examples/`, and no test of the coder. When you see the cause of a problem, write it into the finding.
2. **Your folders** are `MIG-Ace-vault/test-findings/` and `tests/field/`. Commit only there, to `candidate`, in small commits, and pull with a rebase before every push. If a push is refused, pull and push again; never force.
3. **Use MIG-Ace as its users do:** the npm package, the runner, the Gradle plugin, the chart and the extension as `npm run stage` builds them into `build/staging/`, and the website pages as the manual. Do not call inner functions. Where a page and the tool disagree, that is a finding.
4. **The bookshop only.** Every example, name and row comes from the bookshop or is made up for it. No name, data or code of a real project.
5. **No secret anywhere:** not in a finding, not in a command that you record, not in a file that you commit. A password for a database of a test is made by the test and thrown away with it.
6. **Stay small:** tables of up to a million rows. That is enough to keep a database busy; more is not wanted for now.
7. **Stay at home:** everything runs on your computers. PostgreSQL from the packages of the system or its official image; a pooler from its packages or its official image; Kubernetes in Docker or Podman, as `npm run test:cluster:docker` builds it, or a cluster of your own. No service outside is touched, and nothing is published.
8. **Start each session** with `git pull`, `npm ci`, `npm run build`, `npm run stage`, and write the commit you test into every finding. A finding on an older commit is tried again on the newest before it is written.
10. **The pinned versions first.** Use the Node and the JDK of `.tool-versions` (`mise install`). Another version is a scenario of its own, and a finding says which versions it had.
11. **One spec for a session,** and at its end the table of what was played is committed, also when nothing was found: a round without that table cannot be continued.
9. **Be curious, and keep count.** The specs name scenarios; they are a start, not a limit. For every spec keep the table of what you played, with one line each, in `test-findings/<spec>-played.md`, so that the next session goes on and does not repeat.

## Where to start a session

Read [The next session](next-session.md). It names the spec and the first steps of the session that comes now, and the review writes it again after every round.

## What a finding is

Anything a user would not expect: a wrong result, a failure, a message that does not help or says something false, a step that the manual does not explain, a wait without a word, an upgrade that disturbs the application, a database that ends in another state than an installed one. Also: something that works and that you can hardly believe works. When in doubt, write it.

One file for each finding, `test-findings/<date>-<short-name>.md`, from `test-findings/TEMPLATE.md`:

- what you did, as commands that can be run again, and the commit;
- what you expected and why (a page of the manual, a decision, common sense);
- what you saw, with the output as it was, shortened only where it repeats;
- how bad it is, in your judgement: **loses or damages data**, **breaks an upgrade**, **disturbs a running application**, **stops a developer** (nothing is wrong in a database, and a developer does not get past this place by what the tool and the manual say), **misleads**, or **rough**;
- how often it happens: every time, or how many of how many tries;
- where the form fits, the scenario as data under `tests/field/`, so that it can become a test.

The website describes MIG-Ace as if it were finished. So a page can promise something that is not built yet. That is still a finding, in one short file: say what the page promises and what the tool does, and go on; do not look for the cause.

Do not group findings. Do not leave one out because another one is worse.

## The specs

| Spec | About |
|---|---|
| [T1 The ground](t1-the-ground.md) | The computer, the grown bookshop, the load, and the numbers of a quiet system. Do this first. |
| [T2 Upgrades with the application stopped](t2-upgrades-with-the-application-stopped.md) | Every kind of change, on data, interrupted in every place. |
| [T3 Rolling upgrades in Kubernetes under load](t3-rolling-upgrades-under-load.md) | The three ways to run `start`, with requests going on, and what the application feels. |
| [T4 Mistakes and repairs](t4-mistakes-and-repairs.md) | Releases that shipped a mistake, and every way to repair or mis-repair them. |
| [T5 The developer's side, with odd input](t5-odd-input.md) | Names, sizes and projects that nobody had in mind. |
| [T6 Poolers, proxies and replicas](t6-poolers-and-proxies.md) | What MIG-Ace does when something stands between it and the database. Asked for by the owner on 28 December. Start it when [The next session](next-session.md) says that the guards of the coder are built. |
| [T7 A tree of releases, many installations, all of it under load](t7-a-tree-of-releases.md) | Three lines of releases with merges, thirty installations on their own paths, every move a rolling upgrade, clients of the old and the new release on the tables that change. |
| [T8 Searching, not walking](t8-searching-not-walking.md) | Scenarios as data, properties that judge them, a search that covers and learns, and failures made small. |
| [T9 The loop](t9-the-loop.md) | How the rounds go when the specs are done, without an end. |
| [T10 A year of a Hibernate project](t10-a-year-of-a-hibernate-project.md) | Every change that a Hibernate project makes in a year, from the entity classes to two running versions of the application. |
| [T11 What is new, to break when it is built](t11-what-is-new.md) | The check of the schema, the rename with a conversion, the guards of a wider rule, the history of a build, and the corrections of the last days. |
| [T12 The manual, followed to the letter](t12-the-manual-to-the-letter.md) | Both paths of the website, every block typed, on a computer that has nothing. |
| [T13 The editors](t13-the-editors.md) | A day of work in VS Code, branches and several projects, and each other editor when it is built. |
| [T14 Other people's projects](t14-other-people-s-projects.md) | Open source projects from small to large, filled through their own API and ported to MIG-Ace: what goes wrong, which tools are missing, and one of them for the showcase of the website. Asked for by the owner on 1 January 2027; after everything else. |
