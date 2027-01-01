---
type: spec
status: in work
---

# M7.34 `mig make` and the first baseline, after the third test round

Five findings of the tester's round of 31 December on the developer's side; see the [journal](../journal/2026-12-31-the-third-test-round.md). The first one stops a new user at the first command.

## The first baseline of a Hibernate project

Hibernate writes an enum as `place varchar(10) not null check ((place in ('HALL','CELLAR')))`. `mig baseline 1.0.0`, the first command of a new project, stops: the check refused the generated value, "give this column a value in the entry". There is no entry: the project has no snippet yet, and `mig make` goes on only with a baseline. Played by the review with one table. The note in `after-the-prototype.md` that left this for later did not weigh that the hint cannot be followed and that the case is an enum.

- **M7.34-AC-01** `mig baseline` reads the simple checks as `mig make` does, with the same code: a list of values, a range, a comparison with a constant. A generated row passes them.
- **M7.34-AC-02** Where a check is beyond that (`code = upper(code)`, a comparison of two columns), `mig baseline` does not stop at the first one: it names every table and check for which it could make no row, writes the baseline with the rows it could make, and says how to add the others: a file of rows for the baseline, in the form of the entries of `testdata`, that `mig baseline` reads (`--rows <file>`; provisional). The first page of the manual names it.
- **M7.34-AC-03** A test of the slow stage makes the first baseline of a project whose `schema/` is what Hibernate writes for an entity with `@Enumerated(EnumType.STRING)`, the table above, and `mig make` goes on from it. The bookshop and the samples stay as they are.

## Rows that differ

- **M7.34-AC-04** Where a check gives a column its values and the column is unique, alone or in a key, the two rows of an entry get different values: the next value of the list, the next number of the range. Where the list has one value, `mig make` says so and writes a `todo`. Sixteen shapes of a table that the tester played become cases of the round-trip test; the four that failed: a key of a reference and a kind with a check; a key `name` with a check of a list; `unique (code)` with a check of a list; `unique (no)` with a range.
- **M7.34-AC-05** One column that refers to two tables: the generated row points to a key that both tables have, which `mig make` makes first.
- **M7.34-AC-06** "`mig make` tries every test row before it writes a file" is true for the rows together: all rows of the snippets that it writes are inserted into one database, in their order, after the snippets ran.

## `phase: finish`

The page on rolling upgrades says: "`mig make` writes this line itself when it generates such a part." It does not, for none of six kinds of part, and the proof sends the author to add the line. Doing so can lead to a second error, because inside a snippet the parts of `start` come first, and `mig make` wrote them in another order.

- **M7.34-AC-07** In a project with `ha.enabled`, `mig make` writes `phase: finish` at every part that the rules of the proof send there, by the same code that judges a walk (`stillWorks`, with M7.32-AC-19), and orders the parts of a snippet so that the snippet is valid. A case of the round-trip test for each row of the table "Which changes are safe" of the page: what `mig make` writes is proven by `mig test` without an edit, or it has a `todo` that says what the author decides.
- **M7.34-AC-08** A quick fix of the editor that writes `phase: finish` moves the part behind the parts of `start` where the order asks for it.

## Two branches and one table

Two branches change the same table and run `mig make`. Both snippets are named after the table, `…-book`. Git merges without a conflict, and `mig test` stops: the slug `book` is used twice. Where both are released, the rename of one is refused until it gets `changed:`. Nothing breaks; the page says "Branches merge without ceremony".

- **M7.34-AC-09** A snippet that `mig make` names without the LLM is named after its table and its first change: `book-add-isbn`, `book-rename-author`, `orders-drop-ship-by`. A number is added only where the project already has that name.
- **M7.34-AC-10** The message of two equal slugs says what to do in both cases: rename one of the two where neither is released; where both are, rename one and give it `changed: renamed after a merge`. The page *Releases and branches* has a paragraph with the error, the rename and the `changed`, and says that a name given to `mig make` avoids it.

## A longer `varchar` in a rolling upgrade

`varchar(2000)` to `varchar(4000)`: the proof refuses the part in `start` and says "add phase: finish"; with it, the proof refuses again and says that the part belongs in `start`. A wider type in a rolling upgrade is a new column for now, by the answer to question 113. So the behaviour is as decided, and the messages are not: neither says that this change cannot be made in place, nor how it is made.

- **M7.34-AC-11** The finding `type-changed` of a walk does not propose `phase: finish`. It says that the type of a column cannot change in place in a rolling upgrade, and links the section of the page that has the ways. The second message, "what `schema/` has must be there after start", is not given for a part that the first rule sends away. A longer `varchar`, a `varchar` that becomes `text` and a `numeric` with more digits change in place, by the answer to question 176 ([M7.37](m7-37-a-change-that-lets-a-database-hold-more.md)), and are no finding of this kind. **Corrected by the review on the afternoon of 31 December:** the first text of this criterion named the way "a column of the new type, filled, and the old one dropped in a later release" and asked `mig make` to write it. The tester played that way: it loses what the version before writes between its phases ([M7.35](m7-35-two-versions-of-a-hibernate-application.md), part one). So `mig make` writes a `todo` and no parts, and the page says what M7.35-AC-03 says, until question 177 is answered.
