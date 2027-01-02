---
type: played
spec: T14
---

# T14 Other people's projects: what was played

Nothing of a project is in this repository, only the scripts in `tests/field/ports/<project>/`, which fetch it. The data is made up, and made by the application itself.

| | Spring PetClinic | The sample application of JHipster | Keycloak | Mastodon | ThingsBoard |
|---|---|---|---|---|---|
| Licence, what of it | Apache License 2.0; 43beff9 (6 January 2022) to 3be767b (14 December 2026) | Apache License 2.0; v2.20.0 (25 August 2015) to v10.0.0-beta.0 (2026) | Apache License 2.0; 20.0.5 (March 2023) to 26.8.4, source 25276df | AGPL-3.0; v3.5.19 (the line of 2022) to v5.0.4, source ba8e15a | Apache License 2.0 (from 4.4 on partly BUSL-1.1, so nothing newer); v3.5.1 (May 2023) to v4.3.1.9 (November 2026), source d13c25a6f7 |
| Tables, migrations | 7 tables; no migration tool: a `schema.sql` with `if not exists`, run at every start | 10 tables, later 7; Liquibase, whose six files are written anew in every version | 90 tables, later 99; Liquibase, 17 files in this stretch and 19 classes in Java | 84 tables, later 125, 357 indexes, 94 of them unique and not one a constraint, three materialized views; 268 migrations of Rails in this stretch, about 64 of them change rows | 56 tables, later 67, ten of them partitioned, later eleven, 19 views and routines; files of SQL for a new database, others for each upgrade, and Java between them |
| Releases replayed | 4, which are all states of its schema for PostgreSQL | 10 | 9 of 10; 22.0.5 has the schema of 21.1.2 | 9 of 10; 4.1.25 has the schema of 4.0.15 | 9 |
| 1. The first hour | its two files taken as they are, 0 statements refused; rows in 1 of 7 tables until [the sequences stand behind its rows](2027-01-01-rows-of-schema-with-their-keys-leave-the-sequence-at-one.md) | the file of `pg_dump` taken as it is, but for [two lines](2027-01-01-schema-file-of-pg-dump-stops-at-restrict.md); rows in all tables | the file of `pg_dump` taken as it is; rows of the baseline written by the server itself | the file of `pg_dump` needed four changes, see below; 31 entries of test data by hand | its four files of SQL taken as they are, after the views got names for their columns; partitions that the application makes [leave no proof](2027-01-02-partitions-that-the-application-makes-leave-no-proof.md) without a default partition |
| 2. The history | 3 steps, 10 parts, no `todo`; 2 steps right, 1 [right by hand](2027-01-01-unique-constraint-stops-at-the-rows-that-the-tool-wrote-before.md) | 9 steps, 64 parts, 20 `todo`; 3 steps right as made or with "yes" to each `todo`, 6 right by hand, 0 not possible | 8 steps, 173 parts, 4 `todo`; 1 step right as made, 7 right by hand, 0 not possible | 8 steps, 462 parts, 33 `todo`; 0 steps right as made, 8 right by hand, **1 change not possible**: a value that the application encrypts | 8 steps, 243 parts, 22 `todo`, 39 parts by hand; 1 step right as made, 7 right by hand, 0 not possible |
| 3. The real upgrade | right, PostgreSQL 15 and 18: every row, and the schema of a new database | the same | right, PostgreSQL 17 and 18: schema and every row as by its own way | right, PostgreSQL 17 and 18: every row but one flaw of its own way; the newest server serves on both | right, PostgreSQL 17 and 18: every value of the tenants as by its own way; the newest server serves on both |
| 4. Rolling | not played: no middle size | not played | right for two steps, 7,896 requests, 1 wrong answer; one change [has no way](2027-01-01-wider-key-has-no-way-through-a-rolling-upgrade.md) | not played | not played |
| 5. A year | not played | not played | three releases and a hotfix, see below; every request of the server answered | not played | not played |
| Product, my time | ac82f09, a quarter of an hour | ac82f09, 25 minutes | eab04e0 to 417b7e4, about two hours | d450c76, most of an evening | 3b0138e to d1fccef, most of a day |

## Spring PetClinic

Its oldest application for PostgreSQL made the database, and forty owners with eighty pets were put in through its forms. Then the same database went two ways to the schema of today:

| | By MIG-Ace, 1.0.0 to 1.3.0 | By PetClinic itself: its newest application starts on it |
|---|---|---|
| Rows | all there, unchanged | all there, unchanged |
| The schema, against a new database | the same | **seven indexes twice**, because they got names and `create index if not exists` makes them again; **two columns still mandatory**, because `create table if not exists` changes no table |
| The newest application: read fifty owners with their pets | right | right |
| … save a new owner | right | right |
| … save a new pet | right | **error 500**: `null value in column "owner_id"` |
| … the same pet name again | refused, as its new rule wants | refused |

`mig make` saw that the seven indexes only got names, and wrote seven times `alter index … rename to`. For the two columns it wrote `drop not null`. Nobody had to write a part.

The first four visits are refused on the database of MIG-Ace too, `duplicate key … visits_pkey`. That is the mistake of 2022 in the sequence of the old database, which the port copied faithfully; the fifth is saved. The application of 2022 cannot save a visit at all, because of a `LazyInitializationException` of its own, so the play has no visits but those of `data.sql`.

**What stood in the way,** in the order in which it came:

1. The database exists before MIG-Ace, and `--adopt` is not built: a new database by the script of 1.0.0, its seed rows truncated, the rows copied with `pg_dump --data-only`. See [the tools that were missing](t14-the-tools-that-were-missing.md).
2. The sequences behind the seed rows.
3. The test rows of 1.1.0 against the unique index of 1.2.0.

To play it again: `sh tests/field/ports/petclinic/build.sh <folder>`, then `MIG= RUNNER= PETCLINIC=<folder> HELP=1 node tests/field/ports/petclinic/port.mjs`; less than two minutes, and without `HELP=1` what a team meets first.

## The sample application of JHipster

Every version of JHipster writes the sample anew, and its Liquibase files too, under the same names. So its history has all that a schema goes through in eleven years, and no migration: between v2.20.0 and v10 the files that there were are changed in place. `states.mjs` lets Liquibase build each version on PostgreSQL (up to v7.0.0 the sample is made for MySQL; two things are filled in, the script says which), `replay.mjs` makes the releases.

What `mig make` recognised without a word from me: two tables and eight columns with another name; seven primary keys such as `"JHI_USER_pkey"` that became `jhi_user_pkey`; the foreign keys that got another name with them; `label` that became `jhi_label` and two versions later `label` again. Each rename of a table or a column came as a `todo` with the question whether it is one, and "yes" was right each time.

Six answers by hand:

| Step | The `todo` or the proof | What I wrote |
|---|---|---|
| v3.0.0 | a value for the empty `email`, now mandatory | `login \|\| '@localhost'` |
| v3.12.0 | four types get shorter | `using substring(x, 1, n)`; `left` is [unknown](2027-01-01-message-sends-to-a-file-that-nobody-has.md) |
| v4.0.0 | the key of a table gets shorter, and two keys become one: red in the proof | the sessions whose token does not fit any more go |
| v5.0.0 | a value for the empty `password_hash`, now mandatory | `'!'`, which no password has |
| v6.0.0 | `email` gets shorter | `using substring(…)` |
| v7.0.1 | four identities become one sequence: which key does it feed? | the highest key of all four; the `todo` is written for one table |

**The upgrade.** A database of v2.20.0 with forty users, sixty accounts, 2,000 operations and 5,840 links went to v10 in one run of half a second. Every value is where it belongs, the schema is that of a new database, and the newest application read all operations with their labels through its API and saved one more of everything. PostgreSQL 15 and 18. These rows I wrote with SQL, because an application of 2015 for MySQL does not run here.

The application of v7.0.1 (April 2021) filled a second database through its API, and two ways led to v10:

| | By MIG-Ace | By the project itself |
|---|---|---|
| The newest application | starts, reads 300 of 300 operations, saves | **does not start:** `ValidationFailedException … initial_schema.xml … was: 8:9452… but is now: 8:319f…` |

The schema had not changed in these five years, only the files had.

To play it again: `sh tests/field/ports/jhipster/build.sh <folder>`, then `states.mjs`, `../replay.mjs` with `ANSWERS=jhipster/answers.json`, `port.mjs`; five minutes after the build.

## Keycloak

The first of the middle size: Keycloak 20.0.5 (March 2023) to 26.8.4 (source 25276df), ten official images, MIG-Ace eab04e0. 90 tables at the start, 99 at the end. The server makes its schema with Liquibase, 17 files of changes in this stretch, and a good part of the moves of data is Java code in them. `states.mjs` lets each image build an empty database and takes `pg_dump --schema-only`; 22.0.5 has the schema of 21.1.2, so there are nine releases and eight steps.

**The baseline has the rows of the application.** `fill.mjs` starts 20.0.5 on an empty database and makes a realm through the admin API: 120 users, clients with OpenID Connect and SAML, roles, groups, a provider, rules, 396 admin events. That are 2,558 rows in 51 tables, and `real-baseline.mjs` makes the baseline of them. It was needed at the first step: three columns go from text to `smallint`, Keycloak writes `'0'` and `'1'` there, and a made-up text is no number.

**The history:** 173 parts from `mig make`, 9 to 14 seconds for a `mig test` at the end.

| Step | `mig make` | By hand |
|---|---|---|
| 21.1.2 | 3 parts, 3 `todo` | `using cast(x as smallint)`, three times; three updates of a name |
| 23.0.7 | 2 parts | four updates of old themes |
| 24.0.5 | 11 parts | an id in two test rows, [the default of the key](2027-01-01-made-up-row-takes-the-constant-default-of-a-key.md) |
| 25.0.6 | 17 parts | a real organization behind two test rows, for the foreign key that comes in 26.8 |
| 26.0.8 | 26 parts | three answers in the terminal, four data parts |
| 26.2.5 | 4 parts | |
| 26.4.7 | 9 parts | three inserts |
| 26.8.4 | 101 parts, 1 `todo` | one answer, the proposed copy, four data parts, a test row of a consent |

So the schema was right in every step, two steps needed nothing at all or test rows only, and no step was impossible. At 26.0.8 `mig make` asked whether `client_session_auth_status` became `revoked_token`. It did not; "n", and there were a `create table` and a `drop table`. At 26.8.4 it saw that `identity_provider.organization_id` moves to the new table `org_identity_provider`, and proposed the copy. That is the best moment of the whole port. What the proposal lacks is the condition: most providers have no organization, and the column is mandatory in the new table. And as a native part it [asks for rows of 48 other tables](2027-01-01-proposed-copy-as-a-native-part-asks-for-rows-of-every-table.md).

**What no comparison of schemas can see.** With the parts of `mig make` alone the upgrade was proven and the schema right, and the newest server started and let everybody in. Four things were gone, without a word from anywhere: the display name of the realm, "hide on login" of the provider, the algorithms of a SAML client, and the action "terms and conditions" of seven users under its new name. Keycloak keeps them as rows with a name and a value, and its Java code moves them. All of them are short updates in MigQL, subqueries included, and none had to be native. But one has to know of them: I found them in the changes of the project. A port should begin with that list.

**The upgrade.** The same filled database went to 26.8.4 on two ways, PostgreSQL 17 and 18:

| | By MIG-Ace | By Keycloak itself |
|---|---|---|
| Time | 0.8 to 1.0 s, and the start of the server, 9 to 10 s | 12 to 14 s, in the start of the server |
| Against the schema of a new database | no difference | no difference |
| The newest server | starts; 25 of 30 users log in, as before; a new user is saved | the same |
| Rows, after the server ran on both | 2,287 rows compared, **none differs** | |

Not compared, because each run makes them anew: sessions, events, the keys that the newer server adds, and the hash of a password that it writes again at a login. Before the newest server starts it has to find the two tables of Liquibase with every change in them, otherwise it begins at 2014 and stops with `relation "client" already exists`; I copied them from a new database.

**Rolling.** The same project with `ha.enabled`, from a baseline that 26.2.5 filled, now with three organizations, and two steps: to 26.4.7 and to 26.8.4. The proof named every part that the running servers cannot bear, each with its reason:

| | Parts | Moved to `finish`, as the message says | More by hand |
|---|---|---|---|
| to 26.4.7 | 9 | 2 unique constraints | |
| to 26.8.4 | 97 | a unique constraint, a foreign key, a column that gets mandatory, the removed column, the old attribute | 2 parts that copy again in `finish` what the old servers wrote behind `start` |

`mig make` writes none of these phases, and moving a part to `finish` means moving it behind all others of its snippet too. `drop column` splits itself over the phases, and its second half ran before my copy out of that column, until I wrote `phase: finish` at it and put it behind the copy.

**A year.** The best of the five went on as its team would, from 26.8.4 on, with features of my own beside Keycloak's tables: two developers on branches, each snippet written in the editor (`editors/session.mjs`, which types letter by letter), and a host that runs it all while 26.8.4 serves.

| Release | What came | What happened |
|---|---|---|
| 26.9.0 | a table of the devices of a user; the phone number, until then an attribute, becomes a column | both snippets right as `mig make` wrote them, the move of the numbers by hand. The branches met in the one file of `schema/` |
| 26.9.1, a hotfix from the tag | no device twice | the proof sent the constraint to `finish`. Back on `main` [two snippets had one name](2026-12-31-merge-of-two-branches-ends-at-equal-slugs.md), and the rename on `main` stood before the hotfix that used the old name |
| 26.10.0 | `agent` becomes `user_agent`; a computed column; a view; the attribute goes | `bigint` to `timestamptz` [has no phase](2026-12-31-longer-varchar-goes-in-a-circle.md), so it became a column beside the old one; the view [behind the dump](2027-01-02-view-beside-a-dump-can-be-written-neither-way.md) |
| 27.0.0 | a table of notices, a column goes; the baseline moved to 26.9.1, 33 snippets archived, `schema/` split into 102 files | the move and the split in a few minutes: "Nothing to generate", and `mig test` fell from 26 to 11 seconds. The next two branches merged without a word |

**What the proof did for this team,** each time before a customer saw it: a type that the old version still writes; a constraint that it may break, directly and hidden in the copy of a rename; the constraint of the hotfix, which the rename on `main` would have lost; the hotfix that reads a name which is gone for a host that skipped it; and a default under a unique rule, which would have allowed a user one device without a name. This one made the team give up the change. In any tool that only runs its files in order, four of these five reach the host.

**What it cost:** [who skips a release](2027-01-02-key-added-in-finish-and-its-column-renamed-stops-who-skips-a-release.md) is the hard part of rolling upgrades, and most work of the year went there. Twice the explanation of a failure [led the wrong way](2027-01-02-proof-calls-a-real-mistake-one-of-its-test-rows.md).

**In the editor,** with 100 tables and 33 snippets: the first findings a second after opening, the names of the tables 1 to 1.5 seconds after the first key, a proposal in 2 to 6 ms, a finding about 0.4 seconds behind the last key, 560 to 700 MB. Tables and columns stood among the proposals at every place that the manual names.

**At the hosts:** one took each release, one went from 26.8.4 to 26.10.0. `start` 0.5 to 0.6 s, `finish` 0.5 to 0.8 s. Keycloak 26.8.4 answered every request all the time, the slowest in 152 ms; all 40 phone numbers of before were right, and those that came as an attribute between two releases too. A host that wanted to go from 26.8.4 to 27.0.0 in one rolling step was sent away with both ways named. What failed was the team's own program: [its `on conflict`](2027-01-02-new-version-needs-the-unique-rule-that-comes-in-finish.md) between `start` and `finish`.

**Small things of the year:** under `testdata`, behind `- table: `, the editor offers keywords and no names of tables. A word without quotes in a test row, `name: phone`, as YAML has it, is an error that does not say "put it into quotes". `mig baseline` in front of `mig ha-baseline` is refused with the right reason; the page could name the order. On PostgreSQL 18 a column that was renamed or made mandatory keeps a name such as `org_domain_realm_id_not_null1` for its rule, which a new installation does not have.

To play it again: `year.mjs` for the hosts; the project itself is on my computer, as the schema is Keycloak's.

**One change has no way:** two keys that get one column more, [[2027-01-01-wider-key-has-no-way-through-a-rolling-upgrade]]. I left the old keys in place for this play. The server of 26.8.4 works with them, as long as nobody grants one scope twice with two parameters.

Then `rolling.mjs`, PostgreSQL 18, two servers of two versions on one database, and a client at each: make a user, log in, change it, join an organization and a group, read, delete. 7,896 requests in the first run, 7,678 in the second.

| | to 26.4.7 | to 26.8.4 |
|---|---|---|
| `start`, `finish` | 0.6 s, 0.4 s | 1.2 s, 0.6 s |
| While `start` ran | no error, slowest answer 42 ms | no error, 63 ms |
| Both versions at work | no error | 1 wrong answer of 1,415 |
| While `finish` ran | no error, 37 ms | no error, 45 ms |
| Errors in the log of the new server | 0 | 0 |

The one wrong answer came in both runs, once each: the old server answers 400 `unknown_error` to the list of providers, in the phase in which the new one makes its first provider. It logs nothing, and the next request is right. I did not find the cause.

What each version cannot see of the other is the nature of this release: a provider that the new server links is without its organization for the old one, and the other way round until `finish`. Everything was in the database after `finish`, and the new server showed it once [its cache was empty](2027-01-01-finish-changes-rows-behind-the-cache-of-the-application.md).

The ledger of Liquibase has to be brought up to date between `start` and the first new server, for otherwise that server runs its own migrations.

**Not ported,** because the filled database has no row for it: two consents of one user for one client, attributes of federated users longer than 2,024 characters, the setting `kc.org.broker.public`, and the routing of the domains of an organization. A port for real customers needs them.

**At a host in Germany,** 2 January 2027, MIG-Ace ebe433fa, the history made again with it: nine releases, proven each time. The filled database on a server with German messages, dates and sorting (`de_DE.UTF-8`, what `initdb` writes for it set on the database), by a user that is no superuser and owns only its schema. The measure is the superuser on a plain server.

| | the runner | `psql`, UTF-8 | `psql`, ISO-8859-1 |
|---|---|---|---|
| 20.0.5 to 26.8.4 in one step, PostgreSQL 17 and 18 | the same | the same | the same |
| release by release, eight upgrades, PostgreSQL 18 | the same | the same | the same |
| 26.2.5 to 26.4.7 to 26.8.4, each in `start` and `finish`, PostgreSQL 18 | the same | the same | the same |

"The same" is the schema as `pg_dump` writes it and every row of 99 tables, about 2,550 rows. The longest upgrade took 3.7 s, and `check` passes as that user. What it cannot show: the scripts have no letter beyond ASCII and no date in a text, so the two findings about `psql` have nothing to go wrong in them; the history renames no column; and no server of Keycloak ran here.

To play it again, with the images at hand: `states.mjs`, `fill.mjs`, `../replay.mjs`, `../real-baseline.mjs`, `../replay.mjs` with `BASELINE=`, `upgrade.mjs`; ten minutes.
The German host needs no image, only what `fill.mjs` and `../replay.mjs` wrote: `host-of-its-own-kind.mjs`, with `STEPS=yes` and `HA=1`.

## Mastodon

The first large one: ten official images, v3.5.19 to v5.0.4, MIG-Ace d450c76. 84 tables become 125. `states.mjs` lets each image load its schema and takes `pg_dump --schema-only`, `replay.mjs` makes the releases.

**The first hour** had more in its way than with the three before:

1. `pg_dump` writes `public.` in front of functions and views, and that is refused, with a clear message.
2. It writes `WITH NO DATA` at each materialized view, so nobody can read the view on a new installation.
3. Five tables take their key from a function of the project, `timestamp_id('accounts')`, and [the install stops at it](2027-01-01-default-that-calls-a-function-of-the-project-stops-the-install.md). `ready.mjs` writes the expression of the function into the default.
4. `mig baseline` cannot make a second row where a unique column has the default `''`, and no value of the type `inet`. 31 entries by hand, `rows.yaml`.

**The history:** 462 parts from `mig make`. 429 stayed as they were, 28 I changed, 5 went, 57 came by hand. `mig test` took 4 seconds at the start and 39 at the end.

| Step | `mig make` | By hand |
|---|---|---|
| 4.0.15 | 51 parts, 1 `todo` | the words of the filters move to their table; the rights become roles; the log of the moderators gets names; two times equal rows before a unique index |
| 4.1.25 | 0 parts | |
| 4.2.29 | 40 parts | the wishes of a user, from rows with YAML to one JSON |
| 4.3.23 | 87 parts, 4 `todo` | four times equal rows before a unique index; the view over the view; who may write to whom; the rights of the applications; [a sequence that is gone already](2027-01-01-table-with-a-bigserial-key-cannot-be-removed.md) |
| 4.4.33 | 133 parts, 27 `todo` | rows without an owner go, 26 times |
| 4.5.26 | 18 parts | the old accounts keep their kind of address; 23 names that nobody gets; settings |
| 4.6.16 | 56 parts | themes, and a right |
| 4.7.10 | 28 parts | the address of an account, null and unique; [the view over the view](2027-01-01-materialized-view-over-another-one-is-forgotten.md) again |
| 5.0.4 | 49 parts, 1 `todo` | a relay finds its account; JSON becomes a table; a guard for the keys |

**What the proof found, and people had found before it.** At 4.0 I copied the words of the filters with their ids, as Mastodon did in its migration 20220613110711. The proof went red: the next word gets a number that is taken. Mastodon repaired exactly that six weeks later, with 20220729171123. And at three new unique indexes the proof stopped and asked what becomes of equal rows. For five more I wrote the part without waiting for it, as Mastodon did in its own migrations.

**What the proof did not find.** With all of it green I compared the rows with those of Mastodon's own upgrade for the first time, and six tables were different:

| Gone or wrong | Why nobody said so |
|---|---|
| every old account had `id_scheme` 1, so the address of its actor would change for all other servers | a new column with a default: the rows that exist get the default of the new rows. Mastodon adds it with 0 and then sets the default to 1 |
| the wishes of every user: language, theme, who sees a post. My filled database had none of them, only `{}` against an empty value led me to it | a move inside text. `settings` stayed as it was, until my own part removed the rows at 4.4 |
| who may write to whom, 23 blocked names, the right to invite | rows that come with a release |
| names in the log held the content of an old column | my mistake: I let a script say "yes" to "Is this a rename?". `mig make` proposes "no" |

After seven more parts there was one difference left, and it is Mastodon's: its migration of the wishes writes a key without a name, `"": true`, for each user who ever saved the page, because the old `digest` has no new name.

**What SQL cannot do.** At 4.7 the private key of each account moves to another table, encrypted with a secret of the application, and at 5.0 the old column goes. `mig make` writes `drop column private_key`, and the proof is green. With that alone no old account could sign again. The way: migrate to 4.7.10, let the image of 4.7.10 run that one migration, migrate to 5.0.4. In front of the `drop column` stands a part in native SQL that raises an error while a key is left. It works: without the step of the application the run stops there, and all 41 keys are still in place.

**The upgrade.** 3.5.19 filled a database through its API, 40 people with 459 posts, polls, filters, lists and likes, and 20 of them with wishes of their own. Two ways to 5.0.4:

| | By MIG-Ace | By Mastodon itself |
|---|---|---|
| Time, PostgreSQL 17 | 1.6 s, the step of the application 4.1 s, 1.0 s | 4.1 s; 3 to 4 s of any such call are the start of Rails |
| Against the schema of a new database | no difference | four names of indexes and keys are others, and a sequence is left over |
| Rows | 3,322 compared, two tables differ: the key without a name, and `updated_at` of four rows of the log | |
| The newest server | serves; posts, likes, lists, filters, wishes read for 39 people; a new post, a like | the same numbers; no error in either log |

**Seen on the way, in Mastodon:** its clean-up of 4.7 deletes accounts without an address, and five foreign keys in four tables did not cascade at that point. If such an account had a collection, the migration would stop. I have read that, and not played it.

**Not ported:** the rows of the two former materialized views, which the application computes again; two-factor secrets, which Ruby encrypts anew (nobody in the filled database has one); the language code of Kurmanji; domains in capitals.

To play it again: `states.mjs`, `ready.mjs`, `fill.mjs`, `answers.py`, `../replay.mjs` with `ROWS=`, `upgrade.mjs`; about fifteen minutes with the images at hand.

## ThingsBoard

The fifth, of the middle size, a server for devices: v3.5.1 to v4.3.1.9, MIG-Ace 3b0138e to d1fccef. Its schema is in files of SQL for a new database; a second set of files and Java code upgrade one that exists. So each release says twice what the schema is, and nothing compares the two.

**The first hour.** `fill.mjs` starts 3.5.1 on an empty database and fills it through the API: two tenants, 80 devices that send 1,250 numbers, alarms, rule chains, firmware, logins of other providers, a customer of the public. Three things stood in the way:

1. Ten tables are partitioned, and the application makes the partitions while it runs. A database that MIG-Ace builds has none, so no test row goes in: [[2027-01-02-partitions-that-the-application-makes-leave-no-proof]]. Each got a default partition in `schema/`.
2. Views with `select *` [do not get the new column](2027-01-02-view-with-select-star-does-not-get-the-new-column.md). `named-views.mjs` writes the names.
3. The made-up rows are no JSON and no base64, where a later release reads such a text. Three edits of the file of the baseline, and `rows.yaml`.

**The history:** 243 parts from `mig make`, 39 by hand. `mig test` took 6 seconds at the start and 34 at the end.

| Step | `mig make` | By hand |
|---|---|---|
| 3.6.4 | 82 parts, 11 `todo`, ten of them for the default partitions | equal titles of customers; the kinds of alarm get their own table |
| 3.7 | 14 parts | a word becomes a number in the key of a table; `ts_kv_dictionary` became `key_dictionary`, found with its constraint and its sequence |
| 3.8.1 | 65 parts, 7 `todo` | three tables got another name, [written before `mig make`](2027-01-01-second-candidate-of-a-rename-is-dropped-without-a-question.md); one row of switches goes to each login |
| 3.9.1 | 29 parts, 2 `todo` | one more name; an app of two systems becomes two apps and a bundle |
| 4.0.2 | 27 parts, 1 `todo` | a switch becomes JSON |
| 4.1 | 2 parts | limits that say the same twice |
| 4.2.2.9 | 17 parts | nothing but the number of the version |
| 4.3.1.9 | 7 parts, 1 `todo` | the links of the calculated fields; [the table with one row](2027-01-01-no-way-through-the-proof-for-email-or-phone.md) without its index |

Two `todo` were the best help: "Copy the rows first if their values move", at `oauth2_params` and at `mobile_app.oauth2_enabled`. Both times they did.

**What the proof found in ThingsBoard.** Its upgrade to 3.6 fills the kinds of alarm with `insert into alarm_types select distinct tenant_id, type from alarm`. `alarm.tenant_id` may be empty, `alarm_types.tenant_id` may not, and the proof stopped at the made-up alarm without a tenant. I have not seen the application write such an alarm.

**What the proof did not find,** and the newest server did: with everything green the page of the domains answered `500 … "this.propagateToEdge" is null`. ThingsBoard adds `edge_enabled` with `default false` in its upgrade, and its schema for a new database has no default. `mig make` reads the second, so the old rows stayed empty. That column may be empty by the schema, and the application cannot bear it. One `update`. At Mastodon too a value for the rows that exist was what got lost.

**The upgrade.**

| | By MIG-Ace | By ThingsBoard itself |
|---|---|---|
| Steps | one script from 3.5.1 | nine images, one after the other: 3.6.0, 3.7.0, 3.8.1, 3.9.0, 4.0.0, 4.1.0, 4.2.0, 4.2.2.9, 4.3.1.9. Image 3.8.1 takes "3.5.1" as a version it knows and then stops in the middle of its work |
| Time, PostgreSQL 18 | 8 s, and 30 s in which the newest image loads its widgets | 303 s, 27 to 73 s for each image |
| Against the schema of a new database | no difference | 24 of 976 things: names, defaults, columns that may be empty, an index with another fill factor, two routines left over |
| Rows | 6,918 compared; of the tenants' own, every value is the same | |
| The newest server | serves: 80 devices, 240 numbers, 640 attributes, alarms, chains, dashboards, domains, apps; a new number, a new device; no error in its log | the same numbers |

What differs in the rows, all of it known: keys that an upgrade makes up (a bundle, the app for iOS and its secret, the cluster); the time until which a rule logs, one hour from the upgrade; five limits with the value 0 that Java writes into a profile, where the newest server reads a missing one as 0; the addresses for devices in the settings, and four templates and four rules for news of the edges, which Java writes in the upgrades of 2023 and 2024; and the widgets, which every version loads anew.

**Not ported:** those addresses, templates and rules, whose texts are in Java. So the two old tenants get no news when an edge goes off.

**For the host:** to PostgreSQL 15 and 16 this upgrade does not go: [[2027-01-02-statement-of-postgresql-18-is-written-for-an-older-one]], an identity column on a table with partitions.

To play it again: `states.mjs`, `../named-views.mjs`, `rest.py`, `fill.mjs`, `answers.py`, `../replay.mjs`, `upgrade.mjs`; about twenty minutes with the images at hand.

## For the showcase

Five projects are played, one of them large. **The proposal is Keycloak.**

- People who run software know it, and its upgrades are known to need care.
- MIG-Ace carries it honestly: the schema was right in every step, and every one of 2,287 rows was as by its own way.
- It has something to see: text that becomes numbers, a column that moves into a new table with its rows, 101 parts in one release, and a rolling upgrade with 7,896 requests while two versions served.
- Its licence, Apache 2.0, is that of an example here.
- What an honest page has to say as well: four moves of data that no comparison of schemas shows, and the one change [without a way](2027-01-01-wider-key-has-no-way-through-a-rolling-upgrade.md) through a rolling upgrade.

**The second choice is ThingsBoard**, up to 4.3.1.9, also Apache 2.0. Its story is shorter to tell: nine images and five minutes, or one script and eight seconds, and the same values. Three things speak against the first place: the partitions made at run time need a default partition that the project does not have, the newest releases are no longer under Apache 2.0 alone, and it was not played rolling.

**Mastodon has the best story**, because the proof finds on the first day what its team found after six weeks. It is under the AGPL, so its schema cannot stand in an example here. A page can tell it in words.

Too small for the first place: PetClinic, a good first page of a manual, and the sample of JHipster, whose history is none of a real database.

The year with Keycloak is played too, see its section. For the page it gives the better half of the story: what the proof held back before a customer saw it.
