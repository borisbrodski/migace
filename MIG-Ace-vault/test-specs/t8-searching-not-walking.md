---
type: test-spec
status: open
---

# T8 Searching, not walking

Asked for by the owner on 31 December 2026: something like property testing, that moves through the huge space of cases better than a random walk or random picks.

The space is what T2 to T7 span together: the kind of change, the size and shape of the rows, the release an installation is at, the path it takes, the way `start` is run, what interrupts and where, how many runs at once, what the clients do meanwhile, what stands between the application and the database, what an administrator did by hand, what mistake a release shipped. Nobody plays all of it. This spec is about choosing what to play next, about knowing when something is wrong without a person looking, and about making a failure small before it is written down.

## 1. A scenario is data

One file describes one scenario completely: the tree or the releases it uses, the installation and the seed of its rows, the steps in their order (upgrade from A to B in this way, kill the runner at this part, hold this lock for this long, start this client at this rate, change this by hand), and the seed of every random choice. The same file played twice does the same thing. A player under `tests/field/search/` takes such a file, plays it against your computers, and gives back a record: what every step said, the numbers of the clients, the state of the schema and of the ledger at the end. Everything below builds on this; make it first, and make the scenarios of T2, T3 and T7 that you have already played into such files.

## 2. Properties: what must hold, whatever the scenario

Written as code that reads a record and says yes or no, so that no person has to look at a scenario that went well. To start with:

| | Property |
|---|---|
| P1 | After an upgrade that ended well, the schema equals the one that the release installs fresh (your comparison of the catalog; `migace-runner verify` when it exists, and the two must agree). |
| P2 | A second run of the same script finds nothing to do. |
| P3 | A dry run and `status` change nothing (a dump before and after), and what they said would run is what the run then ran. |
| P4 | No two runs changed one database at the same time. Read it from the ledger and from the locks of the server, not from what the runs printed. |
| P5 | After any interruption at any moment, starting the same script again ends in the state of P1, and no part did its work twice (count the rows that a data part touches). |
| P6 | Rows that no part meant to change are unchanged; rows that a rename or a split moves are all there, with their values. |
| P7 | In a rolling upgrade no request of a client of the old or of the new release fails, and none waits beyond the limits of T3, from before `start` until after `finish`. |
| P8 | The old and the new release see each other's writes while both run. |
| P9 | The runner, `psql` and the library, given the same script and the same database, end in the same schema and the same ledger, but for what the page says differs. |
| P10 | Two installations at the same release have the same schema, whatever their paths. |
| P11 | An older script never changes a newer database, and a release never takes over a database that has run a snippet it does not have. |
| P12 | What `mig test` proved for the rows of the proof holds on a real server for rows of the same shape. Where a real row breaks a part, the message names the part and the rows. |
| P13 | Every run that ends with a refusal or a failure has, in its output, the name of what stopped it and a sentence that says what to do; and the ledger has the same. |
| P14 | Nothing stays behind that MIG-Ace made for a time: no object with its prefix after `finish`, no session, no lock, no temporary folder of a tool. |

Add a property whenever a finding shows that one was missing: every finding of the first tester is a property that nobody had written down. A property that fails is checked by hand once before it is called a finding: the property can be wrong.

## 3. Choosing the next scenario

Not at random. In this order of weight, and say in your notes of a round what share each got:

1. **Cover the pairs first.** Name the dimensions and their values (some twelve dimensions, three to twenty values each). A set of scenarios in which every pair of values of two dimensions occurs at least once is a few hundred scenarios, not billions; tools for such covering sets exist, and a simple greedy one is thirty lines. Then every triple for the dimensions where a finding showed that three things had to meet.
2. **Keep a map of what was reached,** not only of what was tried: which messages of MIG-Ace were printed (the code has a list of them, `tools/website/messages.test.ts` reads it), which outcomes of a run the ledger showed, which states of a part, which steps of every construct were interrupted, which kinds of change met which state of a rolling upgrade. A scenario that reaches something new is kept in the corpus and is varied further; one that reaches nothing new is not. A message that no scenario has ever made MIG-Ace print is a target: write the scenario that should print it.
3. **Stay near what failed.** A scenario that broke a property is varied in one thing at a time: another size, another moment of the interruption, another way of `start`, one release earlier. Defects sit in clusters, and the first tester's findings did.
4. **Follow the coder.** Read `git log` since your last round. What changed in the script, the runner or a generator gets scenarios of its own before anything else, because new code is where new mistakes are.
5. **Sequences, not single steps.** Let a small model of an installation (which release, which phase, healthy or broken, which clients run) say which steps are allowed next, and generate walks of ten to thirty steps through it: upgrade, kill, start again, roll the application back, an administrator's change, the next upgrade. The libraries for property testing call this stateful or model-based testing and have it ready, with shrinking: fast-check for JavaScript, Hypothesis for Python. Use one of them rather than writing your own, if it fits your player.
6. **Then, and only then, at random,** with the seed written down.

## 4. Making a failure small

Before a finding is written, the scenario is shrunk: steps are taken out, sizes made smaller, the path shortened, the load lowered, the cluster replaced by a host, as long as the property still fails. The finding has the smallest scenario that fails and says in one line where it came from. A failure that does not happen every time is played twenty times at its smallest and the finding says how many of the twenty failed.

## 5. What to write down

- The dimensions and their values, as a file that the player reads, so that a new value is one line.
- The map of what was reached, as a table that the review can read: reached, never reached, and for the never reached whether you tried.
- The corpus under `tests/field/search/corpus/`: the scenarios that are worth keeping, each with what it reaches.
- For the owner, once a round: how many scenarios, how many broke a property, what share of the pairs is covered, which messages and outcomes were never reached, and what you would look at next and why.
