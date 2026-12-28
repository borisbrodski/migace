---
type: journal
date: 2026-12-27
---

# M10.1: three more pages of the host, written from a real run

After M9.6 the runner has commands that a host can type, and a test that types them on a real PostgreSQL. So three pages of the path of the host could be written from what really happens:

| Page | File |
|---|---|
| The first install | `website/src/pages/docs/host/first-install.md` |
| An upgrade with the application stopped | `website/src/pages/docs/host/upgrade-stopped.md` |
| An upgrade without downtime | `website/src/pages/docs/host/upgrade-without-downtime.md` |

With "Upgrading from a command line" (M9.6) and "An upgrade failed" (M7.18) the path of the host now has eight pages. Its order in the navigation: the first page, the command line, the first install, the upgrade with the application stopped, the upgrade without downtime, Kubernetes, OpenShift, an upgrade that failed. The command line stands before the three pages that use it; M10.1-AC-02 lists "every step by hand" later, and M9.6-AC-15 asks for the command line as the first of the ways by hand, before the cluster.

## How the pages stay true (M10.1-AC-05)

The criterion asks that every command and message on a page of the host is real, with the texts of messages taken from the code by the build of the website. What is built is another way to the same end: a block of a page that a run stands behind has the comment `<!-- from the run of the download -->` before it, and `tests/samples/runner-download.test.ts`, which runs in the workflow on the three systems, finds the command of every such block among the commands that it typed and the lines of the block in what that command printed, in their order. 25 blocks of four pages are held this way. The address of the database, its user, the name of the connection, the folder and the digits of a fingerprint may differ.

A page that goes out of step fails that test, as the build of the website would. A message is still typed once, by the one who writes the page. Whether that is enough for the criterion is a question for the owner: question 158.

## What the run found, while the pages were written

Each was seen in the transcript before it was written into a page:

- **A schema with tables of somebody else:** `status` listed the steps of the script as "to run" there. The script refuses such a schema and changes nothing in it. `status` says that now, lists no step and sends no query.
- **Between the two phases both versions pass their check.** The test asks with the files of the new release and with the script of the release before.
- **After the phase `finish` the version before is shut out.** Its check fails. Its message ends with "Run the migration script of this build first.", which is the wrong advice for an older build on a newer database: its script changes nothing there. The check knows only the fingerprint of its own build, so it cannot tell older from newer. Not changed; question 159.

## Left for M10.1

The pages of the path that do not exist yet: a database that is older than the oldest release the script supports; the messages of the runner and of the check, each with what to do; the rights in the database and in the cluster as a page of its own (they are a section of the first page today); the settings of the chart as a page of its own (a section of the Kubernetes page today); and the developer's page for the Helm chart.

## The start of the extension on macOS, after question 140 was closed

Question 140 was closed on 2026-12-27: the limits of the test stay, 2 seconds on Linux and Windows and 4 on macOS, because the measured time was acceptable. The times it was decided on were 1.9 and 2.5 seconds on macOS. In the seven runs of the workflow from 2026-12-25 to 2026-12-27 the same test measured on macOS:

| Run of the commit | Start of the extension on macOS |
|---|---|
| `95940b2` | 2,808 ms |
| `a802c99` | 4,518 ms, failed |
| `e3fb398` | 1,125 ms |
| `9e73889` | 5,711 ms, failed |
| `bc4fea2` | 1,958 ms |
| `a06aabc` | 1,993 ms |
| `87d6e70` | 5,128 ms, failed |

Three of seven are over the limit, with no change of the extension or of the language server between them. On Linux and Windows the test passed in every one of these runs. The job was run again each time and passed then. The limit was not changed, because it is decided; the numbers go back to the owner as question 160.

## 28 December: the page about rights

`website/src/pages/docs/host/rights.md` is the tenth page of the path: the rights in the database (the user that migrates, the user of the application, a user that only looks, the lock of a run) and in a cluster (the account of the chart, the pods). It gathers what stood in a section of the first page, in the page for Kubernetes, and what M7.21 found for a dry run: a user that may only read can make one, and one without the right for temporary objects is told how to get it. `migql/test/server/dry-run-on-server.test.ts` plays that user on a real PostgreSQL; the statements of the page that create it are those of the test, and the message is the one of the script, with the names of the bookshop in it. The message is typed once, as on the other pages (question 158).

Left: a database that is older than the oldest release the script supports; the messages of the runner and of the check; the settings of the chart as a page of its own; the developer's page for the chart; the settings of the connection.

## 28 December: the chart, for the developer and for the host

Two pages, one topic, and a new row in `website/two-views.md`:

- `website/src/pages/docs/helm-chart.md`, for the developer: the three additions to the chart of an application (the dependency, the template that includes the library chart, the pod template), the name of the setup, the image, the two values that a release build sets, the check of the marks at the start of the application, the two files of values of the example, and the way without Helm.
- `website/src/pages/docs/host/chart-values.md`, for the host: the table of every value, which stood in the page for Kubernetes, what changes from release to release, the address of the database, and the two ready sets of values, as a table from the comments of `values-automated.yaml` and `values-manual.yaml`.

The page for Kubernetes keeps its example of the values and points to the list. It still shows the two templates, which are the developer's; they stay until the owner has read the new pages, because that page was written as one piece from the report of M7.14.

Nothing of these two pages is held against a run: they describe files of the chart. The tests of `tools/kubernetes/` render the example.

Left: a database that is older than the oldest release the script supports; the messages of the runner and of the check; the settings of the connection.

## 28 December: a database that is too old

`website/src/pages/docs/host/database-too-old.md`: why a release has a limit, the message of the script, and the way through the release that the message names. The message is the one of `archivedSections` in `databases/postgresql/src/script.ts`, which `migql/test/script/archive.test.ts` holds word for word; the page shows it with a release named. Two sentences rest on what other tests show and no test of their own: that the version before still serves after such a stop (a run that starts no step leaves no mark, M7.19), and that an application of the new release does not start there (its check finds another fingerprint).

Left: the messages of the runner and of the check, each with what to do; the settings of the connection, which wait for the answer about a pooler (question 163).

## 28 December: the messages, held against the code

`website/src/pages/docs/host/messages.md` lists the messages with which an application refuses to start (the check, `MigAceCheck`) and with which a run stops before it changes anything (the script), each with what it means and what to do: 16 messages in seven groups.

This page takes M10.1-AC-05 by its word in another way than the build of the website: a block with the comment `<!-- a message of MIG-Ace -->` before it is read by `tools/website/messages.test.ts`, and every piece of its text between two placeholders `…` must stand in the sources of the check, of the runner or of the script, where a text that the code puts together from pieces counts as one text. So a message that is reworded in the code fails the test of the page in the fast stage, on every computer. A name, a fingerprint and a place are placeholders. This goes into question 158 as a second way beside the blocks that a run stands behind.

Not on the page, each for a reason: the messages of a refused phase, which the script puts together from many pieces and which the page "An upgrade failed" shows from a real run; the messages about a pod whose marks are wrong, of which one stands for four; and the message of a check inside a transaction of the caller, which is the developer's.

The page says for the message "is not at the state of this application" that the application may be the older one, and what to do then. The message itself still ends with "Run the migration script of this build first.", which is question 159.

Left of M10.1: the settings of the connection, which wait for the answer about a pooler (question 163), and the owner's reading of the pages.
