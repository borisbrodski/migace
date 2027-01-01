---
type: journal
---

# M7.39: an older build on a database of a release, and the rename in two phases

1 January 2027, the coder.

## AC-19, with M7.38-AC-06: an older build does not take a release back

The section of the script that asks whether the database has been further (`furtherSection` in `databases/postgresql/src/script.ts`) has one more case. It holds when all of this is true:

- the script calls itself `after <X>`: a build that no release file has;
- the database is at a release, not at a build after one;
- the database names `<X>` among the releases before its own;
- the script knows the release of the database neither by its fingerprint nor by its name.

The run ends then with the code `MA005`, as every run on a database that has been further, for every phase and a dry run: "This script is a build after release 1.2.1 (…), which does not know release 9.0.0: the database names 1.2.1 among the releases before its own, so this build is older, or of a branch that does not have release 9.0.0."

**Why "or of a branch".** A build of the main line after 1.4.0, on a database of the hotfix 1.4.1 that the main line has not taken, is refused by the same rule, and it is not older. The message says both, and the way out is the same: a build that has the release.

**A database of a build is left alone.** Two builds after one release name the same release before them, and neither is a release: which of them is older is the question of M7.38-AC-02, which asks git. A test holds that such a run goes through.

**The fourth condition can hardly be false** with release files that one project wrote: a build that knows the release of the database has a newer "newest release" than the one the database names before its own. Two release lines can give it, because the newest release of a build is the last head in the order of the files. It is kept as a guard against a refusal that would be wrong, and two tests hold it.

Tests: `migql/test/script/archive.test.ts` (six in "a build after a release, on a database of a release that it does not know"), and the review's play as a fourth play of `migql/test/server/older-script-on-server.test.ts`, with the runner, `psql` and the library. Breaks: `tools/break-series/breaks/m7-39-an-older-build.json`, six, all noticed after two tests were made sharper. The page of the messages has the message.
