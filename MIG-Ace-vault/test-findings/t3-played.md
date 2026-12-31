# T3 played — rolling upgrades under load

Node 22.22.2 · Temurin 21 · product as of commit c53057b (no product file differs up to 1c4d4e1) · **engine: rootless Podman 4.9.3, not Docker** · kind v0.33.0 with node v1.34.11, one node, 4 GB · PostgreSQL in the cluster

Script: `tests/field/t3/upgrade-under-load.sh <way> small 50`, images by `tests/field/t3/build-releases.sh`. The sample application with 3 replicas, 1.3.0 to 1.4.0 (one additive part in `start`), the small variant, the load of T1 at 50 requests a second.

## The plain upgrade, the three ways

Failed requests, 99th hundredth and longest stretch without a successful write, for each window:

| Way | before | start and rollout | between | finish | after | Result |
|---|---|---|---|---|---|---|
| `init-container` | 0 · 8 ms · 599 ms | 0 · 8 ms · 662 ms | 0 · 9 ms · 460 ms | 0 · 8 ms · 258 ms | 0 · 7 ms · 660 ms | **Passed** |
| `init-container`, application and runs through PgBouncer in transaction mode as the script sets it up | 0 · 9 ms · 601 ms | 0 · 10 ms · 659 ms | 0 · 9 ms · 443 ms | 0 · 9 ms · 457 ms | 0 · 8 ms · 658 ms | **Passed** |
| `job` | 0 · 8 ms · 603 ms | 0 · 8 ms · 659 ms | 0 · 8 ms · 460 ms | 0 · 8 ms · 402 ms | 0 · 7 ms · 659 ms | **Passed** |
| `manual` | 0 · 10 ms · 602 ms | 0 · 10 ms · 660 ms | 0 · 9 ms · 462 ms | 0 · 11 ms · 225 ms | 0 · 6 ms · 661 ms | **Passed** |

In all four: no pod restarted, a further run found nothing to do, and the schema is that of a fresh install except for the order of columns (in `manual` also the rights that the play itself grants to the two roles). The stretch of about 660 ms is no pause of the upgrade: the quiet windows before and after it have the same one, and it comes from the times at which the load writes.

`manual` was measured while another program built releases on the same computer; its times are therefore an upper bound.

One play each. The first plays of `manual` and `job` ended in mistakes of my script (roles that `manual` expects, an account that `job` takes away); they say nothing about MIG-Ace and are not counted.

## What was left out, and why

- **Ten minutes of load after `finish`:** these windows are shorter than a minute.
- **The grown variant, other rates, two releases in one go, the heavy changes, held locks, things that die, wrong orders, tight rules, the long load:** next.
