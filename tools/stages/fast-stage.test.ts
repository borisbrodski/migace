import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
// @ts-expect-error: a module of the tools, written in JavaScript
import { heavyFiles, LIMITS, measured, overTheLimits, PARTS, startsSomething } from './fast-stage.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

// M7.16-AC-08, M7.20-AC-04
describe('The fast stage: what it costs is counted, and its seconds are only measured', () => {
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

    test('a test file is heavy when it starts a database or a whole command, itself or through a helper beside it', () => {
        const texts: Record<string, string> = {
            'test/plain.test.ts': "import { compare } from '../src/compare.js';",
            'test/database.test.ts': "import { PGlite } from '@electric-sql/pglite';\nconst database = new PGlite();",
            'test/command.test.ts': "const result = spawnSync('node', ['bin/mig.js']);",
            'test/through-a-helper.test.ts': "import { shop } from './support.js';",
            'test/support.ts': "import { deeper } from './fixtures/deeper.js';",
            'test/fixtures/deeper.ts': 'export const deeper = () => createDatabase();',
            'test/a-ring.test.ts': "import { one } from './one.js';",
            'test/one.ts': "import { two } from './two.js';",
            'test/two.ts': "import { one } from './one.js';",
            'test/out-of-the-tests.test.ts': "import { reader } from '../src/reader.js';",
            'src/reader.ts': 'createDatabase();',
        };
        const read = (file: string) => texts[file];

        expect(Object.keys(texts).filter(file => file.endsWith('.test.ts')).filter(file => startsSomething(file, read)))
            .toEqual(['test/database.test.ts', 'test/command.test.ts', 'test/through-a-helper.test.ts']);
    });

    test('the limit of each part is the number of heavy test files of its fast stage today; one more fails with the way out', () => {
        const found = Object.fromEntries((PARTS as Array<{ name: string }>).map(part => [part.name, (heavyFiles(part, root) as string[]).length]));

        expect(found).toEqual(LIMITS);
        expect(overTheLimits({ ...found, cli: (LIMITS as Record<string, number>).cli + 1 })).toEqual([
            `The fast stage of cli has ${(LIMITS as Record<string, number>).cli + 1} test files that start a database or a whole command; its limit is ${(LIMITS as Record<string, number>).cli}. ` +
            'A test of one unit imports that unit alone; a test that needs a database or a command belongs in the slow stage: name its file *.slow.test.ts.',
        ]);
        expect(overTheLimits(found)).toEqual([]);
    });

    test('fewer heavy files than the limit fail too, so that the limit goes down with them', () => {
        expect(overTheLimits({ core: 1, cli: 3 }, { core: 1, cli: 5 })).toEqual(['The fast stage of cli has 3 test files that start a database or a whole command; its limit is still 5. Lower the limit in tools/stages/fast-stage.mjs.']);
    });

    test('the heavy files of a part are files of its fast stage: no slow test, no test of a server', () => {
        const all = (PARTS as Array<{ name: string }>).flatMap(part => heavyFiles(part, root) as string[]);

        expect(all.filter(file => file.endsWith('.slow.test.ts') || file.includes('/test/server/') || file.includes('/e2e/'))).toEqual([]);
        expect(all).toContain('databases/postgresql/test/reader.test.ts');
        expect(all).not.toContain('core/test/compare.test.ts');
    });

    test('the seconds are printed and fail nothing', () => {
        const script = fs.readFileSync(path.join(root, 'tools/fast-stage.mjs'), 'utf8');

        expect(script).toContain('MEASURED the fast stage');
        expect(script).not.toContain('overTheLimits');
        expect(script).not.toContain('process.exitCode');
    });

    test('the workflow still measures it on Linux, after the coverage run', () => {
        const workflow = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');

        expect(workflow).toContain("      - run: node tools/fast-stage.mjs\n        if: ${{ !cancelled() && runner.os == 'Linux' }}\n");
        expect(workflow.indexOf('run: node tools/fast-stage.mjs')).toBeGreaterThan(workflow.indexOf('npm run test:coverage'));
    });
});
