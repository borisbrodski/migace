import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { comparesATimeItself, happensWithin, holdsTheLimit, measuredLine } from './time.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TEST_FOLDERS = ['cli/test', 'core/test', 'migql/test', 'databases/postgresql/test', 'tests', 'tools', 'editors/vscode/test'];
const LEFT_OUT = new Set(['node_modules', 'out', 'dist', 'build', 'coverage']);

function files(folder: string): string[] {
    return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = `${folder}/${entry.name}`;
        return entry.isDirectory() ? (LEFT_OUT.has(entry.name) ? [] : files(file)) : /\.(ts|mts|mjs)$/.test(entry.name) ? [file] : [];
    });
}

// M7.24-AC-18
describe('A limit of time that a criterion gives for the computer of a user', () => {
    test('is held in a test with a ceiling of three times the limit, and the line says what was measured', () => {
        const said: string[] = [];

        holdsTheLimit('the start of the extension on the bookshop', 2400, 2000, { say: line => said.push(line) });
        holdsTheLimit('the start of the extension on the bookshop', 5999, 2000, { say: line => said.push(line) });

        expect(said).toEqual([
            'MEASURED the start of the extension on the bookshop: 2400 ms (the limit for a computer of a developer is 2000 ms; the ceiling of this test is 6000 ms)',
            'MEASURED the start of the extension on the bookshop: 5999 ms (the limit for a computer of a developer is 2000 ms; the ceiling of this test is 6000 ms)',
        ]);
    });

    test('fails at the ceiling, after it has said what was measured', () => {
        const said: string[] = [];

        expect(() => holdsTheLimit('an edit on 200 tables', 3000, 1000, { say: line => said.push(line) }))
            .toThrow('an edit on 200 tables took 3000 ms. The limit for a computer of a developer is 1000 ms, and the ceiling of this test, 3 times the limit, is 3000 ms.');
        expect(said).toHaveLength(1);
    });

    test('has another factor where a computer of the workflow is known to be slower', () => {
        const said: string[] = [];

        holdsTheLimit('the start of the extension on the bookshop', 11_000, 2000, { factor: 6, say: line => said.push(line) });

        expect(said[0]).toContain('the ceiling of this test is 12000 ms');
        expect(() => holdsTheLimit('the start', 12_000, 2000, { factor: 6, say: () => undefined })).toThrow('6 times the limit');
    });

    test('the line of a measurement is found in the log of a job', () => {
        expect(measuredLine('2026-12-29T18:00:01.1234567Z MEASURED an edit on 200 tables: 412 ms (the limit for a computer of a developer is 1000 ms; the ceiling of this test is 3000 ms)'))
            .toBe('an edit on 200 tables: 412 ms (the limit for a computer of a developer is 1000 ms; the ceiling of this test is 3000 ms)');
        expect(measuredLine('  ✓ a test that measured nothing')).toBeUndefined();
    });
});

// M7.24-AC-19
describe('Something that must happen within a time', () => {
    test('is another thing than a limit for a user: the time is part of what is tested, and has no factor', () => {
        happensWithin('the lock is free after the run has ended', 240, 250);

        expect(() => happensWithin('the lock is free after the run has ended', 250, 250)).toThrow('the lock is free after the run has ended: it took 250 ms, and must happen within 250 ms.');
    });
});

describe('A test that holds a time against an upper bound itself', () => {
    test.each([
        ['expect(Date.now() - started).toBeLessThan(2500);', true],
        ['expect(performance.now() - began).toBeLessThanOrEqual(10_000);', true],
        ['expect(took).toBeLessThan(15_000);', true],
        ['assert.ok(took < 500, `The finding took ${took} ms.`);', true],
        ['assert.ok(elapsed <= limit);', true],
        ['expect([...took].sort((a, b) => a - b)[3]).toBeLessThan(LIMIT);', true],
        ['holdsTheLimit("the start", took, 2000);', false],
        ['happensWithin("the lock is free", performance.now() - began, 10_000);', false],
        // Whatever the time is called.
        ['expect(longest).toBeLessThan(6 * LOCK_LIMIT);', true],
        ['expect(Math.max(...opened)).toBeLessThan(1000);', true],
        ['expect(next.at - ended).toBeLessThan(250);', true],
        // Plainly something else than a time.
        ['expect(rows.length).toBeLessThan(10);', false],
        ['expect(dump.indexOf("author")).toBeLessThan(dump.indexOf("book"));', false],
        ['expect(fs.statSync(file).size).toBeLessThan(5 * 1024 * 1024);', false],
        ['expect(files.byteLength).toBeLessThan(8 * 1024 * 1024);', false],
        ['expect(errors[0].range.start.line).toBeLessThanOrEqual(lines.end.line);', false],
        ['expect(other.state).toBeLessThan(DocumentState.Validated);', false],
        ['expect(seconds(LIMITS.lock_timeout)).toBeLessThanOrEqual(10);', false],
        // Not before a time: a slow computer cannot make it fail.
        ['assert.ok(looked > 4500, `checked ${looked} ms after it was opened`);', false],
        ['expect(took).toBeGreaterThan(900);', false],
    ])('%s: %s', (code, found) => {
        expect(comparesATimeItself(code)).toBe(found);
    });

    test('is in no test of the repository: a time goes through holdsTheLimit or happensWithin', () => {
        const own = ['tools/testing/time.test.ts', 'tools/testing/time.ts'];
        const found = TEST_FOLDERS.flatMap(files).filter(file => !own.includes(file))
            .flatMap(file => fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').flatMap((line, index) => (comparesATimeItself(line) ? [`${file}:${index + 1}`] : [])));

        expect(found).toEqual([]);
    });
});
