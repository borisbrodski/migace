---
type: finding
date: 2027-01-01
commit: 23414e6
spec: T12
severity: rough
status: in a spec
---

# Small things on the pages that are not so today

Each is one sentence. I collected them while I played the manual; none has a cause beyond "the page is older than the tool".

| Page | It says | It is |
|---|---|---|
| *Zero-downtime changes*, below the table "Which changes are safe" | "A change with **no** is still possible. It belongs in the finish phase, when the old version is gone." | `mig test` agrees with the table in all 24 cases that I played in `start`. Of the changes with **no**, five are refused in `finish` too: a mandatory column without a default, a column and a table with another name, another type, another length. The next table and the section on renames say why. Only this sentence sends the reader the wrong way. (`tests/field/manual/safe.mjs`) |
| `status.md`, last table | "The other commands: `mig ls`: Designed" | Built, as the table *The editor* of the same page says |
| `status.md`, head | The state of 22 December 2026 | M7.30 to M7.39 came after it |
| *Compared with other tools*, "Integration" | "MIG-Ace runs as a separate step before the application starts." | `MigAce.forSchema(…).migrateIfRequired()` migrates at the start, and the sample for Spring Boot does |
| *Compared with other tools*, "Customers on different versions" | "Every supported release is a tested starting point, including jumps over several versions." | `mig test` starts at the baseline and at the newest release, and with rolling upgrades at each that can be running. The proof of every path is "designed" in `status.md` |
| The README of the npm package | nine commands | `mig ha-baseline` and `mig ha enable` are missing |
| *Moving columns*, near line 124 | "with it the sentence in the `doc` that repeats it" | the `doc` of `mig make` repeats no such sentence any more |
