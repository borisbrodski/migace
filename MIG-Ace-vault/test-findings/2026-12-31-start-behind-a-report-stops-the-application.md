---
type: finding
date: 2026-12-31
commit: ea58ef8 (product as of c53057b)
spec: T3
severity: disturbs a running application
status: corrected
---

# While `start` waits for a table, the whole application stands still every other five seconds, and a page says it never waits

## What I did

The sample application with 3 replicas, the small variant, 50 requests a second. A report has read `book` and keeps its transaction open for 45 seconds. Two seconds after it began, the rolling upgrade 1.3.0 to 1.4.0 with `init-container`; its only part adds a column to `book`. All limits as they come.

```sh
EVENT=report EVENT_S=45 tests/field/t3/upgrade-under-load.sh init-container small 50
```

## What I expected, and why

`host/upgrade-failed.md`, the page for hosts: "A step that needs a table waits for it. **It never makes the application wait behind it**: it asks for the table for a few seconds, gives up, pauses and asks again."

T3 counts as a finding: "durations at the 99th hundredth above three times those of the quiet system for longer than thirty seconds".

## What I saw

| Window | failed | p50 | p95 | p99 | longest stretch without a write |
|---|---|---|---|---|---|
| before | 0 of 1351 | 3 ms | 8 ms | 11 ms | 439 ms |
| start and rollout | 0 of 4796 | 3 ms | **2367 ms** | **4099 ms** | **3654 ms** |
| after | 0 of 1000 | 3 ms | 8 ms | 11 ms | 461 ms |

`pg_stat_activity`, asked every second: 5 seconds in which the application waits, 5 seconds pause, and so on until the report ended.

```text
01:38:14 start waits  0.6 s | sessions of the application that wait:  5, the longest 0.6 s
01:38:16 start waits  2.6 s | sessions of the application that wait: 30, the longest 2.6 s
01:38:18 start waits  4.6 s | sessions of the application that wait: 30, the longest 4.6 s
01:38:24 start waits 10.6 s | sessions of the application that wait:  8, the longest 0.6 s
01:38:26 start waits 12.6 s | sessions of the application that wait: 30, the longest 2.6 s
01:38:28 start waits 14.6 s | sessions of the application that wait: 30, the longest 4.6 s
```

Thirty is every connection that three pods with a pool of ten have. After about two seconds of each try no request gets a connection any more, also none that never touches `book`.

Nothing was lost: no request failed, no pod restarted, and the upgrade went on by itself when the report ended. An application with a time limit below five seconds for a request or for a connection of its pool would have had failed requests in every try.

## How often

2 of 2 (99th hundredth 4099 ms and 3973 ms, no failed request in both); the pattern of the tries repeats 5 times within each play. More are in `t3-played.md`.

## What I think the cause is

Two things, and the first is the smaller one to repair:

- **The page for hosts promises what PostgreSQL cannot give.** `running-migrations.md` has it right: "While a migration waits for a table, every statement of your application on that table waits behind it."
- **The default is 5 seconds of waiting and 5 seconds of pause.** That is half of the time for as long as the report lasts, without a limit. A shorter wait, or a pause that grows with each try, would disturb less. That is a decision and not a repair.

## The scenario as data

```json
{ "steps": [ { "install": "1.3.0" }, { "seed": true }, { "upgrade": "1.4.0", "phase": "start", "load": 50, "lock": { "table": "book", "mode": "access share", "seconds": 45 } } ] }
```

**Tried again on b268470, 2027-01-01:** right. The same play in the cluster, twice: three replicas, 50 requests a second, a report that holds `book` for 45 seconds.

| `start` and rollout | failed | p50 | p95 | p99 | longest stretch without a write |
|---|---|---|---|---|---|
| before the correction | 0 of 4796 | 3 ms | 2367 ms | 4099 ms | 3654 ms |
| now | 0 of 4896 | 3 ms | 6 ms | **50 ms** | **703 ms** |
| now, once more | 0 of 4941 | 3 ms | 7 ms | **160 ms** | **783 ms** |

Without any migration the longest stretch was 443 to 601 ms. `start` came through as soon as the report had ended, and the schema is that of a fresh install.
