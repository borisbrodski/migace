---
type: finding
date: 2027-01-01
commit: 7595528 (product as of b268470)
spec: T5
severity: rough
status: in a spec
---

# States of a project: small things

58 states, four commands in each (`tests/field/odd/states.sh`): an empty folder, files that are missing, empty, edited by hand or with conflict marks, baselines that are broken, `migace.yaml` wrong in many ways, odd folders. **Nearly every one is refused with a message that names the file, the line and the way out,** and nothing was written that should not have been. What is left:

| State | What I saw | What I would expect |
|---|---|---|
| The folder, or `build/` alone, is read-only; also a file there that belongs to another user, as after a build in a container | `mig compile`, `test`, `release` and `baseline`: `an error of MIG-Ace itself. Please report it.`, `EACCES: permission denied, mkdir …` and a stack trace, exit 3 | the path and "cannot be written", as for a folder that does not exist |
| A snippet with the ending `.yaml` in place of `.migql.yaml` | not read, in silence. `mig test` says "A and B differ" and nothing of the file; `mig release` writes the release without it, exit 0 | a warning: the folder holds a file that is no snippet by its name and begins with `migration:` |
| A schema file that starts with a byte order mark, as Windows PowerShell and some editors write it | `schema/101.sql:1:1: error: … syntax error at or near "﻿create"`. The mark cannot be seen in the message. A snippet, `migace.yaml` and a release file with it are read as if it were not there | the same for `schema/` |
| The fingerprint in the newest release file, changed by hand or by a merge | proven, and the next release is built on it | I can only say that nobody notices; what the file says is then not the script that the customers have |
| A snippet of the 31st of February at 25:99 | taken | rough at most: the order is by the text |
