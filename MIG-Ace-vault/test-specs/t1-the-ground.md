---
type: test-spec
status: open
---

# T1 The ground

## Goal

Everything the other test specs stand on exists, can be made again with one command, and has numbers of a quiet system to compare with.

**A correction of 29 December.** The sample application did not fit the schema of the bookshop when this was written; the tester found it. The coder grows the sample to the bookshop (M7.25-AC-07). Until that is done, the items 1 to 3 are made and the items 4 and 5 wait; [The next session](next-session.md) says when.

## What to make, under `tests/field/`

1. **`ground/setup.sh`:** checks what the computer has (Docker, kubectl, helm, a JDK, Node, PostgreSQL 15 or newer) and says what is missing. It installs nothing by itself.
2. **The grown bookshop.** A script that fills a bookshop database of a given release with rows that look real: about 1,000,000 order items, 250,000 orders, 100,000 customers, 50,000 books, 200,000 reviews; and a small variant with a hundredth of it. The same seed gives the same rows. Rows include what real data has: empty values where the schema allows them, the longest texts, the largest numbers, texts with quotes, backslashes, line breaks and letters of several scripts, dates at the edges, customers without orders, books without reviews.
3. **Releases to upgrade between.** The bookshop has 1.0.0 to 1.2.1. Make, by script, a line of further releases of a copy of the bookshop, each with a few snippets of the kinds that T2 and T3 need, with rolling upgrades switched on by `mig ha enable` from the release you choose. Every release is built with `mig release` and its artifacts are kept, so that an old version can be installed again at any time.
4. **The load.** A small program that plays the users of the sample application against its HTTP interface: a steady rate of reads and writes that you set, a mix that touches every table, and a record of every request with its time, its duration and its result. It never stops by itself during an upgrade, and it does not retry: an error is recorded as an error.
5. **The measure.** From such a record: the share of failed requests, the durations at the middle, the 95th and the 99th hundredth, and the longest stretch of time without a successful write, each for a window that you name.

## What to find out and write down

- The numbers of a quiet system, for the small and the grown bookshop, at three rates of load, as `test-findings/t1-quiet-system.md`. Everything later is compared with them.
- How long an install and each upgrade between your releases take without load.
- Whatever in this setting up did not work as the website says is a finding.

## Done when

`tests/field/ground/` makes all of it from nothing on your computer, twice in a row with the same result, and the note of the quiet system is written.
