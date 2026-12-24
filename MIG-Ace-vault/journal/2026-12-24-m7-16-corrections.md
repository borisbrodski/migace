---
type: journal
date: 2026-12-24
milestones: [M7.16]
---

# M7.16 Corrections after the review of M7.12 to M8.2

[M7.16](../specs/m7-16-corrections.md) is in work. This note grows with each criterion.

## AC-03: a phase `finish` says what it did

A run of the phase `finish` that marks the database as finished ends with one more line:

```text
The database is marked as finished at this release, s1:5442…. Instances of an older release cannot start from now on.
```

- **After every phase `finish` that sets the mark,** also after one whose parts ran, not only after one without a part: the mark is the same, and so is what it means.
- **A `finish` without a part** says "No part of the phase finish had to run." in place of "Nothing to do.".
- **Not after a second `finish`** on a database that is finished already: that run marks nothing, and "Nothing to do." is true.
- **Not after a run without phases:** there the application is stopped, and no older instance is locked out.
- **The script names the fingerprint,** not the name of the release: it does not know the name (question 118 d).

Only the script of a project with `ha.enabled` changed. The script of the bookshop is byte for byte what it was.

## AC-02: the generated column is not lost without a word, and no line was built

The criterion asks for a line in the log when a part drops a column on which a generated column is built, because question 133 said that PostgreSQL drops the generated column with it "without a word".

**That was PostgreSQL 14,** the one on the computer of the session, which MIG-Ace does not support. Since PostgreSQL 15 the database refuses such a drop: the generation expression is a normal dependency of the column since then, where it was an automatic one before (the change "Fix bogus dependency handling for GENERATED expressions" of March 2022, which went into version 15 only). Tried on PostgreSQL 18.7, which is the PGlite of the tests:

```text
20260302-0900-a, part change: cannot drop column net of table orders because other objects depend on it
detail: column gross of table orders depends on column net of table orders
```

So on every supported version a generated column is in the same group as a rule, a policy and a trigger with `when`: PostgreSQL refuses the part and names what uses the column. Nothing is lost.

Built: two tests that hold this (`migql/test/script/objects.test.ts`): the part fails and the failure names the generated column; a snippet that drops the generated column first, by its name, and then the column, runs. No line for the log: it could be written on no supported version, and code that no test can reach is not written.

**For the review:** the sentence of question 133 about generated columns is corrected there. If a line is still wanted, for a database older than 15, it needs a decision to support such a database.

**The mistake of the session:** a behaviour of PostgreSQL was written into a question from a try on a version that the project does not support. The server on this computer is 14; what is tried there says nothing about 15 and newer. The PGlite of the tests is 18.7 and is the better place for such a try.

## AC-04: the start check logs its message as one line

`MigAceCheck.verify()` writes the message of a failure to the logger of the platform (`System.Logger`, the name `org.openbrod.migace.MigAceCheck`) at the level of an error, then throws.

- **One line:** line breaks in what a database said become spaces in the line of the log. The exception keeps the message as it was.
- **The program of the runner** (`--check`, `--wait`) prints the message itself and asks again while it waits. It uses the check without the line, or every round of waiting would log an error.
- **The Spring sample** is not changed. Its test now looks for the line: `ERROR … MigAceCheck : The schema of the connection is not at the state of this application: …`. Spring Boot passes the logger of the platform on to its own log. That test runs in the workflow, not on this computer, whose PostgreSQL is too old for the samples.

## AC-07: the test of two runners says what it needs

`programArguments` of `migql/test/server/java-program.ts` checks that the JAR of the runner and its driver are built, and says in one line how to build them. A test of the fast stage holds the message, with a build folder of its own.

## AC-06: a narrower type in a `start` part

With `ha.enabled`, the editor warns about a part of the phase `start` that gives a column a narrower type, with both types in the message, the sentence that `mig test` decides, and the quick fix that adds `phase: finish`.

- **What "narrower" is,** in `migql/src/validation/narrower-type.ts`: a whole number with fewer bytes; a text with a smaller length, or with a length where it had none; a number with fewer digits before or behind the point, or with a limit where it had none. Every other change of a type is not judged: another kind of type, a type that the editor does not know, a type in quotes. The proof decides those.
- **The type that the column has** comes from the names of the part ([M8.2](../specs/m8-2-names-from-the-state-of-a-part.md)), as PostgreSQL writes it: `character varying(200)`. Without names, for a snippet that waits or is not checked, nothing is said.
- **The statement only.** MigQL has no action that changes a type.
- **When the names arrive, the check is made again without a key.** No code was needed for that: every check of the workspace checks every snippet again, because the snippets of a project know each other (`isAffected` of the index says yes for every file). Two tests hold it, one of them with types that change while the text does not.
