import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { writeReport } from './server/report-file.js';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

// M7.26-AC-04
describe('The report that a test on a server leaves in the build folder', () => {
    test('is written into its folder, which is made when it is not there', () => {
        const folder = path.join(temporaryFolder('migace-report-'), 'build', 'psql-report');

        writeReport(folder, 'transcript.txt', '$ psql\n');

        expect(fs.readFileSync(path.join(folder, 'transcript.txt'), 'utf8')).toBe('$ psql\n');
    });

    test('that cannot be written says what the test needs, and what the system said', () => {
        // A file stands where the folder would be: no user can make the folder.
        const blocked = path.join(temporaryFolder('migace-report-'), 'build');
        fs.writeFileSync(blocked, '');
        const folder = path.join(blocked, 'psql-report');

        let message = '';
        try {
            writeReport(folder, 'transcript.txt', '$ psql\n');
        } catch (error) {
            message = (error as Error).message;
        }

        expect(message.startsWith(`This test writes its report to ${path.join(folder, 'transcript.txt')}: the user who runs the tests must be able to write there. The system says: E`)).toBe(true);
    });
});
