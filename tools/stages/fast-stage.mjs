// The time of the fast stage, "npm test", part by part. The stage is run in every cycle of test-driven work, so it has
// a limit: five minutes on the Linux computer of the workflow, and a limit for each part. A test that takes seconds
// belongs in the slow stage.

/** The parts of "npm test", in its order: the folder in which the command of each runs. */
export const PARTS = [
    { name: 'core', folder: 'core', command: 'npm test' },
    { name: 'migql', folder: 'migql', command: 'npm test' },
    { name: 'databases/postgresql', folder: 'databases/postgresql', command: 'npm test' },
    { name: 'cli', folder: 'cli', command: 'npm test' },
    { name: 'tools', folder: '.', command: 'npm run test:tools' },
    { name: 'editor', folder: '.', command: 'npm run test:editor' },
    { name: 'acceptance', folder: '.', command: 'npm run test:acceptance' },
];

/** The seconds that the whole fast stage may take on the Linux computer of the workflow. */
export const TOTAL = 300;

/**
 * The seconds that each part may take there. The journal of M7.16 has what was measured and the reason for each number.
 */
export const LIMITS = { 'core': 15, 'migql': 150, 'databases/postgresql': 80, 'cli': 150, 'tools': 30, 'editor': 15, 'acceptance': 120 };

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

const shown = seconds => Math.round(seconds * 10) / 10;

/** What is over its limit, as sentences: a part, and the stage as a whole. */
export function overTheLimits(seconds, limits = LIMITS, total = TOTAL) {
    const parts = Object.entries(seconds).filter(([name, took]) => took > limits[name])
        .map(([name, took]) => `The fast stage of ${name} took ${shown(took)} s; its limit is ${limits[name]} s.`);
    const whole = Object.values(seconds).reduce((sum, took) => sum + took, 0);
    return whole > total
        ? [...parts, `The fast stage took ${shown(whole)} s as a whole; its limit is ${total} s. A test that takes seconds belongs in the slow stage: name its file *.slow.test.ts.`]
        : parts;
}
