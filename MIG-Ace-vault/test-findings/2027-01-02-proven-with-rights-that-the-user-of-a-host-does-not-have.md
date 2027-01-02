---
type: finding
date: 2027-01-02
commit: ec5bc8c0 (product as of 270fec6e)
spec: T10, a scenario of my own (surroundings of the host)
severity: breaks an upgrade
status: in a spec
---

# The proof runs as a superuser: four things are proven that the user of an ordinary host may not do, and the host stops where neither version starts

## What I did

The page *Rights*: "No user of MIG-Ace has to be a superuser". The role `shop_owner` owns the database and nothing more; it installs 1.0.0 and upgrades to 1.1.0 with the runner. Beside it the same as `postgres`. Twelve releases with one part or one object each, on PostgreSQL 18 and 15.

## What I saw

| In the release | `mig test` | as `postgres` | as `shop_owner` |
|---|---|---|---|
| **`alter table book disable trigger all`** | **green** | goes | **stops**: permission denied: "RI_ConstraintTrigger_c_18012" is a system trigger |
| **`set local session_replication_role = replica`** in a `do` block | **green** | goes | **stops**: permission denied to set parameter |
| **a function of `schema/` with `leakproof`** | **green** | goes | **stops**: only superuser can define a leakproof function |
| **a function of `schema/` with `set session_replication_role`** | **green** | goes | **stops**: permission denied to set parameter |
| `disable trigger user`, `security definer`, an ordinary part | green | goes | goes |

No word of the build, and the dry run of the host ends with 0.

After the stop at the function, with a column added by a part before it: the column is there, `check` of 1.0.0 ends with 1 and that of 1.1.0 too. The objects come behind all snippets, so this is the last moment to hear it.

(Of the other five, three are not what they seem. Publications are not created by an upgrade and a function that reads a file is not called; both "go" for that reason, and the first is [known](2026-12-31-proof-is-silent-about-objects-it-does-not-compare.md). An extension is asked for before anything runs, which is the model for the rest. An event trigger of `schema/` on a function of `schema/` is red in the proof.)

## What I expected, and why

The proof shows that a release goes at a customer. The developer has no way to see this: every database that `mig test` offers is one of a superuser. The first row is the likely one. The page on native SQL says that a part may switch a trigger off for a large update, `disable trigger …`, and `all` is the word that comes to mind.

Either of these:

- `mig test` runs the script as a role that owns the schema and is no superuser. PGlite can `set role`; whether the whole proof can go that way I do not know.
- Or the build knows the few things, and warns: `trigger all`, `session_replication_role`, `leakproof`.

## How often

Every time, on both versions.

## What is left for a host

A superuser runs the same script once: played with `leakproof`, it ends with 0, and `check` passes for `shop_owner`. The new function then belongs to `postgres`, and the next release that changes it meets that. Many hosts of a managed PostgreSQL have no superuser to ask.

For a developer: `disable trigger user`.

## The scenario as data

`MIG= RUNNER= node tests/field/make/proven-and-not-allowed.mjs`
