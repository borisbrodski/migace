// The small set of tests that a change picks, for the time before a commit. Everything else runs in the workflow
// after the push. The table below says which changed file picks which tests: the first row that fits decides.
import { stageOf } from '../stages/stages.mjs';

/**
 * The runs of Vitest of the fast stage, in the order of "npm test". A run of a package has its configuration in its
 * folder; a run of the root names the configuration that its script of package.json uses.
 */
export const RUNS = [
    { name: 'core', folder: 'core', tests: 'core/' },
    { name: 'migql', folder: 'migql', tests: 'migql/' },
    { name: 'databases/postgresql', folder: 'databases/postgresql', tests: 'databases/postgresql/' },
    { name: 'cli', folder: 'cli', tests: 'cli/' },
    { name: 'tools', folder: '.', tests: 'tools/', config: 'tools/vitest.config.ts', script: 'test:tools' },
    { name: 'editor', folder: '.', tests: 'editors/vscode/test/unit/', config: 'editors/vscode/vitest.config.ts', script: 'test:editor' },
    { name: 'acceptance', folder: '.', tests: 'tests/acceptance/', config: 'tests/acceptance/vitest.config.ts', script: 'test:acceptance' },
];

/** Test files that a run of the fast stage does not take, although they are below its folder. */
const NOT_OF_THE_FAST_STAGE = [/\/test\/llm-real\//, /\/test\/server\//];

const PACKAGES = '(core|migql|databases/postgresql|cli)';
const TOOLS_TESTS = [{ tests: 'tools/' }];
const PAGES_TESTS = [{ tests: 'tools/website/' }, { tests: 'tools/samples/page.test.ts' }, { tests: 'tools/mistakes/pages.test.ts' }, { tests: 'migql/test/examples/' }];

/**
 * The table. `changed` is matched against the path of a changed file, with forward slashes. A pick is one of:
 * `itself`; `tests`, a test file or a folder of tests, in which `$1` stands for a group of the pattern; `named`, the
 * test file with that file name beside the changed file, or else those anywhere `below` a folder; `related`, what the imports of the tests of a run reach, with
 * `atMost` and the folders to take `otherwise`; `command`, a command of the root; `left`, a kind of file that is
 * left to the workflow. A row with `whereThereIs` fits only when one of its tests exists.
 */
export const TABLE = [
    { name: 'a test file', changed: /\.test\.ts$/, picks: [{ itself: true }] },
    { name: 'a spec, whose status the check of the criteria reads', changed: /^MIG-Ace-vault\/specs\//, picks: [{ tests: 'tools/criteria/' }] },
    { name: 'the vault and the notes of the root', changed: /^(MIG-Ace-vault\/|[^/]+\.md$)/, picks: [] },
    { name: 'a page of the website', changed: /^website\/src\/pages\//, picks: PAGES_TESTS },
    { name: 'the website', changed: /^website\//, picks: [{ tests: 'tools/website/' }] },

    {
        name: 'the script of the database', changed: /^databases\/postgresql\/src\/script\.ts$/,
        picks: [{ tests: 'migql/test/script/' }, { tests: 'tools/website/messages.test.ts' }, { left: 'the tests on a real server and the scenarios of a mistake, which see every change of the script (npm run test:server)' }],
    },
    { name: 'the run of the parts of a snippet for an editor', changed: /^databases\/postgresql\/(src\/(part-states|worker-databases)\.ts|worker\/)/, picks: [{ tests: 'databases/postgresql/test/part-states.test.ts' }, { tests: 'databases/postgresql/test/worker-databases.test.ts' }] },
    { name: 'the reader of the schema', changed: /^databases\/postgresql\/src\/(schema-reader|catalog-queries)\.ts$/, picks: [{ tests: 'databases/postgresql/test/reader.test.ts' }] },
    { name: 'the client contract', changed: /^clients\/contract\//, picks: [{ tests: 'databases/postgresql/test/contract.test.ts' }] },
    {
        name: 'mig compile, and what a script says about itself', changed: /^cli\/src\/(compile-command|script-about)\.ts$/,
        picks: [{ tests: 'cli/test/compile.test.ts' }, { left: 'the files that mig compile writes, which the test of the installed package and the scenario of the Gradle plugin hold against committed ones (npm run test:package, npm run test:gradle)' }],
    },
    { name: 'the connection to a language model', changed: /^cli\/src\/llm\.ts$/, picks: [{ tests: 'cli/test/llm-connection.test.ts' }, { tests: 'cli/test/llm/' }] },
    { name: 'the functions of MigQL', changed: /^migql\/src\/functions\.ts$/, picks: [{ tests: 'migql/test/validation/functions.test.ts' }] },
    { name: 'expect-rows', changed: /^migql\/src\/expect-rows\.ts$/, picks: [{ tests: 'migql/test/validation/expect-rows.test.ts' }, { tests: 'migql/test/lsp/expect-rows.test.ts' }] },
    { name: 'the checksum', changed: /^migql\/src\/checksum\//, picks: [{ tests: 'migql/test/plan/checksum.test.ts' }] },
    { name: 'the references', changed: /^migql\/src\/references\//, picks: [{ tests: 'migql/test/linking/' }] },
    { name: 'the actions', changed: /^migql\/src\/actions\//, picks: [{ tests: 'migql/test/constructs/' }, { tests: 'migql/test/parser/actions.test.ts' }] },

    { name: 'an area of a package', changed: new RegExp(`^${PACKAGES}/src/([^/]+)/.+`), picks: [{ tests: '$1/test/$2/' }], whereThereIs: true },
    { name: 'core', changed: /^core\//, picks: [{ tests: 'core/test/' }, { related: 'migql' }] },
    { name: 'a generator', changed: /^migql\/generators\/.+\.ts$/, picks: [{ related: 'migql', atMost: 30, otherwise: ['migql/test/generator/', 'migql/test/plan/'] }] },
    { name: 'a construct', changed: /^migql\/constructs\/[^/]+\//, picks: [{ tests: 'migql/test/constructs/' }, { tests: 'migql/test/generator/catalogue.test.ts' }, { tests: 'migql/test/generator/expected-files.test.ts' }] },
    { name: 'the grammars for the colours of native SQL', changed: /^migql\/grammars\//, picks: [{ tests: 'tools/grammars/' }, { tests: 'migql/test/lsp/native-colours.test.ts' }, { tests: 'migql/test/lsp/semantic-tokens.test.ts' }] },
    { name: 'the schema of a snippet', changed: /^migql\/schema\//, picks: [{ tests: 'migql/test/schema/' }, { tests: 'cli/test/schemas-files.test.ts' }] },
    { name: 'the expected effects of a construct', changed: /^migql\/test\/generator\/effects\//, picks: [{ tests: 'migql/test/generator/' }] },
    { name: 'the exports of the database', changed: /^databases\/postgresql\/src\/index\.ts$/, picks: [{ left: 'the exports of the database, which every package that uses them sees' }] },
    { name: 'the temporary server of the tests', changed: /^databases\/postgresql\/(src\/temporary-server\.ts|watchdog\/)/, picks: [{ left: 'the temporary server, which only the tests on a real server start (npm run test:server)' }] },
    { name: 'the exports of MigQL', changed: /^migql\/src\/api\.ts$/, picks: [{ tests: 'migql/test/schema/api-schemas.test.ts' }] },
    { name: 'the grammar', changed: /^migql\/grammar\//, picks: [{ tests: 'migql/test/parser/' }, { tests: 'migql/test/lexer/' }, { tests: 'migql/test/linking/' }] },
    {
        name: 'another source file of a package', changed: new RegExp(`^${PACKAGES}/src/([^/]+)\\.ts$`), whereThereIs: true,
        picks: [{ tests: '$1/test/$2.test.ts' }, { tests: '$1/test/$2.slow.test.ts' }, { tests: '$1/test/$2/' }],
    },

    { name: 'a helper of the tests of an area', changed: new RegExp(`^${PACKAGES}/test/(.+)/[^/]+$`), picks: [{ tests: '$1/test/$2/' }], whereThereIs: true },
    { name: 'a helper of every test of a package', changed: new RegExp(`^${PACKAGES}/test/[^/]+$`), picks: [{ left: 'a helper of every test of a package' }] },

    { name: 'the bookshop', changed: /^examples\/bookshop\//, picks: [{ left: 'the bookshop' }] },
    { name: 'a scenario of a mistake', changed: /^tests\/mistakes\/scenarios\//, picks: [{ left: 'the scenarios of a release with a mistake' }] },
    { name: 'the code that plays the scenarios', changed: /^tests\/mistakes\//, picks: [{ tests: 'tools/mistakes/' }, { left: 'the scenarios of a release with a mistake' }] },
    { name: 'the tests of the samples, of the package and of a cluster', changed: /^tests\/(samples|package|cluster|switching)\//, picks: [{ left: 'the tests of the samples, of the package and of a cluster' }] },
    { name: 'the tests in VS Code', changed: /^editors\/vscode\/test\/e2e\//, picks: [{ left: 'the tests in VS Code' }] },
    { name: 'what the acceptance tests read', changed: /^tests\/acceptance\//, picks: [{ left: 'the acceptance tests, which build the tool first' }] },
    { name: 'a sample', changed: /^samples\//, picks: [{ left: 'the samples' }] },
    { name: 'the Java runner', changed: /^clients\/java\//, picks: [{ command: 'node tools/java.mjs --in clients/java test' }, { tests: 'tools/website/messages.test.ts' }] },
    { name: 'the Gradle plugin', changed: /^clients\/gradle\//, picks: [{ command: 'node tools/java.mjs --in clients/gradle test' }] },
    { name: 'the chart', changed: /^clients\/kubernetes\//, picks: [{ tests: 'tools/kubernetes/chart.test.ts' }] },
    { name: 'the extension', changed: /^editors\/vscode\/src\//, picks: [{ command: 'npm run test:editor' }] },
    { name: 'the step of the workflow that counts', changed: /^tools\/counted\.mjs$/, picks: [{ tests: 'tools/test-counts/' }] },
    { name: 'a command of tools/ with a folder of its name', changed: /^tools\/([^/]+)\.mjs$/, picks: [{ tests: 'tools/$1/' }], whereThereIs: true },
    { name: 'a tool with a test of its name', changed: /^tools\/(?:.+\/)?([^/]+)\.(?:mjs|ts)$/, picks: [{ named: '$1.test.ts', below: 'tools/' }], whereThereIs: true },
    { name: 'a folder of tools/', changed: /^tools\/([^/]+)\//, picks: [{ tests: 'tools/$1/' }], whereThereIs: true },
    { name: 'the workflow and the scripts of the root', changed: /^(\.github\/|package\.json$|vitest[^/]*\.config\.ts$|eslint\.config\.[a-z]+$)/, picks: TOOLS_TESTS },
];

/**
 * Picked beside the row of the table: the files of deliberate breaks name texts of the sources, each of which must
 * occur once, so a change of a source picks the tests that hold them to it.
 */
export const ALSO = [
    { changed: /^(core|migql|databases|cli|clients|editors\/vscode\/src|tools)\/.+\.(ts|mjs|java|kt|kts|gradle)$/, tests: ['tools/break-series/'] },
];

const filled = (template, groups) => template.replace(/\$(\d)/g, (_, index) => groups[Number(index)]);

/** The test files that a pick of a row gives for a changed file, where the pick names tests. */
function testsOf(pick, file, groups, repository) {
    if (pick.itself) {
        return repository.exists(file) ? [file] : [];
    }
    if (pick.tests !== undefined) {
        const target = filled(pick.tests, groups);
        return target.endsWith('/') ? repository.testFiles(target) : repository.exists(target) ? [target] : [];
    }
    if (pick.named !== undefined) {
        const name = filled(pick.named, groups);
        const found = repository.testFiles(pick.below).filter(test => test.endsWith(`/${name}`));
        const beside = found.filter(test => test === `${file.slice(0, file.lastIndexOf('/'))}/${name}`);
        return beside.length > 0 ? beside : found;
    }
    if (pick.related !== undefined) {
        const reached = repository.related(pick.related, [file]);
        return pick.atMost !== undefined && reached.length > pick.atMost ? pick.otherwise.flatMap(folder => repository.testFiles(folder)) : reached;
    }
    return [];
}

const namesTests = pick => pick.tests !== undefined || pick.named !== undefined;

/** The first row of the table that fits a changed file, with the groups of its pattern. */
function rowOf(file, repository) {
    for (const row of TABLE) {
        const groups = row.changed.exec(file);
        if (groups !== null && (!row.whereThereIs || row.picks.filter(namesTests).some(pick => testsOf(pick, file, groups, repository).length > 0))) {
            return { row, groups };
        }
    }
    return undefined;
}

const sorted = values => [...new Set(values)].sort();

/** The run of the fast stage that takes a test file, if one does. */
const runOf = test => stageOf(test) === 'fast' && !NOT_OF_THE_FAST_STAGE.some(pattern => pattern.test(test))
    ? RUNS.find(run => test.startsWith(run.tests))
    : undefined;

/**
 * What the changed files pick. `repository` answers three questions: `exists(path)`, `testFiles(folder)` and
 * `related(run, files)`, the test files of a run whose imports reach the files.
 */
export function picks(changed, repository) {
    const tests = [];
    const commands = [];
    const left = new Map();
    const unplaced = [];
    const leave = (what, file) => left.set(what, [...(left.get(what) ?? []), file]);
    for (const file of sorted(changed)) {
        if (repository.exists(file)) {
            tests.push(...ALSO.filter(also => also.changed.test(file)).flatMap(also => also.tests).flatMap(folder => repository.testFiles(folder)));
        }
        const found = rowOf(file, repository);
        if (found === undefined) {
            unplaced.push(file);
            continue;
        }
        for (const pick of found.row.picks) {
            tests.push(...testsOf(pick, file, found.groups, repository));
            if (pick.command !== undefined) {
                commands.push(pick.command);
            }
            if (pick.left !== undefined) {
                leave(pick.left, file);
            }
        }
    }
    const all = sorted(tests);
    const slow = all.filter(test => stageOf(test) === 'slow');
    all.filter(test => stageOf(test) !== 'slow' && runOf(test) === undefined).forEach(test => leave('a test outside the fast stage', test));
    return {
        runs: RUNS.map(run => ({ run: run.name, files: all.filter(test => runOf(test) === run) })).filter(run => run.files.length > 0),
        commands: TABLE.flatMap(row => row.picks).filter(pick => commands.includes(pick.command)).map(pick => ({ command: pick.command, folder: '.' })),
        slow,
        left: [...left].map(([what, files]) => ({ what, files: sorted(files) })).sort((one, other) => one.what < other.what ? -1 : 1),
        unplaced,
    };
}

/** The calls of Vitest for what was picked: one for each run, with the files relative to the folder of the run. */
export function vitestCalls(picked) {
    return picked.runs.map(({ run: name, files }) => {
        const run = RUNS.find(candidate => candidate.name === name);
        const inside = run.folder === '.' ? files : files.map(file => file.slice(run.folder.length + 1));
        return { name, folder: run.folder, command: ['npx vitest run', ...(run.config === undefined ? [] : [`--config ${run.config}`]), ...inside].join(' ') };
    });
}

const NOT_LINTED = [/(^|\/)node_modules\//, /^website\//, /(^|\/)generated\//, /(^|\/)(out|dist|build)\//];

/** The changed files that the lint reads: sources that exist and that its configuration does not leave out. */
export function lintable(changed, repository) {
    return sorted(changed).filter(file => /\.(ts|mts|mjs|js)$/.test(file) && !NOT_LINTED.some(pattern => pattern.test(file)) && repository.exists(file));
}

const entries = text => text.split('\0').filter(entry => entry !== '');

/** The files of the working tree that git reports: staged, not staged and new; a renamed file under its new name. */
function ofTheWorkingTree(git, only = () => true) {
    const found = [];
    const parts = entries(git('status', '--porcelain', '-z', '--untracked-files=all'));
    for (let index = 0; index < parts.length; index++) {
        const state = parts[index].slice(0, 2);
        if (only(state)) {
            found.push(parts[index].slice(3));
        }
        // The old name of a renamed or copied file follows as an entry of its own.
        index += /[RC]/.test(state) ? 1 : 0;
    }
    return found;
}

/**
 * The changed files. Without a revision: the working tree. With one: the difference to it, with the new files of
 * the working tree. With two, `<older>..<newer>`: the difference between them. `git` runs git and gives its output.
 */
export function changedFiles(revision, git) {
    if (revision === undefined) {
        return sorted(ofTheWorkingTree(git));
    }
    const [older, newer] = revision.split('..');
    if (newer !== undefined) {
        return sorted(entries(git('diff', '--name-only', '-z', older, newer)));
    }
    return sorted([...entries(git('diff', '--name-only', '-z', revision)), ...ofTheWorkingTree(git, state => state === '??')]);
}

const seconds = value => `${Math.round(value * 10) / 10} s`;
const testFiles = count => count === undefined ? '' : `, ${count} test ${count === 1 ? 'file' : 'files'}`;

/**
 * The lines that the script prints at its end: what ran with the seconds, what is left to the workflow, and what no
 * row placed. `ran` has an entry for the lint and for each run; `changed` is the number of changed files.
 */
export function report(picked, ran, changed = 1) {
    if (changed === 0) {
        return ['Nothing is changed: no test was run.'];
    }
    const failed = ran.filter(run => run.failed).map(run => run.name);
    const lines = ran.map(run => `${run.failed ? 'FAILED' : 'RAN'} ${run.name}${testFiles(run.files)}: ${seconds(run.seconds)}`);
    if (ran.length === 0) {
        lines.push('No test is picked by this change: nothing was run.');
    } else {
        lines.push(failed.length > 0 ? `The small set FAILED: ${failed.join(', ')}.` : `The small set passed in ${seconds(ran.reduce((sum, run) => sum + run.seconds, 0))}.`);
    }
    if (picked.slow.length > 0 || picked.left.length > 0) {
        lines.push('', 'Left to the workflow:', ...picked.slow.map(test => `  slow test  ${test}`),
            ...picked.left.map(kind => `  ${kind.what}  ${kind.files.length === 1 ? kind.files[0] : `${kind.files.length} files`}`));
    }
    if (picked.unplaced.length > 0) {
        lines.push('', 'Not placed by any row of the table in tools/test-change/test-change.mjs:', ...picked.unplaced.map(file => `  ${file}`));
    }
    return lines;
}
