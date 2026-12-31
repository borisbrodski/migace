---
type: spec
status: open
---

# M7.37 A change that lets a database hold more

Decided by the owner on the evening of 31 December 2026 (question 176), after the tester's play with a longer `varchar` and the owner's question: "if the new application stores longer strings, what should the old one read?" The record of the talk is in [Answers after M7.5](../decisions/answers-after-m7-5.md); what was looked into is in question 176.

## The problem, which is one for a family of changes

A release makes a rule of the database wider: a `varchar(2000)` becomes a `varchar(4000)`. In a rolling upgrade the older version still runs when the newer one writes a text of 3,000 characters. Nothing can make the older version right about that row: a second column would have to cut the text, and in place the older version reads a text that its own rules forbid. The same holds for every change after which the database holds what it refused before:

- a longer `varchar`, a `varchar` that becomes `text`, a `numeric` with more digits;
- a column that may be empty from now on (the older version reads an empty value into a field that cannot be empty);
- a new value in the list of a check, or a new label of an enum (M7.35-AC-10);
- a check, a unique constraint or a foreign key that goes.

The answer of the trade is a rule for the application: the release that widens does not write the wider values yet. MIG-Ace can hold that rule in the database, and tell the application when it is over.

## The option

- **M7.37-AC-01 Three ways, chosen for each such change.** A part of MigQL that makes one of these changes says when the wider rule takes effect (`takes-effect`; the names are provisional):
  - `at-once`: nothing is added. The newer version writes wider values from the phase `start` on, and the older one meets them.
  - `after-finish`: MIG-Ace keeps the old rule as a constraint of its own from the phase `start`, and drops it in the phase `finish`, when no older version runs. The application asks whether the change is in effect (AC-06).
  - `after-ha-baseline`: the constraint stays until the HA baseline of the project has passed the release of the part (AC-04). An application needs no code for it: a release whose HA baseline has passed uses the wider rule from its first moment.
- **M7.37-AC-02 Without a choice, a warning.** A part without the option is built as `at-once`, and `mig compile`, `mig test` and the editor warn at it: the older version can meet a value that it does not know; choose `after-finish` or `after-ha-baseline`, or write `at-once` to say that the older version copes. The setting `ha.takes-effect` of `migace.yaml` is the choice of a project for every part that has none. `mig make` writes the option where the project has the setting, and asks or writes a `todo` where not. In a project without `ha.enabled`, and in a run with the application stopped, nothing is added and nothing is said.
- **M7.37-AC-03 The guard.** The constraint of MIG-Ace holds exactly the old rule: `char_length(blurb) <= 2000`; the bounds of the old `numeric`; `<column> is not null`; the old list of values. It is added without a look at the rows that are there, which all keep the old rule, so it costs nothing on a table of any size. Its name has the prefix of MIG-Ace and the name of the change (AC-05), so that the error of PostgreSQL says what it is. The reader leaves it out, as it leaves the trigger of a rename out, and the description of M7.29 does not know it. For a new label of an enum of the database, which no constraint of a type can hold back, the guard is a check on every column of that type. In this milestone the guard is built for the first three groups of the list above; a check, a unique constraint or a foreign key that goes gets the warning of AC-02 with `at-once` as the one way, and the page says why.
- **M7.37-AC-04 The lift after the HA baseline is the script's own.** A script knows the release of every part and its own HA baseline. In the phase `start`, before its parts, it drops every guard of the kind `after-ha-baseline` whose release its HA baseline has reached: every version that can still run knows the wider rule. No author writes a part for it. `mig ha-baseline`, when it moves the baseline, lists the changes that are free from then on, and `mig compile` names them once as a note.
- **M7.37-AC-05 A change has a name.** The functions below take it. It is the name of the part, where no other guarded change of the project has that name, and otherwise the checks ask for one (`takes-effect: { when: after-finish, name: longer-blurb }`). The ledger records every guarded change with its name, its snippet and part, its way, and when the guard was set and lifted.

## What an application asks

- **M7.37-AC-06 In Java.** The artifact `migace-check` gets `inEffect("<name>")`: true when the part has run and its guard is gone. It reads the ledger through the connection of the application, keeps an answer for a few seconds, and never asks again once the answer is yes. A name that the ledger does not know is an error that says so: a typing mistake is not "no". Beside it `finished()`, for an application that wants the state of the whole upgrade: the release of the database and whether its last upgrade is finished. And a helper that says whether an exception is the refusal of a guard, and of which change, so that an application can tell its user that the longer text can be stored when the upgrade is finished.
- **M7.37-AC-07 In the database.** Two functions that stay in the schema, with the prefix of MIG-Ace: one gives the release and the phase, one takes the name of a change and says whether it is in effect. They are what the Java calls read, and the page has them as the contract for an application that is not written in Java. The script makes them with the ledger; the reader and the description of M7.29 leave them out.

## The proof, the tests, the pages

- **M7.37-AC-08 The proof plays it.** In a walk, between the phases: a row with a value that only the wider rule allows is refused for a part with `after-finish` or `after-ha-baseline`, and taken for one with `at-once`; a row of the older release is taken. After `finish`: taken for `after-finish`, still refused for `after-ha-baseline` in a walk from a release before the part's own. A row of test data that needs the wider rule is inserted where the rule is in effect. For `at-once` the walk says the note of AC-02.
- **M7.37-AC-09** On a real server, for each of the three groups and each of the three ways, with two sessions that write as the two versions; a jump over several releases; the lift by a script whose HA baseline has passed; and the two functions, through the Java library and by SQL. The statement that widens the type is tried for what it costs: the review measured on PostgreSQL 16 that the table is not written again, that an index on the column with another operator class is built again under the lock of the statement, and that PostgreSQL refuses the statement while a view reads the column; say in the journal what a run does about the last two in the phase `start`.
- **M7.37-AC-10** The finding `type-changed` of a walk (M7.34-AC-11) no longer fires for a widening of this spec. The pages: *Upgrade without downtime* gets the family with the three ways and a table that says what each version sees when; the page of the Java client gets the calls with an example of a limit that follows `inEffect`; and the note for a new value of an enum (M7.35-AC-10) names this option as the way.

## Not in this spec

A type that changes into another kind, which is the rename with a conversion ([M7.36](m7-36-a-rename-that-changes-the-type.md)). A guard for a constraint that goes. A signal that the database sends (`notify`): it does not come through a pooler in transaction mode.
