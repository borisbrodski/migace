---
type: note
spec: T14
---

# The tools that were missing, when other people's projects came to MIG-Ace

The most needed first. Each has the projects that needed it, and what I wrote or did by hand in its place.

| What was missing | Needed by | In its place |
|---|---|---|
| **A database that is in use comes under MIG-Ace** (`--adopt`, question 66) | PetClinic | a new database by the script, its seed rows truncated, `pg_dump --data-only` into it. It needs a stop of the application as long as the copy takes, and it copies the positions of the sequences too, with their mistakes |
| **A release for each state of an old project.** The schema files of a commit into `schema/`, `make`, `test`, `release`, `compile`, and on to the next commit | PetClinic, 4 times | a loop in the script, twenty lines |
| **The comparison of two real databases**, or of one with a release: what is there more, what less. `mig test` has it inside, for the databases that it builds | PetClinic, for the upgrade of the project itself | a query on the catalogue, written again |
