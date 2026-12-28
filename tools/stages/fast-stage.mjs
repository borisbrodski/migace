// The fast stage, "npm test", part by part. What it costs is counted, not timed: the number of its test files that
// start a database or a whole command has a limit for each part. The seconds are measured and printed, and fail
// nothing, because a shared computer of the workflow is a third slower on one day than on another.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { stageOf } from './stages.mjs';

/** The parts of "npm test", in its order: the folder in which the command of each runs, and the folder of its tests. */
export const PARTS = [
    { name: 'core', folder: 'core', command: 'npm test', tests: 'core/test' },
    { name: 'migql', folder: 'migql', command: 'npm test', tests: 'migql/test' },
    { name: 'databases/postgresql', folder: 'databases/postgresql', command: 'npm test', tests: 'databases/postgresql/test' },
    { name: 'cli', folder: 'cli', command: 'npm test', tests: 'cli/test' },
    { name: 'tools', folder: '.', command: 'npm run test:tools', tests: 'tools' },
    { name: 'editor', folder: '.', command: 'npm run test:editor', tests: 'editors/vscode/test/unit' },
    { name: 'acceptance', folder: '.', command: 'npm run test:acceptance', tests: 'tests/acceptance' },
];

/**
 * The number of test files of each part that start a database or a whole command, on 27 December 2026. A new test
 * of one unit imports that unit alone and adds nothing here; a test that needs more is a slow test. One more in
 * `tools` since 28 December: the test of the helper for temporary folders runs a test file of its own, because only
 * the end of a test file shows that its folders are gone.
 */
export const LIMITS = { 'core': 0, 'migql': 21, 'databases/postgresql': 10, 'cli': 12, 'tools': 10, 'editor': 0, 'acceptance': 7 };

/** What a test file that starts a database, a server or a command has in its text, or in a helper beside it. */
const STARTS = [/\bPGlite\b/i, /\bcreate(Bookshop)?Database\(/, /\bworkerDatabases\(/, /\bspawn(Sync)?\(/, /\bexec(File)?Sync\(/, /\bexecFile\(/, /\bmig\(\[/, /\bstartServer\(/, /\brunCommand\(/];

/** The folder of the tests to which a test file belongs: helpers are followed inside it, not into the sources. */
function folderOfTests(file) {
    const parts = file.split('/');
    const at = parts.indexOf('test');
    return at >= 0 ? parts.slice(0, at + 1).join('/') : path.posix.dirname(file);
}

/**
 * Whether a test file starts a database or a whole command: its text says so, or the text of a helper that it
 * imports from the folder of its tests. `read` gives the text of a file, or nothing for a file that is not there.
 */
export function startsSomething(file, read, inside = folderOfTests(file), seen = new Set()) {
    const text = read(file);
    if (text === undefined || seen.has(file)) {
        return false;
    }
    seen.add(file);
    if (STARTS.some(pattern => pattern.test(text))) {
        return true;
    }
    return [...text.matchAll(/from '(\.{1,2}\/[^']+)\.js'/g)]
        .map(found => path.posix.normalize(path.posix.join(path.posix.dirname(file), `${found[1]}.ts`)))
        .filter(helper => helper.startsWith(`${inside}/`))
        .some(helper => startsSomething(helper, read, inside, seen));
}

/** The test files of the fast stage of a part that start a database or a whole command, relative to the repository. */
export function heavyFiles(part, root) {
    const read = file => fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), 'utf8') : undefined;
    return fs.readdirSync(path.join(root, part.tests), { withFileTypes: true, recursive: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.test.ts'))
        .map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .filter(file => !file.includes('node_modules/') && stageOf(file) === 'fast')
        .filter(file => startsSomething(file, read))
        .sort();
}

/**
 * Runs the parts one after the other and gives the seconds of each. `run` runs a command in a folder and gives its
 * exit code; `now` gives the time in milliseconds.
 */
export function measured(run, now = () => Date.now()) {
    const seconds = {};
    for (const part of PARTS) {
        const began = now();
        if (run(part.command, part.folder) !== 0) {
            throw new Error(`The part ${part.name} of the fast stage failed: ${part.command}`);
        }
        seconds[part.name] = Math.round((now() - began) / 100) / 10;
    }
    return seconds;
}

const WHAT = 'test files that start a database or a whole command';

/** What is not at its limit, as sentences: a part with more heavy test files than its limit, or with fewer. */
export function overTheLimits(found, limits = LIMITS) {
    return Object.entries(found).filter(([name, count]) => count !== limits[name]).map(([name, count]) => count > limits[name]
        ? `The fast stage of ${name} has ${count} ${WHAT}; its limit is ${limits[name]}. A test of one unit imports that unit alone; a test that needs a database or a command belongs in the slow stage: name its file *.slow.test.ts.`
        : `The fast stage of ${name} has ${count} ${WHAT}; its limit is still ${limits[name]}. Lower the limit in tools/stages/fast-stage.mjs.`);
}
