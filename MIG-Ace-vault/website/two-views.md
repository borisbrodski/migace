---
type: guide
status: direction
---

# The two views of the documentation

The website shows MIG-Ace from two views ([M10.1](../specs/m10-1-two-views-of-the-documentation.md)): that of the developer who writes migrations, and that of the host who runs them. A page belongs to one view. Many topics are described twice, in other words and with another accent, and neither page is a copy of the other.

This table lists every topic that both views have, with its two pages. A test, `tools/website/two-views.test.ts`, reads it: both pages of a row must exist, each in its view, and they may share no more than three sentences word for word.

| Topic | The developer's page | The host's page |
|---|---|---|
| The whole path | [Writing migrations](/docs/developer/) | [What MIG-Ace does to your database](/docs/host/) |
| An upgrade without downtime | [Zero-downtime changes](/docs/zero-downtime/) | [An upgrade without downtime](/docs/host/upgrade-without-downtime/) |
| A new database | [New and existing databases](/docs/first-run/) | [The first install](/docs/host/first-install/) |
| Running the script on a database | [Running migrations](/docs/running-migrations/) | [Upgrading from a command line](/docs/host/command-line/) |
| A release with a mistake | [A release shipped a mistake](/docs/shipped-a-mistake/) | [An upgrade failed](/docs/host/upgrade-failed/) |
| The Helm chart | [MIG-Ace in the Helm chart of your application](/docs/helm-chart/) | [The values of the chart](/docs/host/chart-values/) |

## The rules of a page of the host

- It stands in `website/src/pages/docs/host/` and has `audience: host`.
- It uses the words of a database. The words of the developer, **snippet, part, MigQL, checksum, baseline, walk**, stand only inside code, such as a message of the runner, or where the page introduces the word: in bold, in the sentence that says what it is.
- It sends its reader to no page of the developer to understand a step. The last part of the page, "From the other side", may link there.
- Its commands and messages are real: see the journal of M10.1.
