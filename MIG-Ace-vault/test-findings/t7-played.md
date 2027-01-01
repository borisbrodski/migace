# T7 played — a tree of releases, many installations, all of it under load

# Round of 31 December 2026

**Engine: rootless Podman 4.9.3, not Docker.** PostgreSQL 15 to 18 from the official images, 768 MB each, `fsync=off`. Commit e2daf2d, product as of 0c224df (with M7.31). Every installation was moved by a host with `migace-runner start` and `finish`; five more installations [ran in the cluster](#five-installations-in-the-cluster-with-the-chart).

## For the owner

- **No client ever failed.** 37 installations, 97 moves: 87 upgrades and 10 refusals; 43,433 requests, 0 failed; 53,054 values read by the other release; the longest start 406 ms, the longest finish 399 ms; 1 move with a check that does not hold.
- An earlier round with the product of c53057b, the 30 installations without a special event, had the same result: 73 upgrades and 9 refusals, 34,506 requests, 0 failed. One more move did not count: my tool ended it.
- **One check did not hold:** `stays-between`, see [the old script without phases](2026-12-31-old-script-without-phases-says-up-to-date-in-an-upgrade.md). It misleads; it damages nothing.
- **M7.31 does what this spec asks.** 1.3.0 to 3.0.0, which lacks the correction: "This database has run the snippet 20260302-0900-discount, which this script does not have", with both releases by name. An older release: "which is older", and no way back. With the product before M7.31, the same moves were refused with a list of fingerprints and no snippet.
- **What cost work was the tree, not the upgrades.** Twelve times the proof or a `todo` needed a hand; four findings came out of it (below).
- **Again with part one of M7.28** (product as of c0b5d4a, the tree built anew with it, up to 3.4.0): 45 installations, 107 upgrades and 15 refusals; 49,480 requests, 0 failed; 63,710 values read by the other release; the longest start 395 ms, the longest finish 405 ms. The same one check of `stays-between` does not hold. Two moves on PostgreSQL 16 were slow, with 99 of 100 requests of one release within 120 and 78 ms where 5 to 8 are usual; other plays of mine used the computer then. Played again, three and two times, they were as fast as the rest.
- **Again with M7.30 and part two of M7.28** (product as of e4461cf, the tree built anew): the same 45 installations, 107 upgrades and 15 refusals; 49,597 requests, 0 failed; 63,756 values read by the other release. Only the known check of `stays-between` does not hold.
- **Again with parts three and four of M7.28** (product as of d8131a7, both trees built anew): 65 installations, 156 upgrades and 21 refusals; 72,579 requests, 0 failed; 91,166 values read by the other release; the longest start 471 ms, the longest finish 425 ms. The known check of `stays-between` does not hold. A second one did not hold once: `start` by the wrong address, through the pooler, had run three parts before it stopped. I repeated that installation twelve times, and nothing was changed in any of them. In all 13 no request failed, and `start` by the right address went through.
- **Again with M7.32 up to AC-17** (product as of b7063b8, both trees built anew): 65 installations, 156 upgrades and 21 refusals; 72,785 requests, 0 failed; 91,240 values read by the other release; the longest start 477 ms, the longest finish 465 ms. **For the first time every check holds.** `stays-between` does, where the start of the old script without phases went through before; and `start` through the pooler is refused before it sends anything, and leaves no lock.
- **With both versions writing the very column that changes,** three findings: see [the last section](#both-versions-write-the-column-that-changes).

What this does not show: the tables are small (60 to 1,500 rows each, plus what the clients write), and the load is 40 to 80 requests a second for each release. A part that takes minutes on a large table is the business of T3.

## The tree

```text
1.x   1.0.0 ── 1.1.0 ── 1.2.0 ─────────── 1.3.0
                 │         ╲                 ╲
2.x              └─ 2.0.0 ── 2.1.0 ─────────── 2.2.0 ── 2.3.0
                               │                  ╲        ╲
3.x                            └─ 3.0.0 ─────────── 3.1.0 ── 3.2.0
```

| Release | What its commits changed |
|---|---|
| 1.0.0 | the bookshop; rolling upgrades are switched on after it |
| 1.1.0 | `customer.notes` with an index; the table `supplier` and `book.supplier_id` that refers to it |
| 1.2.0 | `review.headline`; a default for `book.stock` |
| 1.3.0 | the correction: `order_item.discount_cents` with a default and a check; an index on `orders.created_at` |
| 2.0.0 | `book.author` renamed to `written_by`; `orders.ship_by` dropped; `orders.currency`, mandatory with a default |
| 2.1.0 | merge of 1.2.0; the view `v_currency_totals` |
| 2.2.0 | merge of 1.3.0, whose snippets sort before those that 2.1.0 has shipped; a data part in portions; a check on `book.title` |
| 2.3.0 | a unique constraint on `order_status.label`; the table `reminder`, and a part with a `when` |
| 3.0.0 | `review.customer_id` renamed to `reviewer_id`, with its foreign key; `customer.email` becomes mandatory after a fill |
| 3.1.0 | merge of 2.2.0; the table `publisher` and `book.publisher_id`; the HA baseline moves to 2.0.0 |
| 3.2.0 | merge of 2.3.0; `customer.notes` dropped with its index |
| 3.3.0 | the view `v_order_summary`; the table `reminder` dropped; `orders.discount_code` |
| 3.4.0 | the view `v_currency_totals` dropped; `review.headline` renamed to `title`; the baseline moves to 2.0.0, and `mig archive` |

Built by `tests/field/tree/build-tree.mjs` from `story.mjs`, with `mig make`, `mig test` and `mig release` for each. All four merges were clean for MIG-Ace. The picture shows the tree up to 3.2.0; 3.3.0 and 3.4.0 follow on the same line. What it lacks is in the second tree, below.

## A second tree: a table split and joined, a changed function, an archive on the lower line

`tests/field/tree/story-2.mjs` and `paths-2.mjs`, product as of e4461cf, for what the first tree lacks.

```text
1.x   1.0.0 ── 1.1.0 ── 1.2.0 ───────────── 1.3.0 (archived up to 1.1.0)
                 │         ╲                   ╲
2.x              └─ 2.0.0 ── 2.1.0 ───────────── 2.2.0
```

| Release | What its commits changed |
|---|---|
| 1.1.0 | split: `orders.ship_by` gets the table `shipment`; a data part in `start`, and a second one in `finish` for what the old release wrote meanwhile |
| 1.2.0 | the function of the trigger under a new name, and the trigger that calls it; an index on `customer.email` |
| 1.3.0 | the HA baseline and the baseline moved to 1.1.0, two snippets archived; `customer.phone` |
| 2.0.0 | `customer.email` renamed to `mail` |
| 2.1.0 | 1.2.0 merged: its index stands on a column that this line has renamed |
| 2.2.0 | 1.3.0 merged with its archive and a conflict in `schema/`; joined: `shipment` goes back into `orders.ship_by`, and the table goes |

**20 installations on PostgreSQL 15 to 18: 49 upgrades and 6 refusals; 24,351 requests, 0 failed, the longest 9 ms; 27,386 values read by the other release. All checks hold.** Two checks were added for this tree and tried against damage: after the split every order with a day has a shipment, also those that the old release wrote while `start` ran; after the join the day of the last shipment stands in the order.

What the developer met:

- **The merge that git calls clean and that is not:** `mig test` says first that `schema/` names a column that is not there, then that 2.0.0 cannot run the part of 1.2.0, each with file, line or part. The way out had to be found: `when: column customer.email exists` with a `changed` line on the snippet of 1.2.0, and the index under the new name as a snippet of its own. The page "Releases and branches" says that branches merge without ceremony and does not have this case.
- **That `changed` line then broke the next upgrade:** [the script of a release with one is not the script of its commit](2026-12-31-release-with-a-changed-line-is-not-the-script-of-its-commit.md). The numbers above are from the script made before `mig release`.
- **The first text of the split was wrong, and the proof found it:** it took the number of the order for the number of the shipment, and the rows of the new release have such numbers too.
- **The archive on the lower line** needed the HA baseline moved first, as the message says, and came through the merge without a hand.

## Five installations in the cluster, with the chart

`tests/field/tree/cluster/in-cluster.mjs`, kind with Kubernetes 1.34 in rootless Podman, one node with 4 GB, product as of e4461cf. The mock application of each release is an image with the runner and the script of that release. The example chart of MIG-Ace brings it, with nothing changed but its values. The application makes the start check of MIG-Ace before it opens its port, and each of its three pods makes its own load, 30 requests a second, until the cluster takes it away. Pods run under the level "restricted"; the way `manual` has the three users of `values-manual.yaml`. `finish` is the CronJob of the chart, or the runner by hand with `manual`. All the other installations on this page were moved by a host.

| Installation | PostgreSQL | `migace.start` | Move | Requests | Failed | Longest request | Values compared | Pods replaced in |
|---|---|---|---|---|---|---|---|---|
| pods | 18 | `init-container` | 1.0.0 → 1.1.0 | 6,420 | 0 | 26 ms | 9,215 | 30 s |
| | | | 1.1.0 → 2.0.0 | 4,955 | 0 | 71 ms | 16,591 | 19 s |
| | | | 2.0.0 → 2.3.0 | 5,287 | 0 | 8 ms | 24,564 | 21 s |
| job | 17 | `job` | 1.2.0 → 2.1.0 | 5,179 | 0 | 50 ms | 7,967 | 20 s |
| | | | 2.1.0 → 3.1.0 | 4,922 | 0 | 11 ms | 16,181 | 18 s |
| by-hand | 16 | `manual` | 2.0.0 → 2.3.0 | 5,257 | 0 | 48 ms | 8,043 | 21 s |
| | | | 2.3.0 → 3.2.0 | 6,571 | 0 | 44 ms | 18,580 | 32 s |
| to-the-end | 15 | `init-container` | 3.0.0 → 3.3.0 | 5,383 | 0 | 25 ms | 8,562 | 22 s |
| | | | 3.3.0 → 3.4.0 | 5,431 | 0 | 197 ms | 19,232 | 22 s |
| refused | 18 | `job` | 1.3.0 → 3.4.0, refused | 5,373 | 0 | | | |
| | | | 1.3.0 → 2.2.0 | 6,272 | 0 | 53 ms | 17,238 | 28 s |
| | | | 2.2.0 → 3.2.0 | 6,278 | 0 | 95 ms | 26,891 | 29 s |

**67,328 requests, 0 failed.** After each of the 11 moves every value that a pod of any release had written last was there (values of earlier moves are compared again), the schema was that of a fresh install, nothing was left behind, and no pod had been restarted. The first release has no phases yet and was installed with `migace.rolling=false`; the first rolling upgrade from it goes through like the others.

**Played again on 1 January 2027, product as of 22c694d** (M7.40-AC-01 to AC-09), with a tree built by that product: the same five installations and 12 steps, 11 moves and the refusal. 62,213 requests, 0 failed, the longest 248 ms; 158,966 values compared, all there; pods replaced in 19 to 33 s.

**The refusal:** the Job of `start` fails, `helm upgrade` ends with an error, and the three pods of 1.3.0 go on without a lost request. Then I followed the message and ran 3.4.0 in full, which is refused as "too old", and replaced a pod of 1.3.0: it [does not come up again](2026-12-31-too-old-locks-out-the-version-that-serves.md).

The driver was tried against itself (`SPOIL=1`): it reports a changed value, a failed request and a foreign index. One play each. The rows of the shop are few here; the million is in [T3](t3-played.md).

## The findings of this round

| Finding | Where |
|---|---|
| [the old script without phases says "up to date" in the middle of an upgrade](2026-12-31-old-script-without-phases-says-up-to-date-in-an-upgrade.md) | moving |
| [the next release before `finish` is refused with a wrong cause](2026-12-31-next-release-before-finish-is-refused-with-a-wrong-cause.md) | moving |
| [a new reference column has no way through the proof](2026-12-31-new-reference-column-has-no-way-through-the-proof.md) | building; **breaks an upgrade**: 3.1.0 takes no 1.x |
| [`mig make` does not write `phase: finish`](2026-12-31-make-does-not-write-phase-finish.md) | building |
| [a longer varchar goes in a circle](2026-12-31-longer-varchar-goes-in-a-circle.md) | building |
| [the merge of two branches ends at equal slugs](2026-12-31-merge-of-two-branches-ends-at-equal-slugs.md) | building |

## What was checked for every move

The clients of the old release run before `start`, during it, and next to those of the new release; then the old ones stop, and `finish` runs under the load of the new ones. Each client is generated from the schema of its release and knows nothing else (`client.mjs`).

1. and 2. No failed request of either release, and none that waited longer than five seconds.
3. Between the phases, every value that one release wrote last is read through the columns of the other, renamed ones too.
4. After `finish` every written value is there, and a checksum of each column of the rows that no client touched is the same.
5. The catalog is that of a fresh install of the release. So two installations at the same release are the same, whatever way they came.
6. The ledger has the two runs of the move and no others, and nothing with the prefix of MIG-Ace is left behind.
7. `migace-runner check` of both releases answers before `start`, between the phases and after `finish` as the manual says. A refusal names its cause, changes nothing, and the old release goes on.

The checks were tried against themselves: values changed between the phases, and a changed row, a dropped rule, an index too many and a false ledger after `finish` (`SPOIL=between`, `SPOIL=after`). Checks 3 to 6 noticed. 1, 2 and 7 were not tried in this way.

## The special ones

| Installation | What happened to it |
|---|---|
| rolled-back | between the phases the new release goes away, the old one works alone for a while, then the new one comes back; two moves, both with a renamed column |
| stays-between | between the phases, `start` of later releases (refused) and of the release before |
| finish-fails | a book without a title, which the check of 2.2.0 cannot take: `finish` stops, the new release goes on, the old one cannot start any more; the row is repaired, `finish` again |
| start-fails | a rule of the administrator refuses the filled notes: `start` stops, the old release goes on; the rule is taken away, `start` again |
| by-hand | indexes and a table of the administrator, two of the indexes on columns that go; and an index of MIG-Ace that somebody dropped |
| pooled | the applications go through PgBouncer 1.26.2 in transaction mode, the migration to the server itself |
| pooled-wrong-address | `start` through the pooler first: it stops with a raw error (`unrecognized configuration parameter "migace.run_schema"`; in a try before, `schema "pg_temp" does not exist`) and changes nothing in most plays (in 1 of 13 later ones three parts had run before it stopped), and [its session keeps the lock](2026-12-31-retry-waits-for-a-lock-left-in-the-pooler.md); after that session was ended by hand, the right address |

"(not 2.1.0)" is a move that had to be refused, and was.

| Installation | PostgreSQL | Seed | Moves | Requests old / new | Failed | Longest wait | Result |
|---|---|---|---|---|---|---|---|
| line-1 | 18 | 100 | 1.0.0 → 1.1.0 → 1.2.0 → 1.3.0 | 567 / 566 | 0 | 7 ms | all checks hold |
| jump-2 | 18 | 104 | 2.0.0 → 2.3.0 | 189 / 191 | 0 | 7 ms | all checks hold |
| early-2 | 18 | 108 | 1.1.0 → 2.0.0 → 2.1.0 | 382 / 379 | 0 | 7 ms | all checks hold |
| unmerged-3 | 18 | 116 | 1.3.0 (not 3.0.0) (not 3.1.0) → 2.3.0 → 3.2.0 | 726 / 380 | 0 | 8 ms | all checks hold |
| first-to-3 | 18 | 112 | 1.0.0 → 3.0.0 → 3.2.0 | 383 / 384 | 0 | 8 ms | all checks hold |
| back-3 | 18 | 120 | 3.0.0 (not 2.1.0) (not 2.3.0) → 3.1.0 | 534 / 193 | 0 | 7 ms | all checks hold |
| line-3-more-rows | 18 | 202 | 3.0.0 → 3.1.0 → 3.2.0 | 762 / 772 | 0 | 9 ms | all checks hold |
| rolled-back | 18 | 301 | 1.1.0 → 2.0.0 → 3.0.0 | 384 / 376 | 0 | 8 ms | all checks hold |
| stays-between | 18 | 302 | 1.0.0 → 1.1.0 → 2.0.0 | 381 / 440 | 0 | 24 ms | **1.1.0**: 7 start check and refusals |
| finish-fails | 18 | 303 | 2.1.0 → 2.2.0 → 2.3.0 | 384 / 497 | 0 | 8 ms | all checks hold |
| start-fails | 18 | 304 | 2.1.0 → 2.2.0 → 2.3.0 | 492 / 381 | 0 | 38 ms | all checks hold |
| by-hand | 18 | 305 | 1.1.0 → 2.0.0 → 2.2.0 → 2.3.0 | 567 / 568 | 0 | 12 ms | all checks hold |
| pooled | 18 | 306 | 1.1.0 → 2.1.0 → 3.0.0 | 380 / 379 | 0 | 7 ms | all checks hold |
| pooled-wrong-address | 18 | 307 | 1.0.0 → 1.3.0 | 206 / 189 | 0 | 7 ms | all checks hold |
| line-2 | 17 | 101 | 2.0.0 → 2.1.0 → 2.2.0 → 2.3.0 | 570 / 569 | 0 | 6 ms | all checks hold |
| jump-3 | 17 | 105 | 3.0.0 → 3.2.0 | 192 / 189 | 0 | 6 ms | all checks hold |
| late-2 | 17 | 109 | 1.2.0 → 2.1.0 → 2.3.0 | 380 / 379 | 0 | 6 ms | all checks hold |
| unmerged-2.2 | 17 | 117 | 2.2.0 (not 3.0.0) → 3.1.0 | 361 / 188 | 0 | 6 ms | all checks hold |
| 2-to-3 | 17 | 113 | 2.1.0 → 3.0.0 → 3.2.0 | 382 / 382 | 0 | 6 ms | all checks hold |
| long-way | 17 | 121 | 1.0.0 → 1.1.0 → 2.0.0 → 2.1.0 → 3.0.0 → 3.1.0 → 3.2.0 | 1143 / 1140 | 0 | 7 ms | all checks hold |
| change-1-2-more-rows | 17 | 203 | 1.3.0 → 2.2.0 → 2.3.0 | 763 / 758 | 0 | 8 ms | all checks hold |
| change-1-2 | 16 | 106 | 1.3.0 → 2.2.0 → 2.3.0 | 376 / 382 | 0 | 6 ms | all checks hold |
| line-3 | 16 | 102 | 3.0.0 → 3.1.0 → 3.2.0 | 383 / 379 | 0 | 6 ms | all checks hold |
| first-to-2.3 | 16 | 110 | 1.0.0 → 2.3.0 → 3.2.0 | 385 / 384 | 0 | 6 ms | all checks hold |
| 2.0-to-3.1 | 16 | 114 | 2.0.0 → 3.1.0 → 3.2.0 | 382 / 379 | 0 | 6 ms | all checks hold |
| back-1 | 16 | 118 | 1.2.0 (not 1.1.0) → 1.3.0 (not 1.0.0) | 530 / 189 | 0 | 6 ms | all checks hold |
| long-way-2 | 16 | 122 | 1.0.0 → 1.1.0 → 1.2.0 → 1.3.0 → 2.2.0 → 2.3.0 → 3.2.0 | 1139 / 1137 | 0 | 7 ms | all checks hold |
| line-1-more-rows | 16 | 200 | 1.0.0 → 1.1.0 → 1.2.0 → 1.3.0 | 1135 / 1135 | 0 | 8 ms | all checks hold |
| long-way-more-rows | 16 | 204 | 1.0.0 → 1.1.0 → 2.0.0 → 2.1.0 → 3.0.0 → 3.1.0 → 3.2.0 | 2276 / 2267 | 0 | 8 ms | all checks hold |
| jump-1 | 15 | 103 | 1.0.0 → 1.3.0 | 190 / 190 | 0 | 6 ms | all checks hold |
| change-2-3 | 15 | 107 | 2.3.0 → 3.2.0 | 191 / 187 | 0 | 6 ms | all checks hold |
| unmerged | 15 | 115 | 1.3.0 (not 2.1.0) → 2.2.0 | 362 / 190 | 0 | 6 ms | all checks hold |
| 1-to-3 | 15 | 111 | 1.2.0 → 3.0.0 → 3.1.0 → 3.2.0 | 576 / 570 | 0 | 6 ms | all checks hold |
| back-line | 15 | 119 | 2.1.0 (not 1.3.0) (not 1.2.0) → 2.2.0 | 531 / 190 | 0 | 6 ms | all checks hold |
| skip | 15 | 123 | 1.1.0 → 1.3.0 → 2.3.0 → 3.2.0 | 570 / 574 | 0 | 7 ms | all checks hold |
| line-2-more-rows | 15 | 201 | 2.0.0 → 2.1.0 → 2.2.0 → 2.3.0 | 1140 / 1140 | 0 | 8 ms | all checks hold |
| long-way-2-more-rows | 15 | 205 | 1.0.0 → 1.1.0 → 1.2.0 → 1.3.0 → 2.2.0 → 2.3.0 → 3.2.0 | 2276 / 2270 | 0 | 9 ms | all checks hold |


### The installations that go to 3.4.0

Played first with the product as of 0c224df, and again in the round with c0b5d4a, with the same result.

| Installation | PostgreSQL | Way | Checks |
|---|---|---|---|
| whole-tree | 18 | 1.0.0 → 1.1.0 → 2.0.0 → 2.1.0 → 2.2.0 → 2.3.0 → 3.2.0 → 3.3.0 → 3.4.0 | all hold |
| end-of-3 | 18 | 3.2.0 → 3.3.0 → 3.4.0 | all hold |
| jump-end | 17 | 2.0.0 → 3.4.0 | all hold |
| 2.3-to-end | 16 | 2.3.0 → 3.4.0 | all hold |
| 3.0-to-end | 15 | 3.0.0 → 3.3.0 → 3.4.0 | all hold |
| too-old-1.1 | 17 | 1.1.0 (not 3.4.0) → 2.0.0 → 3.4.0 | all hold |
| too-old-1.2 | 16 | 1.2.0 (not 3.4.0) (not 2.0.0) → 2.1.0 → 3.4.0 | all hold |
| too-old-1.3 | 15 | 1.3.0 (not 3.4.0) (not 2.0.0) → 2.2.0 → 3.4.0 | all hold |

To play it again: `node tests/field/tree/build-tree.mjs <folder>`, then `RELEASES=<folder>/releases RUNNER=<the staged runner> node tests/field/tree/installations.mjs <results.jsonl>`.

## Both versions write the column that changes

`tests/field/values/both-write.mjs`, product as of 0bb042b, PostgreSQL 18 and 15 with the same results. Each case is a small project of its own: install 1.0.0, `start`, the old version writes, the new version writes, `finish`, and then every value is looked for.

| Case | `mig test` | Values |
|---|---|---|
| a rename; of `jsonb` too | Proven | all right |
| a rename, and the new column has a check or a unique constraint that the old one had not | **refused**, rightly | the old version would be stopped |
| a rename from optional to mandatory, or back; one that leaves out the unique constraint | **refused**, rightly | one of the versions would be stopped |
| the same rows filled in `start`, mandatory in `finish` | **refused**, rightly | `finish` would stop |
| [two renames in a row, taken at once](2026-12-31-two-renames-in-one-upgrade-lose-values.md) | Proven | **lost**, depending on the names |
| [a rename, and a value that is equal and not the same](2026-12-31-rename-does-not-carry-a-value-that-is-equal.md) | Proven | **lost** |
| [the split](2026-12-31-split-in-one-rolling-upgrade-loses-values.md) | Proven | **lost**; with a second copy, those of the new version |
| the split, and the new version writes both places | Proven | all right |
| the join, copied in `start` | Proven | **lost**, and a deleted value comes back; the cause is that of the split |
| [a new check in `finish`, the rows converted in `start`](2026-12-31-finish-stops-at-a-check-that-old-rows-break.md) | Proven | **`finish` stops**; converted once more in `finish`: all right |
| values made uniform in `start` with `batch` | Proven | what the old version writes afterwards is not uniform; the page on `batch` says so |
| a rename, and the next release drops the column; both taken at once | Proven | all right |
| a type that gets wider in place | **refused** (question 176) | all right in the play |
| [a new table that refers to an old one](2026-12-31-new-table-stops-the-deletes-of-the-old-version.md) | Proven | the old version cannot delete |

Not played here: writes that arrive while `start` still runs. The plays of T3 have them for the rename, and not for the copies of an author.

## Random walks on the tree of 46cdf25, 1 January 2027

`walks.mjs`, runner and releases as of b268470 and 46cdf25, seeds 4115 and 4118: 80 walks with 838 steps, 40 each on PostgreSQL 15 and 18. In between 20 connections were cut, 42 runs killed and 37 servers crashed in the middle of a run. None broken. The same walks on the second tree (`story-2.mjs`) say nothing yet: a change "by hand" of the play names the column `customer.notes`, which that tree does not have.

## MIG-Ace itself is updated between two releases, 1 January 2027

`tests/field/tree/newer-tool.mjs`. A project that was made with an older tool, and whose databases were installed by the older scripts with the older runner, makes its next release with the tool of today, ac82f09. Nothing but the change is edited.

| The project was made with | `mig test` of today | Databases of the old releases | The next release |
|---|---|---|---|
| 46cdf25, thirteen releases on three lines | proven, with its nine walks | 2.0.0 to 3.4.0, nine of them | right, stopped and in two phases, 14 upgrades |
| b268470, seven releases on two lines, PostgreSQL 15 and 18 | proven | 1.1.0 to 2.2.0, six | right, 18 upgrades |

Each ends with the schema of a new installation, the start check passes, and the older script is refused afterwards. The databases older than the archive allows are refused with the release that they have to take first. The fingerprint of an old release that is compiled again with the new tool is another one, as the page on the desired schema says. The new tool changes no file of the project that it was not asked to change.

The only difference to a new installation: [the name of a `not null`](2027-01-01-name-of-a-not-null-constraint-differs-and-nobody-says-so.md).
