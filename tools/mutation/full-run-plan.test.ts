import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { chunksOf, filesOf, javaScoreOf, mergeReports, nextStep, planOf, scoreOf, survivorsOf } from './full-run-plan.mjs';
import { temporaryFolder } from '../testing/temporary-folder.js';

function folderWith(files: Record<string, string>): string {
    const root = temporaryFolder('migace-full-run-');
    for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
        fs.writeFileSync(path.join(root, name), text);
    }
    return root;
}

const mutant = (status: string, line = 1, mutatorName = 'ConditionalExpression', replacement = 'false') =>
    ({ id: `${line}-${status}`, mutatorName, replacement, status, location: { start: { line, column: 1 }, end: { line, column: 2 } } });

describe('The files of a package', () => {
    test('are the TypeScript files below each folder of a pattern, without the excluded folders and files, sorted', () => {
        const root = folderWith({
            'pkg/src/b.ts': '', 'pkg/src/a.ts': '', 'pkg/src/deep/c.ts': '', 'pkg/src/notes.md': '',
            'pkg/src/generated/g.ts': '', 'pkg/src/skip.ts': '', 'pkg/gen/d.ts': '',
        });

        expect(filesOf(['pkg/src/**/*.ts', 'pkg/gen/**/*.ts', '!pkg/src/generated/**', '!pkg/src/skip.ts'], root))
            .toEqual(['pkg/gen/d.ts', 'pkg/src/a.ts', 'pkg/src/b.ts', 'pkg/src/deep/c.ts']);
    });
});

describe('The chunks of a package', () => {
    test('group files in their order up to a number of lines; a larger file is a chunk of its own', () => {
        const files = [{ path: 'a', lines: 300 }, { path: 'b', lines: 300 }, { path: 'c', lines: 300 }, { path: 'd', lines: 900 }, { path: 'e', lines: 10 }];

        expect(chunksOf(files, 700)).toEqual([['a', 'b'], ['c'], ['d'], ['e']]);
    });
});

describe('The plan of a full run', () => {
    const plan = planOf('abc1234', [
        { package: 'core', chunks: [['core/src/a.ts']] },
        { package: 'postgresql', chunks: [['p/a.ts'], ['p/b.ts']] },
    ], true);

    test('has a step for every chunk, numbered within its package, and the Java runner last', () => {
        expect(plan).toEqual({
            commit: 'abc1234',
            steps: [
                { id: 'core-1', kind: 'stryker', package: 'core', files: ['core/src/a.ts'], done: false },
                { id: 'postgresql-1', kind: 'stryker', package: 'postgresql', files: ['p/a.ts'], done: false },
                { id: 'postgresql-2', kind: 'stryker', package: 'postgresql', files: ['p/b.ts'], done: false },
                { id: 'java', kind: 'java', done: false },
            ],
        });
    });

    test('goes on with the first step that is not done, and has none when all are done', () => {
        const half = { ...plan, steps: plan.steps.map((step: { id: string }) => ({ ...step, done: step.id === 'core-1' })) };

        expect(nextStep(half).id).toBe('postgresql-1');
        expect(nextStep({ ...plan, steps: plan.steps.map((step: object) => ({ ...step, done: true })) })).toBeUndefined();
    });

    test('has no Java step without a JDK', () => {
        expect(planOf('abc1234', [{ package: 'core', chunks: [['a.ts']] }], false).steps.map((step: { id: string }) => step.id)).toEqual(['core-1']);
    });
});

describe('The reports of the chunks', () => {
    const first = { schemaVersion: '2', thresholds: { high: 90 }, files: { 'a.ts': { mutants: [mutant('Killed')] } }, testFiles: { 't1.ts': { tests: [{ id: '1' }] } } };
    const second = { schemaVersion: '2', thresholds: { high: 90 }, files: { 'b.ts': { mutants: [mutant('Survived')] } }, testFiles: { 't1.ts': { tests: [{ id: '1' }] }, 't2.ts': { tests: [] } } };

    test('are merged into one report with the files and the test files of all', () => {
        const merged = mergeReports([first, second]);

        expect(Object.keys(merged.files)).toEqual(['a.ts', 'b.ts']);
        expect(Object.keys(merged.testFiles)).toEqual(['t1.ts', 't2.ts']);
        expect(merged.schemaVersion).toBe('2');
    });

    test('give the score of Stryker: killed and timed out of all that a test could notice', () => {
        const report = { files: { 'a.ts': { mutants: [mutant('Killed'), mutant('Timeout'), mutant('Survived'), mutant('NoCoverage'), mutant('Ignored'), mutant('CompileError')] } } };

        expect(scoreOf(report)).toEqual({ detected: 2, total: 4 });
    });

    test('list every mutant that survived or that no test reaches, with its place and its change', () => {
        const report = { files: { 'a.ts': { mutants: [mutant('Killed', 3), mutant('Survived', 7, 'EqualityOperator', 'a <= b'), mutant('NoCoverage', 9, 'BlockStatement', '{}')] } } };

        expect(survivorsOf(report)).toEqual(['a.ts:7 Survived EqualityOperator: a <= b', 'a.ts:9 NoCoverage BlockStatement: {}']);
    });
});

describe('The report of PIT', () => {
    test('gives the mutations that a test detected, of all', () => {
        const xml = '<mutations><mutation detected=\'true\' status=\'KILLED\'></mutation><mutation detected=\'false\' status=\'SURVIVED\'></mutation>'
            + '<mutation detected=\'true\' status=\'TIMED_OUT\'></mutation></mutations>';

        expect(javaScoreOf(xml)).toEqual({ detected: 2, total: 3 });
    });
});
