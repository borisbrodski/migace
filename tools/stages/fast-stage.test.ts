import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { LIMITS, measured, overTheLimits, PARTS, TOTAL } from './fast-stage.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

// M7.16-AC-08
describe('The time of the fast stage', () => {
    test('is measured part by part, in the order of "npm test": the packages, the tools, the extension and the scenarios', () => {
        const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

        expect((PARTS as Array<{ name: string }>).map(part => part.name)).toEqual(['core', 'migql', 'databases/postgresql', 'cli', 'tools', 'editor', 'acceptance']);
        expect(scripts.test).toBe('npm run test --workspaces --if-present && npm run test:tools && npm run test:editor && npm run test:acceptance');
        expect(Object.keys(LIMITS as object).sort()).toEqual((PARTS as Array<{ name: string }>).map(part => part.name).sort());
    });

    test('measuring runs the command of each part and takes its seconds; a part that fails stops it', () => {
        const ran: string[] = [];
        let now = 0;
        const run = (command: string, folder: string) => {
            ran.push(`${folder}: ${command}`);
            now += command.includes('acceptance') ? 61_400 : 2_000;
            return command.includes('editor') ? 1 : 0;
        };

        expect(() => measured(run, () => now)).toThrow('The part editor of the fast stage failed: npm run test:editor');
        expect(ran.slice(0, 5)).toEqual(['core: npm test', 'migql: npm test', 'databases/postgresql: npm test', 'cli: npm test', '.: npm run test:tools']);
        expect(measured((command: string) => (now += command.includes('acceptance') ? 61_400 : 2_000, 0), () => now))
            .toEqual({ 'core': 2, 'migql': 2, 'databases/postgresql': 2, 'cli': 2, 'tools': 2, 'editor': 2, 'acceptance': 61.4 });
    });

    test('a part over its limit is named with both numbers, and so is the whole stage over five minutes', () => {
        const limits = { core: 10, cli: 100 };

        expect(overTheLimits({ core: 3, cli: 99.9 }, limits, 300)).toEqual([]);
        expect(overTheLimits({ core: 12, cli: 140.26 }, limits, 300)).toEqual([
            'The fast stage of core took 12 s; its limit is 10 s.', 'The fast stage of cli took 140.3 s; its limit is 100 s.',
        ]);
        expect(overTheLimits({ core: 9, cli: 95 }, limits, 100)).toEqual(['The fast stage took 104 s as a whole; its limit is 100 s. A test that takes seconds belongs in the slow stage: name its file *.slow.test.ts.']);
        // Five minutes on a computer of usual speed; the limit that fails has the spread of the shared computers in it.
        expect(TOTAL).toBeGreaterThanOrEqual(300);
        expect(TOTAL).toBeLessThanOrEqual(375);
    });

    test('where it was measured on the Linux computer of the workflow, it is within the limits', () => {
        const file = path.join(root, 'build/fast-stage.json');
        // The file is written by "node tools/fast-stage.mjs", which the workflow runs on Linux before these tests.
        const found = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) as { workflow: boolean, seconds: Record<string, number> } : undefined;

        expect(found?.workflow ? overTheLimits(found.seconds) : []).toEqual([]);
    });

    test('the workflow measures it on Linux, before the tests of the tools read what was measured', () => {
        const workflow = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');

        expect(workflow).toContain("      - run: node tools/fast-stage.mjs\n        if: ${{ !cancelled() && runner.os == 'Linux' }}\n");
        expect(workflow.indexOf('run: node tools/fast-stage.mjs')).toBeLessThan(workflow.indexOf('run: npm run test:tools'));
        expect(workflow.indexOf('run: node tools/fast-stage.mjs')).toBeGreaterThan(workflow.indexOf('run: npm run test:coverage'));
    });
});
