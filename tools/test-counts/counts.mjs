// The number of tests of each part of the workflow, held against the numbers of a committed file, so that a test
// that is deleted, skipped or no longer found by its configuration shows. The workflow counts: a step runs its
// command through tools/counted.mjs, and the last step of a job compares and prints the numbers.

/** The file with the committed numbers, relative to the repository. */
export const FILE = 'tools/test-counts/counts.json';

/**
 * The parts: the job of the workflow, the command of the step, and for a build of Gradle the folder of its result
 * files, because Gradle prints no number.
 */
export const PARTS = [
    { name: 'packages', job: 'build', command: 'npm run test:coverage' },
    { name: 'tools', job: 'build', command: 'npm run test:tools' },
    { name: 'editor', job: 'build', command: 'npm run test:editor' },
    { name: 'acceptance', job: 'build', command: 'npm run test:acceptance' },
    { name: 'acceptance-slow', job: 'build', command: 'npm run test:acceptance:slow' },
    { name: 'mistakes-slow', job: 'build', command: 'npm run test:mistakes:slow' },
    { name: 'java', job: 'build', command: 'npm run test:java', results: 'clients/java/build/test-results' },
    { name: 'server', job: 'build', command: 'npm run test:server' },
    { name: 'package', job: 'build', command: 'npm run test:package' },
    { name: 'gradle', job: 'build', command: 'npm run test:gradle', results: 'clients/gradle/build/test-results' },
    { name: 'samples', job: 'samples', command: 'npm run test:samples' },
    { name: 'vscode', job: 'vscode', command: 'npm run test:vscode' },
];

// eslint-disable-next-line no-control-regex
const plain = text => text.replace(/\u001b\[[0-9;]*m/g, '');
const sum = numbers => numbers.reduce((total, number) => total + number, 0);

/** The tests that passed, from what a command printed: every summary of Vitest, and the lines of the tests in VS Code. */
export function counted(output) {
    const text = plain(output);
    const ofVitest = [...text.matchAll(/^\s*Tests {2}.*?\b(\d+) passed\b/gm)].map(found => Number(found[1]));
    const inTheEditor = [...text.matchAll(/^Tests in VS Code, .*: (\d+) passed\b/gm)].map(found => Number(found[1]));
    return sum(ofVitest) + sum(inTheEditor);
}

/** The tests that passed, from the result files of a build of Gradle. */
export function countedByGradle(files) {
    return sum(files.map(text => {
        const suite = /<testsuite\b[^>]*>/.exec(text)?.[0] ?? '';
        const number = name => Number(new RegExp(`\\b${name}="(\\d+)"`).exec(suite)?.[1] ?? 0);
        return number('tests') - number('skipped') - number('failures') - number('errors');
    }));
}

/**
 * The counts of a job against the committed numbers of a system. `found` has for each counted part its tests and
 * whether its step failed; `parts` are the names of the parts of the job.
 */
export function checked(found, committed, system, parts) {
    const problems = [];
    const notes = [];
    for (const part of parts) {
        const known = committed[system]?.[part]?.tests;
        const now = found[part];
        if (now === undefined) {
            problems.push(`The part ${part} was not counted on ${system}: its step did not run, or printed no number of tests.`);
        } else if (now.failed) {
            notes.push(`The part ${part} failed in its own step; its tests are not counted.`);
        } else if (known === undefined) {
            notes.push(`The part ${part} ran ${now.tests} tests on ${system}; the file has no number for it yet.`);
        } else if (now.tests < known) {
            problems.push(`The part ${part} ran ${now.tests} tests on ${system}; ${FILE} has ${known}. A test was deleted, is skipped or is no longer found by its configuration. ` +
                'Bring it back, or take the new number with "node tools/test-counts.mjs take --why <reason>".');
        } else if (now.tests > known) {
            notes.push(`The part ${part} ran ${now.tests} tests on ${system}, ${now.tests - known} more than the file has.`);
        }
    }
    return { problems, notes };
}

/**
 * The committed numbers with the counts of a run on one system taken in. A number that drops needs `why`, and gets
 * a line in `lowered`; `most` keeps the highest number that the part ever had.
 */
export function taken(committed, system, counts, why, today) {
    const before = committed[system] ?? {};
    const lowered = [...committed.lowered];
    const after = { ...before };
    for (const [part, tests] of Object.entries(counts)) {
        const had = before[part];
        if (had !== undefined && tests < had.tests) {
            if (why === undefined || why.trim() === '') {
                throw new Error(`The part ${part} has ${tests} tests on ${system} and had ${had.tests}. Say why with --why "<reason>": the reason is written into the file.`);
            }
            lowered.push({ system, part, from: had.tests, to: tests, on: today, why });
        }
        after[part] = { tests, most: Math.max(tests, had?.most ?? 0) };
    }
    return { ...committed, [system]: after, lowered };
}

/** What is wrong with the committed numbers themselves: a number below the most of its part without a reason. */
export function problemsOf(committed) {
    return ['linux', 'win32', 'darwin'].flatMap(system => Object.entries(committed[system] ?? {})
        .filter(([part, { tests, most }]) => tests < most && !committed.lowered.some(line => line.system === system && line.part === part && line.to === tests && line.why.trim() !== ''))
        .map(([part, { tests, most }]) => `${FILE}: ${part} has ${tests} tests on ${system}, and had ${most}. No line of "lowered" says why.`));
}

/** The line that the last step of a job prints. */
export const MARK = 'TEST-COUNTS ';

/** The counts of a job, from its log. */
export function countsInLog(log) {
    const line = plain(log).split('\n').map(text => text.replace(/\r$/, '')).find(text => text.includes(MARK) && text.trimEnd().endsWith('}'));
    return line === undefined ? undefined : JSON.parse(line.slice(line.indexOf(MARK) + MARK.length));
}
