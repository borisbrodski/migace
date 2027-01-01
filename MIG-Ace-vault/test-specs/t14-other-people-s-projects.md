---
type: test-spec
status: open
---

# T14 Other people's projects

Asked for by the owner on 1 January 2027:

> After tester tested all features explicitly, I would like it to take a bunch of open source projects (small to large, like GitLab), add some real data through official API, then port their migration library to MIG-Ace noticing: which problems arise; what missing tools would make this process easier. Pick one project for the showcase on the webpage.

Everything so far was the bookshop, or a schema that the tester or the coder made up. A project of other people has what nobody here thought of: its own habits with names, extensions, several schemas, ten years of migrations, and data that an application wrote and not a generator. This spec finds out how far MIG-Ace carries such a project today, and what a team would miss on the way.

**When:** after the specs T1 to T13 are played and the loop of T9 has run for a while. [The next session](next-session.md) says when.

## The projects

A handful, from small to large, and not only Hibernate: MIG-Ace needs a desired schema as SQL, and a project of Rails or Django has one too. The list below is what the review knows of these projects from memory; **confirm for each, on the day, its licence, its migration tool and that it runs on PostgreSQL**, and replace what does not fit.

| Size | Candidates | Why |
|---|---|---|
| small | Spring PetClinic; the sample application of JHipster | Hibernate, a schema of a few tables, an hour each. The warm-up. |
| middle, Hibernate | Keycloak; ThingsBoard; the JPA server of HAPI FHIR | Hibernate on PostgreSQL with a migration tool or scripts of their own, years of releases, and an API to make data with. This is the audience of MIG-Ace. |
| large, not Hibernate | GitLab; Zulip; Mastodon | Hundreds of tables and thousands of migrations. GitLab has rules of its own for an upgrade without downtime, which is the nearest thing to the two phases of MIG-Ace that exists in the open. |

At least one of each size, at least five in all. Give each project a limit of time, a day for a large one, and stop there: "it stops at the second step, because" is a result.

## The rules for this spec

They widen rule 7 of the [README](README.md), for this spec only:

- **Sources and images** of a project come from its official repository and its official images, at a release that you name with its commit.
- **The data is made up.** "Real data" means data that the real application wrote through its official API or its own command line: users, projects, orders that you invent. No data of real people, no import of a public dump with persons in it.
- **Nothing goes out.** No issue, no post, no message in anybody's name; telemetry of an application is switched off where it can be.
- **Nothing of another project is committed.** `tests/field/ports/<project>/` holds your scripts: they fetch the project at its commit, start it, fill it through the API and do the port. The schema, the migrations and the code of the project stay on your computer. What of the chosen project may be shown on the website is decided with its licence, later and not by you.

## The port, step by step

For each project, as far as it goes:

1. **The first hour.** The schema of one release of the project becomes `schema/`: from Hibernate where the project lets Hibernate write it, otherwise from its own dump of the structure. Then the first baseline from a database that the application filled through its API, by the process of [M7.43](../specs/m7-43-the-rows-of-a-first-baseline.md) when it is built, and by what is there until then. Write down every statement that MIG-Ace does not take, and how many there are of each kind.
2. **The history, replayed.** Five to ten releases of the project that follow each other. For each step: the schema of the next release into `schema/`, `npx migace make`, `npx migace test`, `npx migace release`. Hold what MIG-Ace wrote against what the project's own migrations did in that step, above all where they changed data and not only the schema. Count as in T10: right, right by hand, not possible.
3. **The real upgrade.** A database of the oldest of those releases, filled through the API, upgraded by the script of MIG-Ace to the newest; and a copy upgraded by the project's own migrations. Compare the two: the schema by the comparison of MIG-Ace, the rows table by table. Then start the application of the newest release on the database that MIG-Ace upgraded, and read the data back through the API.
4. **Rolling,** for one project of the middle size and for GitLab if it came this far: two versions of the application running, requests through the API going on, `start`, the swap, `finish`. What the clients saw.
5. **A year on MIG-Ace.** For the project that went best: go on as its team would, three releases more, with the editor.

## What to notice

The owner's two questions, for every step:

- **Which problems arise.** One finding for each, as always, with the weight. Expect the first ones early: more than one schema, partitions, extensions, types of their own, and dumps too large for the proof are decided or known limits of today. Say how far each project came before each of them, and how much of the project is behind it: "12 of 430 tables are partitioned" says more than "partitions do not work".
- **Which tool was missing.** Whenever you wrote a script to get on, or did the same thing by hand for the third time, that is a tool that a team would want: something that reads the history of Flyway, Liquibase or Rails; something that takes over the ledger of such a tool; something that splits one large change into snippets. Write each into one note, `test-findings/t14-the-tools-that-were-missing.md`, with how often you needed it and for which projects, the most needed first. Whether a database that was in production before MIG-Ace can be taken over at all is question 66, which the owner deferred; your note is what that question has waited for.

## What to write down

- `test-findings/t14-played.md`: one row for each project: its size (tables, migrations, releases replayed), how far each of the five steps went, the counts of step 2, and the hours it took you.
- Findings, as always.
- The note of the missing tools.
- **A proposal for the showcase:** which project, and why. It should be one that people know, that MIG-Ace carries well and honestly, whose story has something to see (a change with data, a rolling upgrade), and whose licence allows parts of its schema to be shown in a repository under the Apache licence 2.0. Name a second choice. The owner decides; the coder then builds the page from your scripts ([M10.2](../specs/m10-2-the-website-rebuilt-with-showcases.md)).
