---
type: journal
date: 2026-12-24
milestones: [M10.1]
---

# M10.1 Two views: the two first pages

[M10.1](../specs/m10-1-two-views-of-the-documentation.md)-AC-08 says: build the two first pages, push, and stop for the review of the owner. That is done, and nothing else of M10.1 is.

## What is there

- **The host's first page,** `website/src/pages/docs/host/index.md`, `/docs/host/`: who it is for, what the developers hand over, what MIG-Ace does to a database, what it never does, the rights it needs, and the twelve pages of the path in the order of M10.1-AC-02, as a list without links, because the pages do not exist yet.
- **The developer's first page,** `website/src/pages/docs/developer/index.md`, `/docs/developer/`: who it is for, what is needed, and the path in the order of M10.1-AC-03, with a link to every page of today.
- Both have `audience` in their front matter, start with three sentences that say what the reader can do at the end of the path (M10.1-AC-07), and end with a link to the other view (choice 2). Both are in the navigation under "Start here", so that `npm run dev` in `website/` shows them. The website builds.

To look at them: `cd website && npm run dev`, then `/docs/host/` and `/docs/developer/`.

## Choices that the review should see

1. **The developer's first page is a new page, not "Getting started".** M10.1-AC-03 names "the first project" as the first page of the path. A page that says where the path leads and in which order its pages come is another thing than a walk through one change, and the host's path needs such a page too, so both views got one. "Getting started" is the first step behind it. If the owner wants "Getting started" itself to be the first page, the three sentences and the order move there, and this page goes.
2. **The host's page has no word of the list of M10.1-AC-06** (snippet, part, MigQL, checksum, baseline, walk), also not "part" in its everyday meaning, because the test that M10.1-AC-06 asks for will look for the word. The tables `mig_snippet` and `mig_part_run` carry these words in their names; the page says what they hold in other words: "every group of statements that belong together", "every attempt of every statement".
3. **Every fact of the host's page is on a page of today or in the code,** and was looked up: the seven tables of the ledger, the lock of a schema, `--install` for an empty schema, the parameter for another schema, the rights of the two database users, the session that comes back as it was. The page has no command line and no message yet; M10.1-AC-05 wants those taken from the code by the build, which belongs to the pages that follow.
4. **What the page does not say, because it could not be shown:** that MIG-Ace needs no superuser. A project's own native SQL can need anything.

## Not done, by the spec

`audience` on every page with its test, the navigation with two paths, the start page with both paths, the table `website/two-views.md`, the test against copied sentences, the list of words as a test, and the eleven other pages of the host.

## 25 December: the frame for the two paths

The owner agreed to the two first pages (question 146). Built since, before the other pages of the host are written:

- **Every page says whose it is** (AC-01): `audience: developer`, `host` or `both` in its front matter, and `tools/website/pages.test.ts` fails for a page without it, for a page that is not in the navigation once, and for a page of the host outside `website/src/pages/docs/host/`.
- **The navigation has the two paths and a shared part** (`website/src/lib/nav.ts`). The sidebar of a page shows the shared part and the path of that page; the other path stands as one line, "The other side". The links to the page before and behind stay inside the path. The path of the developer has the order of AC-03.
- **The pages for Kubernetes and OpenShift moved** to `/docs/host/kubernetes/` and `/docs/host/openshift/`, with a redirect from the old addresses. They are not written again yet: nine sentences of the Kubernetes page were changed so that it keeps the rules of a page of the host.
- **Both starts offer both paths** (AC-07): the start page of the website in its first section, and "How MIG-Ace works" with the question of the spec before its first heading.
- **The rules of a page of the host as tests** (`tools/website/two-views.test.ts`): no word of the list of AC-06 outside code, unless the page introduces it in bold in that sentence; no link to a page of the developer before the part "From the other side"; and for every row of the new table [`website/two-views.md`](../website/two-views.md) both pages exist and share no more than three sentences of eight words or more (AC-04). The table has two rows; it grows with the pages.

Choice: "explains it in the same sentence" (AC-06) is tested as "introduces it in bold in that sentence". A test cannot judge an explanation; it can find the place where a word is introduced.

The order from here: [M7.18](../specs/m7-18-a-release-with-a-mistake.md) and [M9.6](../specs/m9-6-the-runner-as-a-command-of-a-host.md) each add a page to the path of the host and change what a host types, so the other pages of the host are written after them.

