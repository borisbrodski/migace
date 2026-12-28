import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { databases, missingRun } from './runs.mjs';
import { temporaryFolder } from '../testing/temporary-folder.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GENERATORS = path.join(ROOT, 'migql/generators');
const SERVER_TESTS = path.join(ROOT, 'migql/test/server');

// M7.12-AC-09
describe('The cases of a renamed column', () => {
    test('are played on a real server by every database that MIG-Ace generates for', () => {
        expect(databases(GENERATORS)).toContain('postgresql');
        expect(databases(GENERATORS).flatMap(database => missingRun(database, SERVER_TESTS) ?? [])).toEqual([]);
    });

    test('are missed for a database without a run, and for a run that does not play the list', () => {
        const folder = temporaryFolder('migace-databases-');
        try {
            fs.mkdirSync(path.join(folder, 'generators/postgresql'), { recursive: true });
            fs.mkdirSync(path.join(folder, 'generators/oracle'), { recursive: true });
            fs.mkdirSync(path.join(folder, 'tests'));
            fs.writeFileSync(path.join(folder, 'generators/README.md'), '');
            fs.writeFileSync(path.join(folder, 'tests/renamed-column-oracle.test.ts'), "test('one case', () => playRenamedColumnCase(RENAMED_COLUMN_CASES[0], stage));\n");
            fs.writeFileSync(path.join(folder, 'tests/renamed-column-db2.test.ts'), 'test.each(RENAMED_COLUMN_CASES.map(each => [each.name, each]))("%s", (_, given) => expect(given).toBeDefined());\n');

            expect(databases(path.join(folder, 'generators'))).toEqual(['oracle', 'postgresql']);
            expect(missingRun('postgresql', path.join(folder, 'tests'))).toBe('postgresql: there is no renamed-column-postgresql.test.ts in the tests of the server stage. Every database plays the cases of a renamed column on a real server.');
            expect(missingRun('oracle', path.join(folder, 'tests'))).toBe('oracle: renamed-column-oracle.test.ts does not play every case of RENAMED_COLUMN_CASES with playRenamedColumnCase.');
            expect(missingRun('db2', path.join(folder, 'tests'))).toBe('db2: renamed-column-db2.test.ts does not play every case of RENAMED_COLUMN_CASES with playRenamedColumnCase.');
        } finally {
            fs.rmSync(folder, { recursive: true, force: true });
        }
    });
});
