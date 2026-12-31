// Every acceptance criterion of a done spec is named by a test, or listed below with the reason why no test can name it.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Criteria that describe the process, the website, the journal or the workflow, which no test of the code can prove. */
export const NOT_BY_A_TEST = {
    'M0-AC-01': 'npm install and the engines field of package.json; the workflow runs it on three systems',
    'M0-AC-02': 'the root scripts themselves; the workflow runs build, lint and test',
    'M0-AC-03': 'the placeholder grammar was replaced by the grammar of M1',
    'M0-AC-04': 'the workflow runs test:generate and fails on a changed file, see M1.1-AC-02',
    'M0-AC-06': 'a property of the workflow file, closed by M1.1-AC-01',
    'M0-AC-07': 'a rule for every test; CLAUDE.md and the test concept state it, the workflow has no Docker',
    'M0-AC-08': 'the README and CLAUDE.md',
    'M1-AC-32': 'a journal note',
    'M1.1-AC-01': 'a property of the workflow file',
    'M1.1-AC-02': 'a step of the workflow that fails when test:generate changes a file',
    'M3-AC-20': 'a property of the process: the generate run is a script of its own and its diff is reviewed',
    'M3.1-AC-13': 'a change made once, with a reviewed diff',
    'M3.2-AC-05': 'a change made once, with a reviewed diff',
    'M4.2-AC-02': 'replaced by M4.4: the binaries come from the PostgreSQL that is installed, see installation.test.ts',
    'M4.2-AC-06': 'the scripts of package.json and the workflow',
    'M4.2-AC-20': 'the workflow: the newest version on every push, the oldest at night',
    'M4.3-AC-06': 'the Gradle build of clients/java, run by npm run test:java and the workflow',
    'M4.3-AC-15': 'the build file and the README of the Java runner',
    'M4.4-AC-15': 'a measurement in the journal',
    'M4.4-AC-20': 'the README of the Java runner; the passing of parameters is tested under M4.4-AC-19',
    'M4.4-AC-23': 'the note Execution and ledger and the journal',
    'M4.4-AC-30': 'the workflow, with the hash of the archive in .github/postgresql/',
    'M4.4-AC-33': 'the workflow of mutation testing',
    'M4.4-AC-34': 'a run of the list by hand, written into the journal',
    'M4.4-AC-37': 'the versions of the actions in the workflow files',
    'M4.4-AC-38': 'the website and the README',
    'M4.6-AC-11': 'replaced by M4.8-AC-13: the code of a do block is checked now, see calls.test.ts',
    'M4.7-AC-18': 'no longer holds: replaced by M4.8-AC-27, expect-rows and batch on one part are an error',
    'M4.7-AC-19': 'the snippets of the bookshop; the tests of the bookshop run them',
    'M4.7-AC-20': 'the status page of the website',
    'M4.8-AC-07': 'the note Stable state and release',
    'M4.8-AC-31': 'the bookshop and the website; the tests of the website examples parse them',
    'M5.1-AC-36': 'the workflow runs npm test, and with it the acceptance tests, on Linux, Windows and macOS',
    'M5.1-AC-37': 'the README, the status page of the website and the journal',
    'M5.2-AC-26': 'a rule for every test of the proof: none measures a time, except the acceptance test that only prints it',
    'M5.2-AC-33': 'the README of the bookshop, the status page of the website and the journal',
    'M5.3-AC-34': 'the status page of the website and the journal',
    'M5.4-AC-26': 'the tests against a real model in cli/test/llm-real, run by hand with npm run test:llm; the first run is in the journal',
    'M5.4-AC-27': 'the recording of npm run test:llm -- --record, run by hand against a real model; the journal tells the first run',
    'M5.4-AC-28': 'the journal, with the model, the server and the results of the first manual run',
    'M5.4-AC-29': 'the pages Configuration and status of the website and the README of the bookshop',
    'M5.6-AC-15': 'the pages Snippets, Running migrations and status of the website; their examples are checked by migql/test/examples',
    'M6.1-AC-38': 'the status page of the website and the journal note of M6.1',
    'M6.2-AC-14': 'npm run test:llm against a real model, by hand: cli/test/llm-real/real-model.llm-test.ts; the journal of M6.2 has the model and its answer',
    'M6.2-AC-15': 'npm run test:llm shows the descriptions of the real model; the journal of M6.2 has some and the judgement',
    'M6.2-AC-16': 'the pages Generated snippets and status of the website',
    'M6.3-AC-17': 'npm run test:llm against a real model, by hand: the third test of cli/test/llm-real/real-model.llm-test.ts; the journal of M6.3 has the model, the values and the judgement',
    'M6.3-AC-18': 'the pages Generated snippets, Configuration and status of the website',
    'M6.4-AC-06': 'the page Statements of the website and the note Functions',
    'M6.4-AC-17': 'MIG-Ace deletes no row that it inserted: every database of a command is thrown away as a whole; see the journal of M6.4',
    'M6.4-AC-21': 'the pages Generated snippets, Test data and status of the website',
    'M7.2-AC-26': 'the website pages Commands, The proof loop, Fixing mistakes and status, and the README of the bookshop',
    'M7.8-AC-17': 'replaced by M7.9-AC-C1: the start check sets no savepoint at all and asks the catalog first, see MigAceCheckTest.java',
    'M7.10-AC-11': 'the website pages Rolling upgrades in Kubernetes and in OpenShift',
    'M7.12-AC-13': 'the website page Zero-downtime changes: the three cures for a prepared statement whose result changes, and the condition in its table',
    'M7.13-AC-02': 'a trial by hand, with the Java runner on a real PostgreSQL: the journal of M7.13 has every step and every message',
    'M7.13-AC-06': 'the section "For the owner" of the journal of M7.13: what each command would take over, and what it would ask',
    'M7.14-AC-15': 'the report for the owner in the journal of M7.14, written from the transcripts that tests/cluster/ways.test.ts writes into build/cluster-report/',
    'M7.14-AC-16': 'the part "The points of question 118" of that report',
    'M7.14-AC-17': 'the part "What a person had to know" of that report',
    'M7.17-AC-04': 'the part "The three points again, after M7.17" of the report in the journal of M7.14, from the run of npm run test:cluster:docker on 2026-12-25',
    'M7.17-AC-13': 'the website page Zero-downtime changes, in the part on renaming a column: "Columns that it refuses" and "Three things to know"',
    'M9.2-AC-13': 'the website pages Running migrations, Commands and status, and the README of clients/java',
    'M9.4-AC-11': 'the note Stable state and release, section 6, and the journal of M9.4',
    'M9.3-AC-13': 'the website pages The Gradle plugin, Getting started, Commands and status',
    'M9.1-AC-10': 'the README of the repository, and the website pages Getting started and status',
    'M7.7-AC-19': 'the website pages Releases and branches, Fixing mistakes, Statements, Commands, The proof loop and status',
    'M7.6-AC-04': 'the baseline of the bookshop is written again in format 4 by tools/bookshop-baseline/make.mjs, and the acceptance test compares it byte for byte; the journal of M7.6 says so',
    'M7.6-AC-12': 'the website pages Running migrations, Commands and status, and the note Execution and ledger',
    'M7.5-AC-14': 'replaced by M7.7-AC-01: the name of a snippet is data of the release file, and the comment with the slug is gone',
    'M7.5-AC-15': 'replaced by M7.7-AC-18: mig archive leaves a snippet that no release lists where it is, and says so',
    'M7.5-AC-16': 'the website pages Commands, The proof loop, Releases and branches, Statements and status',
    'M7.19-AC-05': 'the website pages Running migrations ("An instance that meets a run of another instance"), Hosting an application that brings MIG-Ace ("How it connects, and what a pooler means") and An upgrade failed',
    'M7.19-AC-08': 'the table of the part "The places where a mark in a table decides" in the journal of M7.19, with what each place did before and does now',
    'M7.4-AC-09': 'the notes Desired schema and model and Execution and ledger, and the website pages Running migrations, The desired schema, The proof loop, Commands and status',
    'M7.21-AC-08': 'the committed fingerprint of the bookshop in tools/fingerprint and the release files of the bookshop, which were written again; the journal note of M7.21 has the line for each part',
    'M7.21-AC-25': 'the website pages Native SQL and the path of a host; the scenario tests/mistakes/scenarios/backslash is data, which the runner of the scenarios plays',
    'M8.5-AC-08': 'the website page Editor support, read against the language server: its lists of quick fixes and hovers name what is built, and it has the section about the colours of native SQL',
    'M7.22-AC-06': 'a trial by hand with PgBouncer on a real PostgreSQL: the journal note of M7.22 has the script, the numbers for each mode and size of the pool, and why nothing of it is built',
    'M7.22-AC-10': 'the website page Which address a migration takes, of the path of a host; its blocks of messages are held against the code by tools/website/messages.test.ts',
    'M7.27-AC-04': 'the last section of the journal note of M7.25, which names the file of the finding behind each criterion that is built',
    'M7.30-AC-02': 'a trial by hand with PgBouncer, PgCat, Odyssey and Pgpool-II: the journal note of M7.30 has the numbers for each, and question 173 the decision that followed',
};

/** A criterion: `M4.6-AC-24`. A correction that a later spec makes to an earlier milestone has a C before its number: `M7.9-AC-C1`. */
const ID = /M\d+(?:\.\d+)?-AC-C?\d+/g;
const TEST_FOLDERS = ['core', 'migql', 'databases', 'clients', 'cli', 'editors', 'tools', 'tests'];
const LEFT_OUT = new Set(['node_modules', 'out', 'dist', 'build', '.gradle', 'coverage', 'generated', '.vscode-test']);
/** A test file, in any language of the repository. */
export const isTest = name => /\.test\.(ts|mjs)$/.test(name) || /Test\.(java|kt)$/.test(name);

/** The specs whose status in the list of specs starts with "done". */
export function doneSpecs(readme) {
    return readme.split('\n')
        .map(line => /^\|\s*\[[^\]]*\]\(([^)]+\.md)\)\s*\|\s*done\b/.exec(line))
        .filter(match => match !== null)
        .map(match => match[1]);
}

/** The criteria that a spec defines: those in bold. */
export function criteriaOf(spec) {
    return [...spec.matchAll(/\*\*(M\d+(?:\.\d+)?-AC-C?\d+)(?: [^*\n]+)?\*\*/g)].map(match => match[1]);
}

/** The places where a text names a range of criteria instead of each one: "M4.6-AC-24 to M4.6-AC-33", "37 to 40". */
export function rangesIn(text) {
    return text.match(/M\d+(?:\.\d+)?-AC-\d+ (?:to|-|–) (?:M\d+(?:\.\d+)?-AC-)?\d+/g) ?? [];
}

/** The criteria that a text names. */
export function namedIn(text) {
    return new Set(text.match(ID) ?? []);
}

function testFiles(folder) {
    if (!fs.existsSync(folder)) {
        return [];
    }
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            return LEFT_OUT.has(entry.name) ? [] : testFiles(full);
        }
        return isTest(entry.name) ? [full] : [];
    });
}

function inputs(root) {
    const specs = path.join(root, 'MIG-Ace-vault/specs');
    const all = doneSpecs(fs.readFileSync(path.join(specs, 'README.md'), 'utf8'))
        .flatMap(file => criteriaOf(fs.readFileSync(path.join(specs, file), 'utf8')));
    const named = new Set(TEST_FOLDERS.flatMap(folder => testFiles(path.join(root, folder)))
        .flatMap(file => [...namedIn(fs.readFileSync(file, 'utf8'))]));
    return { all, named };
}

/** The criteria of the done specs that no test names and that the list by hand does not explain. */
export function unnamedCriteria(root) {
    const { all, named } = inputs(root);
    return all.filter(id => !named.has(id) && !(id in NOT_BY_A_TEST));
}
unnamedCriteria.inputs = inputs;

/** The test files that name a range of criteria. */
export function testsWithRanges(root) {
    return TEST_FOLDERS.flatMap(folder => testFiles(path.join(root, folder)))
        .filter(file => rangesIn(fs.readFileSync(file, 'utf8')).length > 0)
        .map(file => path.relative(root, file).replace(/\\/g, '/'));
}
