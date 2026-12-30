import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { filesOfTests, OF_THE_TESTER } from './test-files.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const every = () => true;

describe('The files that the checks of the tests read', () => {
    test('are the files under a folder, with their path from the root of the repository', () => {
        const found = filesOfTests('tools/testing', every);

        expect(found).toContain('tools/testing/test-files.test.ts');
        expect(found).toContain('tools/testing/example/vitest.config.ts');
        expect(filesOfTests('tools/testing', file => file.endsWith('.config.ts'))).toEqual(found.filter(file => file.endsWith('.config.ts')));
    });

    test('leave out what a build or an install writes', () => {
        const found = filesOfTests('cli', every);

        expect(found).toContain('cli/package.json');
        expect(found.filter(file => /\/(node_modules|out|dist|build|coverage)\//.test(file))).toEqual([]);
    });

    // M7.27-AC-02
    test('leave out the folder of the tester, whose scripts are no tests of the product', () => {
        expect(OF_THE_TESTER).toBe('tests/field');
        expect(fs.readdirSync(path.join(ROOT, OF_THE_TESTER)).length).toBeGreaterThan(0);

        const found = filesOfTests('tests', every);

        expect(found.filter(file => file.startsWith('tests/field/'))).toEqual([]);
        expect(found).toContain('tests/samples/support.ts');
        expect(filesOfTests(OF_THE_TESTER, every)).toEqual([]);
    });
});
