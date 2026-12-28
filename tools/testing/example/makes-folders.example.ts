import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { temporaryFolder } from '../temporary-folder.js';

// Run by temporary-folder.test.ts as a test file of its own. It writes the folders it made into the file that
// MIGACE_EXAMPLE_REPORT names, one in a line, and the test looks after the run whether they are gone.
const report = (folder: string) => fs.appendFileSync(process.env.MIGACE_EXAMPLE_REPORT as string, `${folder}\n`);

const whileTheFileIsRead = temporaryFolder('migace-example-read-');
report(whileTheFileIsRead);
let beforeTheTests = '';

beforeAll(() => {
    beforeTheTests = temporaryFolder('migace-example-before-');
    report(beforeTheTests);
});

afterAll(() => {
    // A hook of the test file runs before the folders go: a server that the file stops here still has its files.
    expect(fs.existsSync(whileTheFileIsRead)).toBe(true);
});

test('a folder that a test makes is there while the tests of the file run', () => {
    const inATest = temporaryFolder('migace-example-test-');
    report(inATest);
    fs.mkdirSync(path.join(inATest, 'a', 'b'), { recursive: true });
    fs.writeFileSync(path.join(inATest, 'a', 'b', 'file.txt'), 'text');
    // What a test made read-only goes too.
    fs.chmodSync(path.join(inATest, 'a', 'b'), 0o555);

    expect([whileTheFileIsRead, beforeTheTests, inATest].map(folder => fs.statSync(folder).isDirectory())).toEqual([true, true, true]);
});

test('a later test of the file still finds the folder of an earlier one', () => {
    expect(fs.readFileSync(process.env.MIGACE_EXAMPLE_REPORT as string, 'utf8').trim().split('\n').map(folder => fs.existsSync(folder))).toEqual([true, true, true]);
});
