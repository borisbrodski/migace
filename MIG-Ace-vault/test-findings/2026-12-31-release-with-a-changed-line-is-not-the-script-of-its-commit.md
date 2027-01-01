---
type: finding
date: 2026-12-31
commit: 877475d (product as of e4461cf)
spec: T7
severity: breaks an upgrade
status: corrected
---

# A release with a `changed` line: the script built from its commit has another fingerprint, and the next rolling upgrade refuses the database

## What I did

A second tree of releases, `tests/field/tree/story-2.mjs`, with rolling upgrades. For release 2.1.0 a snippet of an earlier release was edited, with `changed: <reason>`, as the page "Fixing mistakes" says. Then, as for every release: `mig test`, `mig release 2.1.0`, `mig compile`, commit and tag. An installation at 2.1.0, then the phase `start` of 2.2.0. PostgreSQL 18.7 (Podman), `mig` and the runner.

## What I expected, and why

The script of the commit of a release is the script of the release. So it was for the other 19 releases of both trees: `mig compile` after `mig release` gives the fingerprint that the release file has, and the script calls itself by the version, `-- @migace release 2.0.0`. The page of the commands says to run `mig release` "in your release build, after `mig test`, and commit the file it writes"; a team that builds what it ships from the tag does just this.

## What I saw

`mig release` recorded one fingerprint, and the commit of the release gives another:

```text
releases/2.1.0.yaml                 fingerprint: s1:c286ac39…
mig compile at the tag 2.1.0        fingerprint s1:4075419d…     -- @migace release after 2.1.0
```

The script of the tag names 2.1.0 as one of the releases before it. Its installations have `s1:4075419d…`, and 2.2.0 knows 2.1.0 only as `s1:c286ac39…`:

| The script of 2.1.0 was made | `start` of 2.2.0 |
|---|---|
| before `mig release` | done, 2 steps |
| after `mig release`, or from the tag | **refused** |

The first one has a flaw too: it was made before the release had its name. A database on which it ran calls itself "after 2.0.0" in `mig_meta`, and not 2.1.0.

```text
ERROR: The database is finished at s1:4075419d…. The phase start of this script, s1:e5c505bf…, runs on a database that is finished at a release which the script names as compatible, or that it has started itself. Compatible are the releases 1.1.0 (s1:44d733c4…), 1.2.0 (…), 1.3.0 (…), 2.0.0 (…) and 2.1.0 (s1:c286ac39…)
```

Nothing warned: `mig release`, `mig compile` and `mig test` of 2.1.0 ended well, and `mig test` proved 2.2.0 with a walk from 2.1.0. It is found at the installations, when 2.1.0 is out. The refusal changes nothing, and a full run, with the application stopped, goes through.

## How often

Every time, for a release that has a `changed` line. Tried again in `examples/bookshop`, with `mig compile`, `mig release 9.0.0`, `mig compile`:

| What the release has | Before, and in the release file | After |
|---|---|---|
| nothing special | `s1:33b0553f…` | the same |
| another `doc` in a released snippet, which needs no `changed` | `s1:50ea10c9…` | the same |
| an edited part with `changed` | `s1:2b4d6267…` | `s1:d998f16e…` |
| a renamed snippet with `changed` | `s1:8ba1f5bd…` | `s1:c00eb8c8…` |

## What I think the cause is

The script holds the reason, for the message "already done, in another version than this script has […] Changed: …". `mig release` moves the reason from the snippet into the release file and computes the fingerprint with it. The next `mig compile` does not find it in the snippet and writes the script without it. That is the only difference between the two scripts, but for the list of the releases, which follows from it.

Either the script of a release takes the reasons from its release file, or no reason is in the text of which the digest is made. In any case `mig compile` at a commit where nothing has changed since the release could compare the two fingerprints and say so.

A project that has shipped such a release already needs a way to name the other fingerprint as 2.1.0 too.

## The scenario as data

`STORY=./story-2.mjs node tests/field/tree/build-tree.mjs <folder>` says at 2.1.0 whether the two scripts differ. By hand: edit a part of a released snippet, add `changed: <reason>`, then `mig compile`, `mig release`, `mig compile`.

**Tried again on b268470, 2027-01-01:** right. The same tree built anew: for 2.1.0, with its `changed:` line, the release file, the script that the host got and `mig compile` at the tag have one fingerprint, `s1:35c553da…`; 2.2.0 is proven with a walk from it.
