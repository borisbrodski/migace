// The time of the fast stage, "npm test", part by part. The stage is run before every commit, so it has a limit on
// the Linux computer of the workflow, and a limit for each part. A test that takes seconds belongs in the slow stage.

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

/**
 * The seconds at which the whole fast stage fails on the Linux computer of the workflow. The aim is five minutes on
 * a computer of usual speed. The computers of the workflow are shared, and the same tests took a third longer on one
 * of them than on another: this is the time of the slower one and a sixth more.
 */
export const TOTAL = 370;

/**
 * The seconds at which each part fails there, set in the same way. The journal of M7.16 has what was measured.
 */
export const LIMITS = { 'core': 10, 'migql': 145, 'databases/postgresql': 80, 'cli': 70, 'tools': 10, 'editor': 5, 'acceptance': 75 };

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
