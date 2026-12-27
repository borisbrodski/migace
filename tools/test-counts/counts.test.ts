import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { checked, counted, countedByGradle, countsInLog, PARTS, problemsOf, taken } from './counts.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const workflow = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');
const committed = JSON.parse(fs.readFileSync(path.join(root, 'tools/test-counts/counts.json'), 'utf8')) as Committed;

interface Committed {
    linux: Record<string, { tests: number, most: number }>
    win32: Record<string, { tests: number, most: number }>
    darwin: Record<string, { tests: number, most: number }>
    lowered: Array<{ system: string, part: string, from: number, to: number, why: string }>
}
interface Part { name: string, job: string, command: string, results?: string }

// M7.20-AC-09
describe('The number of tests of a part, counted from what its step printed', () => {
    test('the tests that passed, of every run of Vitest in the output; a skipped or a failed test is not counted', () => {
        const output = [
            ' Test Files  95 passed (95)', '      Tests  2692 passed | 3 skipped (2695)',
            ' Test Files  1 failed | 28 passed (29)', '      Tests  2 failed | 684 passed (686)',
            '\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m124 passed\u001b[39m\u001b[22m\u001b[90m (124)\u001b[39m',
        ].join('\n');

        expect(counted(output)).toBe(2692 + 684 + 124);
        expect(counted('      Tests  3 skipped (3)\n      Tests  no tests')).toBe(0);
    });

    test('the tests inside VS Code, which print a line of their own for each suite', () => {
        expect(counted('Tests in VS Code, bookshop: 17 passed, 1 failed.\nTests in VS Code, a project of another kind: 1 passed, 0 failed.')).toBe(18);
    });

    test('the tests of Gradle from its result files: what ran without the skipped and the failed', () => {
        expect(countedByGradle([
            '<?xml version="1.0"?>\n<testsuite name="org.openbrod.migace.StatusTest" tests="12" skipped="1" failures="2" errors="0" timestamp="2026-12-27T18:00:00">',
            '<testsuite name="org.openbrod.migace.SmallYamlTest" tests="30" skipped="0" failures="0" errors="1">',
        ])).toBe(9 + 29);
    });
});

// M7.20-AC-09
describe('A number that drops shows', () => {
    const file = { linux: { tools: { tests: 240, most: 240 }, java: { tests: 400, most: 400 } }, win32: {}, darwin: {}, lowered: [] };

    test('a part with fewer tests than the committed number fails, with the number and the two ways out', () => {
        expect(checked({ tools: { tests: 238, failed: false }, java: { tests: 400, failed: false } }, file, 'linux', ['tools', 'java'])).toEqual({
            problems: ['The part tools ran 238 tests on linux; tools/test-counts/counts.json has 240. A test was deleted, is skipped or is no longer found by its configuration. ' +
                'Bring it back, or take the new number with "node tools/test-counts.mjs take --why <reason>".'],
            notes: [],
        });
    });

    test('a part that was not counted fails; a part whose step failed is left to that step', () => {
        expect(checked({ java: { tests: 12, failed: true } }, file, 'linux', ['tools', 'java'])).toEqual({
            problems: ['The part tools was not counted on linux: its step did not run, or printed no number of tests.'],
            notes: ['The part java failed in its own step; its tests are not counted.'],
        });
    });

    test('more tests than the number, or a part without a number yet, pass with a note', () => {
        expect(checked({ tools: { tests: 250, failed: false } }, file, 'linux', ['tools'])).toEqual({ problems: [], notes: ['The part tools ran 250 tests on linux, 10 more than the file has.'] });
        expect(checked({ tools: { tests: 250, failed: false } }, file, 'win32', ['tools'])).toEqual({ problems: [], notes: ['The part tools ran 250 tests on win32; the file has no number for it yet.'] });
    });

    test('taking the numbers of a run raises a number, and the most that the part ever had with it', () => {
        expect(taken(file, 'linux', { tools: 250, java: 400 }, undefined, '2026-12-27')).toEqual({
            ...file, linux: { tools: { tests: 250, most: 250 }, java: { tests: 400, most: 400 } },
        });
        expect(taken(file, 'win32', { tools: 236 }, undefined, '2026-12-27').win32).toEqual({ tools: { tests: 236, most: 236 } });
    });

    test('a lower number is taken only with a reason, which is written into the file', () => {
        expect(() => taken(file, 'linux', { tools: 230, java: 400 }, undefined, '2026-12-27'))
            .toThrow('The part tools has 230 tests on linux and had 240. Say why with --why "<reason>": the reason is written into the file.');
        expect(taken(file, 'linux', { tools: 230, java: 400 }, 'ten tests of the time limits went with M7.20', '2026-12-27')).toEqual({
            ...file, linux: { tools: { tests: 230, most: 240 }, java: { tests: 400, most: 400 } },
            lowered: [{ system: 'linux', part: 'tools', from: 240, to: 230, on: '2026-12-27', why: 'ten tests of the time limits went with M7.20' }],
        });
    });

    test('a number of the file that is below the most that the part had needs its line with the reason', () => {
        const lowered = { ...file, linux: { ...file.linux, tools: { tests: 230, most: 240 } } };

        expect(problemsOf(lowered)).toEqual(['tools/test-counts/counts.json: tools has 230 tests on linux, and had 240. No line of "lowered" says why.']);
        expect(problemsOf({ ...lowered, lowered: [{ system: 'linux', part: 'tools', from: 240, to: 230, on: '2026-12-27', why: ' ' }] })).toHaveLength(1);
        expect(problemsOf({ ...lowered, lowered: [{ system: 'linux', part: 'tools', from: 240, to: 230, on: '2026-12-27', why: 'the time limits went' }] })).toEqual([]);
        expect(problemsOf(file)).toEqual([]);
    });

    test('the numbers of a run are read from the line that the last step of a job prints', () => {
        const log = [
            '2026-12-27T18:00:00.0000000Z ##[group]Run node tools/test-counts.mjs check build',
            '2026-12-27T18:00:01.0000000Z TEST-COUNTS {"system":"win32","job":"build","counts":{"tools":236,"java":398}}',
        ].join('\n');

        expect(countsInLog(log)).toEqual({ system: 'win32', job: 'build', counts: { tools: 236, java: 398 } });
        expect(countsInLog('nothing of it')).toBeUndefined();
    });

    test('the committed file follows its own rule', () => {
        expect(problemsOf(committed)).toEqual([]);
    });

    test('the committed file has a number for every part on every system, taken from a run of the workflow', () => {
        for (const system of ['linux', 'win32', 'darwin'] as const) {
            expect(Object.keys(committed[system]).sort(), system).toEqual((PARTS as Part[]).map(part => part.name).sort());
            expect(Object.values(committed[system]).every(count => Number.isInteger(count.tests) && count.tests > 0 && count.most >= count.tests), system).toBe(true);
        }
    });
});

// M7.20-AC-08
describe('Nothing leaves the workflow', () => {
    const job = (name: string) => {
        const from = workflow.indexOf(`\n  ${name}:\n`);
        const next = workflow.slice(from + 1).search(/\n {2}[a-z-]+:\n/);
        return workflow.slice(from, next < 0 ? undefined : from + 1 + next);
    };

    test('every push to a branch but main starts it', () => {
        expect(workflow).toContain('on:\n  push:\n    branches-ignore: [main]\n');
    });

    test('the build, the samples and the tests in VS Code run on Linux, Windows and macOS', () => {
        for (const name of ['build', 'samples', 'vscode']) {
            expect(job(name), name).toContain('os: [ubuntu-latest, windows-latest, macos-latest]');
        }
        // A push to candidate runs the samples and VS Code too; a feature branch runs the build.
        for (const name of ['samples', 'vscode']) {
            expect(job(name), name).toContain("    if: github.ref == 'refs/heads/candidate' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'\n");
        }
        expect(job('build').split('\n').filter(line => /^ {4}if:/.test(line))).toEqual([]);
        expect(job('package-alone')).toContain("if: github.event_name == 'push'");
    });

    test('every part of the tests has its step in its job, with its command, and none is switched off by a condition of its own', () => {
        for (const part of PARTS as Part[]) {
            const steps = job(part.job);
            const at = steps.indexOf(`node tools/counted.mjs ${part.name} ${part.command}\n`);

            expect(at, `${part.name} in the job ${part.job}`).toBeGreaterThan(0);
            expect(steps.slice(at).split('\n')[1], part.name).not.toMatch(/^\s+if: (?!\$\{\{ !cancelled\(\) \}\}$)/);
        }
        expect((PARTS as Part[]).map(part => part.name)).toEqual(['packages', 'tools', 'editor', 'acceptance', 'acceptance-slow', 'mistakes-slow', 'java', 'server', 'package', 'gradle', 'samples', 'vscode']);
    });

    test('the steps that count nothing are still there: build, lint, the fast stage measured, the package that can be published, the expected files', () => {
        const build = job('build');

        for (const step of ['- run: npm ci\n', '- run: npm run build\n', '- run: npm run lint\n', '- run: node tools/fast-stage.mjs\n', 'run: npm publish --dry-run\n', '- run: npm run test:generate\n', 'run: cat dist/package-times.txt\n']) {
            expect(build, step).toContain(step);
        }
        expect(job('package-alone')).toContain('node alone.mjs migace-*.tgz');
    });

    test('each job with counted parts ends by holding the numbers against the committed file, also after a failed step', () => {
        for (const name of ['build', 'samples', 'vscode']) {
            expect(job(name), name).toContain(`      - run: node tools/test-counts.mjs check ${name}\n        if: \${{ !cancelled() }}\n`);
        }
    });

    test('the jobs of the night are still there', () => {
        for (const name of ['node-download', 'oldest-postgresql', 'postgresql-functions']) {
            expect(job(name), name).toContain("if: github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'");
        }
        expect(workflow).toContain("    - cron: '0 3 * * *'");
    });
});
