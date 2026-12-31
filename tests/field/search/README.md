# Searching (T8)

A scenario is data, `play.mjs` plays it on a fresh database in a container, and `properties.mjs` says what must hold whatever the scenario was.

```sh
export RELEASES=…/bookshop2 RUNNER=…/bin/migace-runner JAVA_HOME=…   # releases2.sh, build/staging, a JDK 21
node play.mjs corpus/*.json                 # the corpus: scenarios that must always hold
node play.mjs selftest/*.json               # each must break the property it names: the properties can fail
node search.mjs pairs 1                     # every pair of values of dimensions.json, 37 scenarios
node search.mjs near  <broken.json>         # one thing varied at a time around a scenario that broke
node search.mjs again <broken.json> 20      # how often does it break?
```

`WORKERS` plays at the same time (4 and 6), `LIMIT_S` ends a search in time, `OUT` holds what broke and `map.json`, the count of what was reached. Start it through `../ground/memory-guard.sh run` with `SLICE=migacefield-search.slice`, so that it cannot take the memory of the computer.

## A scenario

| Field | Meaning |
|---|---|
| `postgresql` | the version, 18 when left out |
| `rows` | `size` and `seed` of the ground; `wild` keeps the prices that overflow the trigger of the bookshop |
| `changes` | a pattern: tables and columns that the releases mean to change, for P6 |
| `differs` | a pattern: what somebody changed by hand and may stay different, for P1 |
| `steps` | in order: `install`, `seed`, `sql`, `upgrade` |

An `upgrade` takes `by` (`runner`, `psql`), `phase` (`all`, `start`, `finish`), `runs` and `apart` (several at once, milliseconds between them), `lock` (`table`, `mode`, `seconds`), `expect: "failure"` with `repair`, `then` (who goes on), and `interrupt`: `kind` is `kill` (the program), `cut` (the sessions of the run) or `crash` (the server), at `after` milliseconds or when `part` is seen as running.

Every upgrade is dried first and run once more afterwards. A scenario with a crash gets a server of its own.

## The properties

P1 to P6, P13 and P14 of the spec are in `properties.mjs`; P3b, P5b and P13b are smaller ones beside them. P7 to P12 are not written yet.
