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
};

const ID = /M\d+(?:\.\d+)?-AC-\d+/g;
const TEST_FOLDERS = ['core', 'migql', 'databases', 'clients', 'cli', 'tools', 'tests'];
const LEFT_OUT = new Set(['node_modules', 'out', 'dist', 'build', '.gradle', 'coverage', 'generated']);
const IS_TEST = name => /\.test\.(ts|mjs)$/.test(name) || /Test\.java$/.test(name);

/** The specs whose status in the list of specs starts with "done". */
export function doneSpecs(readme) {
    return readme.split('\n')
        .map(line => /^\|\s*\[[^\]]*\]\(([^)]+\.md)\)\s*\|\s*done\b/.exec(line))
        .filter(match => match !== null)
        .map(match => match[1]);
}

/** The criteria that a spec defines: those in bold. */
export function criteriaOf(spec) {
    return [...spec.matchAll(/\*\*(M\d+(?:\.\d+)?-AC-\d+)\*\*/g)].map(match => match[1]);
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
        return IS_TEST(entry.name) ? [full] : [];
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
