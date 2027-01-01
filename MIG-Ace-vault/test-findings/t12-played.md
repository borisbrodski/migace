# T12 played: the manual to the letter

31 December 2026 and 1 January 2027, products from c956427 to 23414e6. Node 22.22.2, Java 21, PostgreSQL 15 to 18 in containers. The commands, pages and samples were played from the staged packages or a build of the commit, without the repository where a page does not name it.

**In short:** a person who follows a page gets there. Commands, options, links and the pages that hold an output from a run are right nearly without exception. What is wrong is of two kinds: a page that describes the design and does not say so (a warning about long locks, six settings, quick fixes, a snapshot), and a block for administrators that is older than the script. One upgrade breaks, and only a play of two pages one after the other showed it.

"Blocks" are those that can be typed. "Held" means that the project itself has a test which compares the page with a run; there I only looked at the sentences around it.

## The pages for developers

| Page | How it was played | Differences |
|---|---|---|
| Getting started | every block, in an empty container | [output that the tool does not print](2027-01-01-getting-started-shows-output-that-the-tool-does-not-print.md), [an index that nobody makes](2027-01-01-manual-promises-an-index-for-a-reference.md) |
| The complete example | as printed, and `mig make` behind it | two blocks that no command prints |
| Snippets, Statements, Data migrations, Test data, Native SQL | 68 promises as small projects, `manual/pages.mjs`; 60 hold | [quick fixes, and hints that are not there](2027-01-01-five-pages-promise-checks-that-do-not-exist.md); [no warning about locks](2027-01-01-warning-about-long-locks-does-not-exist.md); [a failed check names no rows](2026-12-28-failed-check-names-no-rows.md) |
| Actions | each in T4 and T10; the table of parameters | none left |
| Conditions | T4, `tests/field/conditions/`, and `ran … from` | `ran … from` is "designed"; no report of the two sides of a condition |
| Generated snippets | every `todo` made once, and 184 changes in [T10](t10-played.md) | see there |
| Moving columns | played in full | a sentence, [small things](2027-01-01-small-things-on-the-pages.md) |
| The proof loop | `manual/proof.sh`: three failures, rows that cannot be made, the newest release, a broken release, the signs of a baseline that is not settled | the first block is not the output |
| Releases and branches, Commands | `manual/branches.sh`: a hotfix picked to a branch, the merge, six paths, a shallow clone, the archive | none |
| Fixing mistakes, You shipped a mistake | T4, and held | none new |
| Views, functions and triggers | `manual/replaced.sh`: 19 upgrades under 260,000 calls | none failed, 17 ms at the longest. Two blocks are not the output |
| The desired schema | T5 and T8 for what is compared | the snapshot does not exist; the sentence on the digest |
| Running migrations | `manual/api.sh`: the Java API, a connection given back, nine starts at once | [two commands that fail](2027-01-01-two-commands-for-administrators-on-running-migrations-fail.md) |
| New and existing databases | T2, first install | `--adopt` is "designed"; [no way in on any page](2026-12-31-existing-database-has-no-way-in-on-any-page.md) |
| Zero-downtime changes | T3, T10; the table of safe changes, `manual/safe.mjs`, 24 cases | the verdict in `start` is the one of the page in all 24; one sentence below it is not so |
| Switching rolling upgrades | held; the special cases, `manual/ha-enable.sh` | none |
| Configuration | every setting in every place | [six settings are not built, and the first example stops](2027-01-01-configuration-describes-settings-that-are-not-built.md) |
| The Gradle plugin | every task on the sample, a second build, a `todo`, `--offline` with the tool installed | none. Not played: `downloadNode`, pnpm, a registry of one's own |
| Spring Boot, and its sample | the build, its next state, six starts: empty, `install`, `check`, an older and a newer application | none |
| The sample in plain Java | its README | [stops without rights](2027-01-01-plain-java-sample-stops-without-rights.md) |
| Editor support | [T13](t13-played.md), `editors/hover.mjs` | [no names behind a rename](2027-01-01-no-names-behind-a-rename-in-a-rolling-project.md) |
| Status, Compared with other tools, the two READMEs | read against what was played | [small things](2027-01-01-small-things-on-the-pages.md) |
| How MIG-Ace is tested, Glossary | read | none that I can judge |

## The pages for hosts

| Page | How it was played | Differences |
|---|---|---|
| Upgrading from a command line | all 31 blocks | [small things](2027-01-01-runner-small-things-at-the-command-line.md) |
| Running the script with psql | every block | [parameters](2027-01-01-three-parameters-of-the-script-are-not-checked.md), corrected. "Run the script as often as you like": [not before an archive](2027-01-01-script-sent-twice-locks-out-of-the-release-after-an-archive.md) |
| A first install, With the application stopped | every block | none left |
| The rights of the database users | every block, with two roles | [two gaps](2027-01-01-printed-rights-of-the-application-leave-two-gaps.md) |
| Messages | 29 of them made | none |
| The database is too old | `manual/too-old.sh`, eleven pasts of a database | [the dry run does not see it](2027-01-01-dry-run-does-not-see-a-database-that-is-too-old.md), [a script sent twice](2027-01-01-script-sent-twice-locks-out-of-the-release-after-an-archive.md) |
| An upgrade failed | T4, and held | none |
| Without downtime, Kubernetes, The values of the chart, Which address | T3, T6 and T7 in the cluster | see there |
| OpenShift | read | there is no OpenShift here |

## Not played

Windows and macOS. Everything that needs a published package or the network of a cloud. A container with nothing but the system was used for *Getting started* and the pages of the host, not for the samples.

All links of the 47 pages lead to a heading that is there, and every option in 183 commands is known to the tools (`manual/check.mjs`).
