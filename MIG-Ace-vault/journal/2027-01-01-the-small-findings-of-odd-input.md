---
type: journal
---

# The small findings of the tester's odd input (T5)

1 January 2027, the coder. The tester pushed ten findings in `e03b420`. By the owner's word of the morning the coder repairs the simple ones and writes a question for the others. Four are repaired; six are question 181.

## Repaired

- **A table whose name begins with a digit** ([finding](../test-findings/2027-01-01-table-that-begins-with-a-digit-gets-an-unreadable-snippet.md)). `mig make` made the name of a part from the slug of the table, `2fa-token-create-table`, and MigQL reads no name of a part that begins with a digit. The name of a part that would begin with a digit gets the word `the-` before it (`partSlug` in `cli/src/make/sql.ts`), and a name from an LLM that begins with a digit is refused like one that is no slug (`isPartSlug`). Not changed: MigQL itself still answers such a name with three messages that do not name the digit, and a reference to a part (`PART_REF` in the grammar) takes a digit at the start while the name of a part does not. A case of the round-trip test holds the table.
- **"Still to decide" stayed in the `doc`** ([finding](../test-findings/2027-01-01-resolved-todo-still-says-still-to-decide.md)). `mig make` wrote the question of a `todo` into the `doc` of the part as well, since M6.1. The page tells the author to delete the `todo`, nothing looked at the `doc`, and the administrator of a customer read "Still to decide" above the part in the script and in the ledger. The `doc` has the sentence of the change alone now; the question stands in the `todo`, which the build refuses. The page *Moving columns to another table* shows the parts as the command writes them and was written again by its test.
- **A comment on a column of a view stopped the install** ([finding](../test-findings/2027-01-01-comment-on-a-column-of-a-view-stops-the-install.md)). The reader of `schema/` took `comment on column <view>.<column>` for a statement of an install, which runs before the views are made. It belongs to the view now, as `comment on view` does (`ownerOf` in `migql/generators/postgresql/schema-folder.ts`), and comes back with it. It shares the limit of finding (e) of question 181: a comment alone does not replace a view that is there.
- **The type `"char"` became `character(1)`** ([finding](../test-findings/2027-01-01-the-type-char-in-quotes-becomes-another.md)). MigQL writes a name in quotes without them where PostgreSQL reads both alike, and for this one name it does not: `"char"` is the type of one byte of the catalogs, `char` is `character(1)`. The generator keeps the quotes for it (`typeName` in `migql/generators/postgresql/expressions.ts`), and the generator of test rows has a value for the type. `"bit"` against `bit` is the same kind of pair and is not handled; nobody found it. A case of the round-trip test holds the column.

## Also in this commit

- `migql/test/server/hard-cases.test.ts`, "statement_timeout is the time a statement may take": the run of `301a902` failed there on Windows. With a limit of 200 ms a statement of the script itself had been ended in place of the part, so the message had no part in it. The test takes 1.5 seconds now. What it shows about the product: `statement_timeout` holds for the statements of the script too, not only for those of a part, so a host who sets it low can end a run at its bookkeeping on a slow server. Not changed.
- The runs of `0892d39` and `a455563` failed on Windows at the coverage limit, 98.99 % of the statements against 99 %: no test ran the warning of M7.32-AC-04 on a computer without git. `1be5f25` added that test.
