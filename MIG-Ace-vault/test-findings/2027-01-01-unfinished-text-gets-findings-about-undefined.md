---
type: finding
date: 2027-01-01
commit: 39281aa (product as of c956427)
spec: T13
severity: rough
status: in a spec
---

# While somebody types, findings speak of "undefined" or show an exception of the program

## What I did

Every beginning of every sample snippet and of every YAML block of the website, and each of them with a line taken out, doubled, halved or moved, and with each word and each sign taken out: 44,697 texts, checked with the services of the language server.

## What I expected, and why

A finding at the place that says what is missing, as most of them do: "Expected a name, but the value ends here."

## What I saw

**A check that throws.** The editor shows the exception as an error at the text, and `mig compile` prints it with its stack:

| The text | The finding |
|---|---|
| `expect-rows: { at-most:` | `An error occurred during validation: Cannot read properties of undefined (reading '$cstNode')` |
| `new-column:` and below it `- alter` | `… Cannot read properties of undefined (reading 'startsWith')` |
| `when: ran` | `… Cannot read properties of undefined (reading 'ref')` |
| in test data, `row: { title:` | `… Root node must be an AstNode.` |

**A name that is not there yet is called "undefined":**

| The text | The finding |
|---|---|
| `- ` in `parts:`, the first sign of every new part | `The part "undefined" has no operation.` |
| a second `- ` | `The part name "undefined" is already used in this snippet.` |
| `column-rename: { table: book, : author }` | `The action "column-rename" has no parameter "undefined".` |
| `expect-rows:` | `"expect-rows" takes a map of bounds now. Write { exactly: undefined }.` |

Each stands beside the right finding of the parser, for as long as the text is unfinished.

## How often

Always with these texts. None of them ends the server; the one text that does is [[2027-01-01-language-server-ends-at-migration-without-a-name]].

## What I think the cause is

The checks run on a tree that the parser has mended, and take for granted that each name is there. A check of a part, a parameter or a bound without a name can be left out: the parser has said it already.

## The scenario as data

`node tests/field/editors/broken-texts.mjs <folder of a built tool> <snippet …>`. It needs 20 seconds for the samples and would fit in a test of the product.
