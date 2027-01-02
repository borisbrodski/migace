---
type: finding
date: 2027-01-02
commit: 8a5d3ab (product as of c6eb588)
spec: T7, T14 (a year with Keycloak)
severity: stops a developer
status: corrected
---

# A foreign key that one release adds in `finish`, and the next release renames its column: who skips the first cannot finish

## What I did

A project with `ha.enabled`, and two ordinary releases:

- **1.1.0** adds a foreign key to `book.shop_id`. `mig test` says that the old version may break it, "add `phase: finish`". So it gets `phase: finish`, with the part that cleans the rows before it. Proven.
- **1.2.0** renames the column, `shop_id` to `store_id`. The snippet is that of `mig make`, its question answered with yes.

An installation goes from 1.0.0 to 1.2.0 and has never seen 1.1.0.

## What I expected, and why

*Releases and branches*, "Skipped versions": "There is no special path for this. The script applies everything that database is missing." And *Zero downtime*: "Foreign keys are not written there. The rename makes those of the old column again on the new one."

## What I saw

The proof finds it, in the walk from 1.0.0:

```text
✗ 20270102-0348-rename, part book-rename-column-shop-id failed in the walk from the release 1.0.0
  ERROR: constraint "mig_n_b422987d_book_shop" for table "book" does not exist
```

On a server, where a team released all the same, `start` goes and `finish` stops with this error, each time. The database is left with both columns and with the key on the old one.

In `start` the rename makes the keys of the old column again for the new one, and there is none yet. In `finish` the part of 1.1.0 adds the key to the old column, and then the rename wants to give a copy its name that nobody made.

**The message leads nowhere.** The name in it is one of MIG-Ace, the part that it names is as `mig make` wrote it, and nothing says that the key of another release is the matter.

**Ways that do not work:** the key dropped in front of the rename and added again behind it in `finish`, plainly, natively with `if exists`, and with `when: constraint book.book_shop exists`. All three are red, two with the same message.

**The way that works:** `mig ha-baseline 1.1.0`. The project then supports rolling upgrades from 1.1.0 on; the proof is green, and the script refuses `start` on a database at 1.0.0 with a good message, which names both ways: first finish 1.1.0, or upgrade with the application stopped. With the application stopped the same upgrade goes.

**For a host that stands in `finish`:** the missing copy by hand, `alter table book add constraint mig_n_b422987d_book_shop foreign key (store_id) references shop (id)`, and `finish` again. I do not think that a host finds this.

Something like it holds for a column that gets mandatory in `finish` of 1.1.0: the rename of 1.2.0 builds the new column mandatory in `start`, and a row that is only cleaned in `finish` is in its way: `check constraint "mig_sync_book_shop_id_set" of relation "book" is violated by some row`. Seen in the proof, not played further. An index, a unique constraint and a check that came in `finish` go through, also when the release is skipped, because they stand in the list `new-column`.

## How often

Every time, in the proof and on PostgreSQL 18.

## What I think the cause is

`finish` of the rename reads which keys the old column has now, and renames a copy for each. It could make the copy that is missing at that moment: it holds the lock on the table already, and the column is filled. Otherwise the message could name the key, the snippet that added it, and `mig ha-baseline`.

## The scenario as data

`MIG= RUNNER= node tests/field/make/foreign-key-in-finish-then-rename.mjs`; `WAY=1` for two of the ways that do not work, `BASE=1` for the one that does. `rename-after-finish.mjs` for the other things on a column.

**Tried again on 04c66bf, 2027-01-02:** right. The snippet of the rename is proven as `mig make` writes it, and on a server who goes from 1.0.0 to 1.2.0 at once gets through `start` and `finish`, with the key on the new column under its own name. The same with the application stopped.
