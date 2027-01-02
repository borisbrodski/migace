---
type: spec
status: open
---

# M10.2 The website, rebuilt, with showcases

Asked for by the owner on 1 January 2027, for the time when the main specs and the features of the prototype are done:

> - rebuild the web page with all the new stuff
> - add most epic screenshots of eclipse, idea, vs code and neovim
> - add showcase pages: developing project from scratch (all the process showing sequentially most of the processes/features) using code snippets and screenshots; [the same] for the selected open source project showing migration process
>
> The description should be written in most human language with a bit of humor, not LLM verbose style. [...] We shouldn't copy it exactly, but take the mood and present our excellent projects in the sun light and with humor.

The owner's example of the mood is the first sentence of the page of fugitive.vim, which says of itself, without blushing, that it "may very well be the best Git wrapper of all time", and then lists what it can do.

## Builds on

The specs of M7 and M8 that are open today, the editors ([M8.3](m8-3-intellij-idea.md), [M8.4](m8-4-eclipse.md), [M8.6](m8-6-neovim.md)), [M7.42](m7-42-what-the-pages-promise.md), [M10.1](m10-1-two-views-of-the-documentation.md), and for the second showcase the tester's [T14](../test-specs/t14-other-people-s-projects.md) with the owner's choice of the project.

## The voice

- **M10.2-AC-01 Written like a person who likes the thing.** Short sentences, "you", and the confidence of the owner's example: the page says what MIG-Ace is good at, plainly and gladly. A bit of humor, dry, where it comes by itself, and never where a host reads what to do after a failed upgrade. Not the voice of a brochure and not that of a language model: no "seamless", "robust", "powerful", "effortless"; no three adjectives in a row; no "whether you are … or …"; no sentence that could stand on the page of any other tool. The two paths of the documentation keep the plain voice that they have; the humor lives on the home page, the showcases and the pages that introduce a feature.
- **M10.2-AC-02 The owner hears the voice first.** The home page and the first screen of the first showcase are written and shown to the owner before anything else of this spec is written. What the owner changes there is the example for the rest. A language model writes this text, and the owner's ear decides whether it sounds like one.
- **M10.2-AC-03 Sunlight, and nothing that is not so.** The rules of M7.42 hold for every new page: a block that can be typed is held by a test, and a sentence about what MIG-Ace does is true of the tool of that day. A boast is welcome where a test stands behind it, and the page *Quality* and the comparison with other tools claim what is built. What is weak or missing is said on `status.md`, in the same voice.

## The rebuild

- **M10.2-AC-04 Everything that came since the pages were written:** the phases of a rolling upgrade with their proof, the check of the schema, the runner as a command of a host, `psql`, the dry run, the rows of a first baseline, the editors. The home page leads to the two paths and to the two showcases. A visitor knows after one screen what MIG-Ace is, for whom, and what it looks like.
- **M10.2-AC-05** The banner that says that the website describes the tool as it is to be stays until the first release (M9.5). The website goes live only on the owner's word; until then it is built on `candidate`.

## The screenshots

- **M10.2-AC-06 Four editors, the same scenes.** VS Code, IntelliJ IDEA, Eclipse and Neovim, each with the bookshop and the same few scenes, chosen for what nobody else shows: an error of PostgreSQL at its word in a snippet, with the names that are close; completion that offers the columns of a table as they are at that part; the warning at a part that would stop the running version in a rolling upgrade, with its quick fix; a part in grey that the run did not reach. One look for all four: the size of the window, the font, one theme.
- **M10.2-AC-07 Real, and made again by a command.** No picture is drawn or put together. Each comes from a run of the real editor with the real language server: from the tests that drive the editor where they can take a picture (VS Code does), otherwise by a recipe of a few lines that a person follows. A list names for each picture the editor and its version, the version of MIG-Ace and the scene, and the check list of a stable state has the line that sends a developer there after a change of the editor. Every picture has a text for a reader who does not see it.

## The first showcase: a project from nothing

- **M10.2-AC-08** One long page, or a few in a row, that a reader scrolls like a story: the bookshop from its first entity class to a rolling upgrade in a cluster. In the order in which it happens to a team: Hibernate writes the schema; the first release; a change of an entity, `mig make`, a `todo`, a red `mig test` and the green one; the release; the host with the runner, the dry run and `psql`; the check at the start of the application; a change that needs two phases, with two versions running; a release with a mistake, and its repair; the editor on the way. Snippets of code, output of the commands and the screenshots of AC-06 carry it; the text between them is short.
- **M10.2-AC-09** Every block of the page comes from a run: an acceptance test plays the story on a copy of the bookshop and holds the page, as the pages of moving columns and of switching rolling upgrades are held, with `ACCEPTANCE_UPDATE=yes` to write what the run gave.

## The second showcase: somebody else's project

- **M10.2-AC-10** Keycloak, chosen by the owner on 2 January 2027 from the tester's proposal ([T14 played](../test-findings/t14-played.md): 20.0.5 to 26.8.4, nine releases, the real upgrade with no row that differs, a rolling upgrade with two versions serving, and a year of three releases and a hotfix), ported to MIG-Ace: where it came from (its own migration tool, its size in tables and migrations), the first hour, a stretch of its history replayed, the upgrade of a database that its application filled, and, where the project has it, a rolling upgrade. With the numbers of T14: what MIG-Ace wrote by itself, what took a hand, and what did not go. The page is more convincing for the last number. For Keycloak that is: one of eight steps right as `mig make` wrote it and seven with a hand; four moves of data that no comparison of schemas shows, because they are Java code of its Liquibase files; one change without a way through a rolling upgrade until M7.44-AC-10; one wrong answer in 7,896 requests. A short section tells in words what the proof found at Mastodon on the first day, without its schema. Before the page goes live the owner looks at the rules of the Keycloak project for the use of its name.
- **M10.2-AC-11 Fair to the project.** Its name as a name, no logo, and a sentence that MIG-Ace is not connected with it and that the project uses its own tool for good reasons. Parts of its schema or its migrations are shown only as far as its licence allows them in a repository under the Apache licence 2.0, with the notice that the licence asks for; where it does not, the page describes and links. The data is made up. The review is not a lawyer: the owner looks at this page with that eye before it goes live.
- **M10.2-AC-12 An exception of a rule, written down.** "Examples use the bookshop only" stands in `CLAUDE.md` and was written against names and data of a private project. The owner's word of 1 January 2027 makes one exception: the chosen open source project on its showcase page, and the ports of the tester under `tests/field/ports/`. The coder writes the exception into that rule when this spec begins. Everything else stays the bookshop.

## Not in this spec

The publication of the packages and of the editors' plugins (M9.5, by the owner's word alone).
