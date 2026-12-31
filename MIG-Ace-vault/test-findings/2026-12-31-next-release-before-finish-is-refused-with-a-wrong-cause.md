---
type: finding
date: 2026-12-31
commit: 85223e8 (product as of 0c224df)
spec: T7
severity: misleads
status: in a spec
---

# The refusal of the phase `start` names a wrong cause: for an upgrade that is not finished, and for a release that is too old

## What I did

An installation at 1.0.0 gets `start` of 1.1.0. Before anybody runs `finish`, somebody runs `start` of 1.2.0. This is the ordinary mistake of a host with many installations.

The second case: an installation is finished at 1.3.0. The developers moved the HA baseline to 2.0.0 (`mig ha-baseline 2.0.0`) before they released 3.1.0. The host runs `start` of 3.1.0.

## What I expected, and why

The refusal is right: "A database takes the first step of another release only when the last one is finished" (page *Upgrade without downtime*). I expected the message to say just that: the upgrade to 1.1.0 is not finished, run its `finish`.

In the second case: 1.3.0 is too old for an upgrade without downtime to 3.1.0; go to 2.2.0 or 2.3.0 first, or stop the application.

## What I saw

```text
The database is started at 1.1.0 (s1:3b5c…). The phase start of this script, s1:9b63…, runs on a
database that is finished at a release which the script names as compatible, or that it has started
itself. Compatible are the releases 1.0.0 (s1:ce3e…) and 1.1.0 (s1:3b5c…); this database holds the
fingerprint of neither. It has run another script: one that was built before a release, or one that
no release file records. Two ways out: finish the upgrade before, with the phase finish of its
script; or upgrade with the application stopped, without a phase.
```

- The first sentence says the database is started at 1.1.0 with `s1:3b5c…`. The third one lists exactly this fingerprint and says that the database holds "neither".
- "It has run another script: one that was built before a release, or one that no release file records" is not true. 1.1.0 is an ordinary release with a release file. A host who believes it calls the developers about a wrong build.
- The right way out stands at the end, as the first of two.

The second case gets the same text:

```text
The database is finished at s1:df73…. […] Compatible are the releases 2.0.0 (s1:a9e9…), 2.1.0 (s1:4d0b…),
2.2.0 (s1:c80c…) and 3.0.0 (s1:3c7e…); this database holds the fingerprint of none of them. It has run
another script: one that was built before a release, or one that no release file records. Two ways out:
finish the upgrade before, with the phase finish of its script; or upgrade with the application stopped,
without a phase.
```

- 1.3.0 is a release with a release file. The message does not even give its name, only the fingerprint, though the database knows it (`release` in `mig_meta`).
- "Finish the upgrade before" leads nowhere: the first sentence says that the database is finished.
- The way that a host wants is missing: 1.3.0 → 2.2.0 → 2.3.0 → 3.2.0 works without downtime (installation `change-1-2`, and `skip` to the end). The page *A database that is too old for a release* describes such a way for archived snippets only.

## How often

Every time: 1.1.0 started, then 1.2.0 and 2.0.0; 2.0.0 started, then 2.1.0 and 3.0.0. The second case: 1.3.0 finished, then 3.1.0, in two rounds and once by itself.

## What I think the cause is

The sentence about the fingerprints is written for a database that is *finished* at something unknown, and is used for one that is *started* at a known release, and for one that is at a release behind the HA baseline, too.

## The scenario as data

`tests/field/tree/paths.mjs`, installation `stays-between`, the field `early`. The message is in the result under `early[].said`:

```text
node tests/field/tree/installations.mjs results.jsonl stays-between
```
