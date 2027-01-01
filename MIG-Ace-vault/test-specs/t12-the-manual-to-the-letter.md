---
type: test-spec
status: open
---

# T12 The manual, followed to the letter

Eight of the findings so far were a sentence of the website that is not true. The coder holds many blocks of the pages against the tool with tests, and still: a person who reads a page does what it says, in the order in which it says it, on a computer that has nothing yet.

## The way

A container with nothing but the system. One reader for each of the two paths of the website, `/docs/developer/` and `/docs/host/`, page by page in the order of the navigation. The reader types every block that can be typed, exactly as printed, and does every step that a sentence asks for. Nothing is taken from the repository that the page does not name. Where a page needs something that an earlier page made, the reader has it from there and from nowhere else.

The website describes MIG-Ace as it is to be; `status.md` says what is built. So there are three kinds of difference, and only two are findings:

- **The page says it, `status.md` says "built", and it is not so:** a finding.
- **The page says it, and `status.md` is silent or wrong about it:** a finding about `status.md`.
- The page says it, and `status.md` says "designed": no finding. Note it in the table, and go on by the way that works today if a page names one.

## What to look at

- Every command with every option that a page shows, and its output against the block below it.
- Every message that a page quotes: make MIG-Ace say it.
- Every table of the kind "this change: the old version keeps working: yes". Play each line with two real applications. Four such lines were wrong so far.
- Every "never", "always" and "every" of a page: find the case.
- Every file that a page shows: write it as shown, and see whether the tool takes it.
- Every link, inside the website and out of it.
- The pages in the other order: a host who starts at *An upgrade failed* because one did.
- The two samples, by their READMEs alone.
- The README of the repository and of the npm package, as the first thing that a visitor reads.

## What to write down

A table of the pages: read, every block typed, the differences. One finding for each difference that is a finding, with the sentence of the page word for word, what you typed, and what came.
