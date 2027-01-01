import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { failedTests, lines, measured, measuredLines, newestFinishedIsRed, results } from './result.mjs';
import { holdsTheLimit } from '../testing/time.js';

const RUNS = {
    workflow_runs: [
        { id: 5, path: '.github/workflows/build.yml', head_sha: 'eeeeeee5555', status: 'in_progress', conclusion: null, display_title: 'M7.19: an instance waits by the lock' },
        { id: 4, path: '.github/workflows/build.yml', head_sha: 'ddddddd4444', status: 'completed', conclusion: 'failure', display_title: 'M7.20: the limit counts' },
        { id: 3, path: '.github/workflows/website.yml', head_sha: 'ccccccc3333', status: 'completed', conclusion: 'failure', display_title: 'The website' },
        { id: 2, path: '.github/workflows/build.yml', head_sha: 'bbbbbbb2222', status: 'completed', conclusion: 'success', display_title: 'M7.20: the small set' },
        { id: 1, path: '.github/workflows/build.yml', head_sha: 'aaaaaaa1111', status: 'completed', conclusion: 'cancelled', display_title: 'An older push' },
    ],
};
const JOBS: Record<number, object> = {
    5: { jobs: [{ id: 51, name: 'build (ubuntu-latest)', status: 'completed', conclusion: 'success', steps: [] }, { id: 52, name: 'build (windows-latest)', status: 'in_progress', conclusion: null, steps: [] }] },
    4: {
        jobs: [
            { id: 41, name: 'build (ubuntu-latest)', status: 'completed', conclusion: 'success', steps: [] },
            { id: 42, name: 'build (windows-latest)', status: 'completed', conclusion: 'failure', steps: [{ name: 'Run npm ci', conclusion: 'success' }, { name: 'Run npm run test:tools', conclusion: 'failure' }, { name: 'Run npm run test:java', conclusion: 'failure' }] },
            { id: 43, name: 'node-download (ubuntu-latest)', status: 'completed', conclusion: 'skipped', steps: [] },
        ],
    },
    1: { jobs: [{ id: 11, name: 'build (macos-latest)', status: 'completed', conclusion: 'cancelled', steps: [{ name: 'Run npm run test:coverage', conclusion: 'cancelled' }] }] },
};
const LOGS: Record<number, string> = {
    42: [
        '2026-12-27T18:00:01.1234567Z  \u001b[31mFAIL\u001b[39m  stages/fast-stage.test.ts > The fast stage > the limit of each part is the number of heavy test files',
        '2026-12-27T18:00:01.1234567Z AssertionError: expected 13 to be 12',
        '2026-12-27T18:00:02.1234567Z FAILED org.openbrod.migace.MainCommandsTest > a command given as one text is refused: expected: <1> but was: <0>',
    ].join('\n'),
    11: '',
};

function github(runs = RUNS) {
    const asked: string[] = [];
    return {
        asked,
        api: (path: string) => {
            asked.push(path);
            return path.includes('/jobs') ? JOBS[Number(/runs\/(\d+)\/jobs/.exec(path)![1])] : runs;
        },
        log: (job: number) => (asked.push(`log of ${job}`), LOGS[job]),
    };
}

// M7.20-AC-03
describe('The result of the newest pushes, from what GitHub says', () => {
    test('the runs of the build workflow of the branch, the newest first: green, running, or red with the jobs, the steps and the tests that failed', () => {
        const hub = github();

        expect(results(hub, { branch: 'candidate', limit: 4 })).toEqual([
            { id: 5, commit: 'eeeeeee', title: 'M7.19: an instance waits by the lock', state: 'running', finished: 1, of: 2, jobs: [] },
            {
                id: 4, commit: 'ddddddd', title: 'M7.20: the limit counts', state: 'red', jobs: [{
                    name: 'build (windows-latest)', conclusion: 'failure', steps: ['npm run test:tools', 'npm run test:java'],
                    tests: ['stages/fast-stage.test.ts > The fast stage > the limit of each part is the number of heavy test files', 'org.openbrod.migace.MainCommandsTest > a command given as one text is refused'],
                }],
            },
            { id: 2, commit: 'bbbbbbb', title: 'M7.20: the small set', state: 'green', jobs: [] },
            { id: 1, commit: 'aaaaaaa', title: 'An older push', state: 'red', jobs: [{ name: 'build (macos-latest)', conclusion: 'cancelled', steps: ['npm run test:coverage'], tests: [] }] },
        ]);
        expect(hub.asked[0]).toBe('repos/{owner}/{repo}/actions/runs?branch=candidate&per_page=30');
        expect(hub.asked).toContain('repos/{owner}/{repo}/actions/runs/4/jobs?filter=latest&per_page=100');
        // The log of a job is asked only for a job that failed.
        expect(hub.asked.filter(entry => entry.startsWith('log of'))).toEqual(['log of 42', 'log of 11']);
    });

    // Seen on 1 January 2027: a job waited 57 minutes for a computer of macOS and was cancelled before a step ran. Such a job has
    // no log, GitHub answers with "not found", and the command ended with that error in place of the result.
    test('a job that was cancelled before a step ran has no log: it is named so, and no log is asked for', () => {
        const waiting = { workflow_runs: [{ id: 7, path: '.github/workflows/build.yml', head_sha: 'ggggggg7777', status: 'completed', conclusion: 'failure', display_title: 'A job that never started' }] };
        const source = { api: (path: string) => (path.includes('/jobs') ? { jobs: [{ id: 71, name: 'samples (macos-latest)', status: 'completed', conclusion: 'cancelled', steps: [] }] } : waiting),
            log: (job: number): string => { throw new Error(`gh api repos/{owner}/{repo}/actions/jobs/${job}/logs failed: gh: HTTP 404`); } };

        const found = results(source, { branch: 'candidate', limit: 3 });

        expect(found[0].jobs).toEqual([{ name: 'samples (macos-latest)', conclusion: 'cancelled', steps: [], tests: [], neverStarted: true }]);
        expect(lines(found)).toContain('    samples (macos-latest): cancelled before a step ran; it has no log. Run it again.');
    });

    test('a run that is going on names the jobs that have failed so far', () => {
        const hub = github({ workflow_runs: [{ ...RUNS.workflow_runs[0], id: 4 }] });

        expect(results(hub, { branch: 'candidate', limit: 1 })[0]).toMatchObject({ state: 'running', finished: 3, of: 3, jobs: [{ name: 'build (windows-latest)' }] });
    });

    test('the lines name the commit of every run, and under a red one each job with what failed in it', () => {
        expect(lines(results(github(), { branch: 'candidate', limit: 4 }))).toEqual([
            'running  eeeeeee  M7.19: an instance waits by the lock (1 of 2 jobs finished)',
            'RED      ddddddd  M7.20: the limit counts',
            '    build (windows-latest): failure in npm run test:tools, npm run test:java',
            '        stages/fast-stage.test.ts > The fast stage > the limit of each part is the number of heavy test files',
            '        org.openbrod.migace.MainCommandsTest > a command given as one text is refused',
            'green    bbbbbbb  M7.20: the small set',
            'RED      aaaaaaa  An older push',
            '    build (macos-latest): cancelled in npm run test:coverage',
            '',
            'The newest finished run of candidate is RED: ddddddd. Repair it before new work is pushed on top of it.',
        ]);
    });

    test('with a green newest finished run the last line says so', () => {
        const green = results(github({ workflow_runs: [RUNS.workflow_runs[0], RUNS.workflow_runs[3], RUNS.workflow_runs[4]] }), { branch: 'candidate', limit: 3 });

        expect(lines(green).at(-1)).toBe('The newest finished run of candidate is green: bbbbbbb.');
        expect(lines([])).toEqual(['No run of the build workflow was found for candidate.']);
    });
});

// M7.20-AC-10
describe('A red workflow is never left', () => {
    test('the newest finished run decides: a run that is going on does not hide a red one before it', () => {
        expect(newestFinishedIsRed(results(github(), { branch: 'candidate', limit: 4 }))).toBe(true);
    });

    test('when none of the runs that are asked for has finished, the list goes on to the newest finished one', () => {
        const hub = github({ workflow_runs: [RUNS.workflow_runs[0], { ...RUNS.workflow_runs[0], head_sha: 'fffffff6666' }, RUNS.workflow_runs[1], RUNS.workflow_runs[3]] });
        const found = results(hub, { branch: 'candidate', limit: 1 });

        expect(found.map((run: { commit: string }) => run.commit)).toEqual(['eeeeeee', 'fffffff', 'ddddddd']);
        expect(newestFinishedIsRed(found)).toBe(true);
    });

    test('a green run after a red one is green, and so is a branch without a finished run', () => {
        const hub = github({ workflow_runs: [RUNS.workflow_runs[0], RUNS.workflow_runs[3], RUNS.workflow_runs[1]] });

        expect(newestFinishedIsRed(results(hub, { branch: 'candidate', limit: 3 }))).toBe(false);
        expect(newestFinishedIsRed(results(github({ workflow_runs: [RUNS.workflow_runs[0]] }), { branch: 'candidate', limit: 3 }))).toBe(false);
    });
});

// M7.23-AC-02
describe('A push of the vault alone runs a reduced workflow', () => {
    const VAULT = { id: 7, path: '.github/workflows/vault.yml', head_sha: '7777777aaaa', status: 'completed', conclusion: 'success', display_title: 'Question 170 closed' };
    const [running, red, , green] = RUNS.workflow_runs;
    const found = (...runs: object[]) => results(github({ workflow_runs: runs } as typeof RUNS), { branch: 'candidate', limit: 2 });

    test('its run is listed with the others, and marked', () => {
        expect(found(VAULT, green)).toEqual([
            { id: 7, commit: '7777777', title: 'Question 170 closed', state: 'green', jobs: [], reduced: true },
            { id: 2, commit: 'bbbbbbb', title: 'M7.20: the small set', state: 'green', jobs: [] },
        ]);
        expect(lines(found(VAULT, green))).toEqual([
            'green    7777777  Question 170 closed (without the build)',
            'green    bbbbbbb  M7.20: the small set',
            '',
            'The newest finished run of candidate is green: 7777777, a run without the build. The newest finished full run is green: bbbbbbb.',
        ]);
    });

    test('a green run of the vault alone does not hide a red full run before it: the branch is red', () => {
        expect(newestFinishedIsRed(found(VAULT, running, red))).toBe(true);
        expect(lines(found(VAULT, running, red)).at(-1))
            .toBe('The newest finished run of candidate is green: 7777777, a run without the build. The newest finished full run is RED: ddddddd. Repair it before new work is pushed on top of it.');
    });

    test('a red run of the vault alone is red, whatever the full run before it says', () => {
        const broken = { ...VAULT, conclusion: 'failure', id: 1 };

        expect(newestFinishedIsRed(found(broken, green))).toBe(true);
        expect(lines(found(broken, green)).at(-1)).toBe('The newest finished run of candidate is RED: 7777777, a run without the build. Repair it before new work is pushed on top of it.');
    });

    test('the list goes on to the newest full run that has finished: a milestone is done by a full run', () => {
        const listed = found(VAULT, { ...VAULT, head_sha: '8888888bbbb' }, { ...VAULT, head_sha: '9999999cccc' }, running, green);

        expect(listed.map((run: { commit: string }) => run.commit)).toEqual(['7777777', '8888888', '9999999', 'eeeeeee', 'bbbbbbb']);
        expect(newestFinishedIsRed(listed)).toBe(false);
    });

    test('before any full run has finished, the run of the vault alone decides', () => {
        expect(lines(found(VAULT, running)).at(-1)).toBe('The newest finished run of candidate is green: 7777777, a run without the build. No full run has finished yet.');
        expect(newestFinishedIsRed(found(VAULT, running))).toBe(false);
    });
});

// M7.20-AC-03
describe('The tests that failed, from the log of a job', () => {
    test('a test of Vitest, with the file alone when the whole file failed, each once', () => {
        const log = [
            '2026-12-27T18:00:01.0000000Z  FAIL  test/script/phases.test.ts > A phase > is refused on a broken database',
            '2026-12-27T18:00:01.0000000Z  FAIL  test/script/phases.test.ts > A phase > is refused on a broken database',
            '2026-12-27T18:00:01.0000000Z  FAIL  test-change/test-change.test.ts [ test-change/test-change.test.ts ]',
            '2026-12-27T18:00:01.0000000Z  Test Files  2 failed (2)',
        ].join('\r\n');

        expect(failedTests(log)).toEqual(['test/script/phases.test.ts > A phase > is refused on a broken database', 'test-change/test-change.test.ts']);
    });

    test('a test of Gradle in both forms, and a test inside VS Code', () => {
        const log = [
            'FAILED org.openbrod.migace.StatusTest > says what is left: expected <a> but was <b>',
            'BuildTest > the archive holds the script() FAILED',
            '  ✓ a release file is opened read-only, with a line that says why',
            '  × the extension starts on the bookshop in under two seconds',
            '     × a test of Vitest, which has its line with FAIL too 8ms',
        ].join('\n');

        expect(failedTests(log)).toEqual(['org.openbrod.migace.StatusTest > says what is left', 'BuildTest > the archive holds the script()', 'the extension starts on the bookshop in under two seconds']);
    });
});

// M7.24-AC-18
describe('What the tests of a run measured', () => {
    test('the lines of a log that say so, each once, without the time of the log and the colours', () => {
        const log = [
            '2026-12-29T18:00:01.0000000Z MEASURED the start of the extension on the bookshop: 2400 ms (the limit for a computer of a developer is 2000 ms; the ceiling of this test is 6000 ms)',
            '2026-12-29T18:00:02.0000000Z \u001b[90mstdout\u001b[39m MEASURED names on 200 tables: checked 2100 ms after the snippet was opened',
            '2026-12-29T18:00:02.0000000Z \u001b[90mstdout\u001b[39m MEASURED names on 200 tables: checked 2100 ms after the snippet was opened',
            '2026-12-29T18:00:03.0000000Z  ✓ a test that measured nothing',
        ].join('\r\n');

        expect(measuredLines(log)).toEqual([
            'the start of the extension on the bookshop: 2400 ms (the limit for a computer of a developer is 2000 ms; the ceiling of this test is 6000 ms)',
            'names on 200 tables: checked 2100 ms after the snippet was opened',
        ]);
    });

    test('a line that a test writes for a limit of a criterion is one of them', () => {
        const said: string[] = [];
        holdsTheLimit('an edit on 200 tables', 412, 1000, { say: line => said.push(line) });

        expect(measuredLines(said.join('\n'))).toEqual(['an edit on 200 tables: 412 ms (the limit for a computer of a developer is 1000 ms; the ceiling of this test is 3000 ms)']);
    });

    test('of the newest full run that has finished, job by job: the jobs that ran, and of them those that measured', () => {
        const hub = github({ workflow_runs: [RUNS.workflow_runs[0], RUNS.workflow_runs[1], RUNS.workflow_runs[3]] });
        const logs: Record<number, string> = { 41: 'MEASURED the fast stage on 4 processors: core 3 s', 42: 'no measurement' };
        const withLogs = { ...hub, log: (job: number) => (hub.asked.push(`log of ${job}`), logs[job]) };

        expect(measured(withLogs, { branch: 'candidate' })).toEqual({ commit: 'ddddddd', jobs: [{ name: 'build (ubuntu-latest)', lines: ['the fast stage on 4 processors: core 3 s'] }] });
        // The job that was skipped has no log.
        expect(hub.asked.filter(entry => entry.startsWith('log of'))).toEqual(['log of 41', 'log of 42']);
        expect(measured(github({ workflow_runs: [RUNS.workflow_runs[0]] }), { branch: 'candidate' })).toBeUndefined();
    });
});
