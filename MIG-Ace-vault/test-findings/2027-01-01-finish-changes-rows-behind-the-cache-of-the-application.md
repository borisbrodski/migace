---
type: finding
date: 2027-01-01
commit: d450c76 (product as of 417b7e4)
spec: T14, Keycloak 26.4.7 to 26.8.4, step 4
severity: misleads
status: in a spec
---

# Rows that `finish` copies are there, and the running application answers from its cache as if they were not

## What I did

T14, step 4: Keycloak 26.4.7 and 26.8.4 serve one database, `start`, the swap of the servers, `finish`. In 26.8 the link between a provider and its organization moves from a column to a table. The part in `start` copies the links that are there. The old server goes on writing into the column until it is gone, so a second part with `phase: finish` copies what came since.

Between `start` and the swap I let the old server make an organization with a provider.

## What I expected, and why

After `finish` the new server shows the provider. [Zero downtime](https://migace.openbrod.org/docs/zero-downtime/) describes the finish phase as the one in which the old version is gone, and the new one runs on.

## What I saw

`finish` was right: in the database `late8>late8 MANAGED`. The new server showed the organization without a provider, six seconds after `finish` and with no end in sight. It had read the organization before, found no link, and kept that in its cache. After `clear-realm-cache` it showed the provider.

Nothing is lost, and MIG-Ace cannot empty the cache of an application. But a host that looks at the application after `finish` sees rows missing, and the administrator saves them again, or worse, takes the upgrade for broken.

## How often

Every time, in two runs, for a row that the old version writes behind `start` and the new version reads before `finish`. It needs an application with a cache of its own: Keycloak, and everything with the second-level cache of Hibernate. An update in `finish` is the same as an insert. What `start` copies is not concerned, because the new version starts behind it. A `column-rename` is not either, because its trigger brings the value at once.

## What I think the cause is

The pages have no word about it; I looked for "cache". One sentence would do, where the second part in `finish` is described: after a `finish` that changes rows, empty the cache of the application or restart its instances one by one. `mig compile` knows which parts of the phase change data, so the notes for the administrator could say it only where it applies.

## The scenario as data

`node tests/field/ports/keycloak/rolling.mjs`, the line "seen by the new after finish".
