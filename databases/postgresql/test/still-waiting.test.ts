import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { watcher } from '../src/still-waiting.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

/** Keeps the thread of the test busy, as a database in the process does when it does not return: nothing else of this thread runs. */
function busyFor(milliseconds: number): void {
    const end = Date.now() + milliseconds;
    while (Date.now() < end) {
        // Nothing: the thread is held.
    }
}

const report = () => path.join(temporaryFolder('migace-waiting-'), 'said.txt');
const said = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

// M7.25-AC-01: no command waits for a database without an end and without a word.
describe('A call of the database in memory that does not return', () => {
    test('is named after a time, though the call holds the whole thread, and again after the same time', async () => {
        const file = report();
        const watch = watcher({ after: 300, to: file });

        await watch('writing the dump of the database', async () => busyFor(1000));

        const lines = said(file).split('\n').filter(line => line !== '');
        expect(lines.length).toBeGreaterThanOrEqual(2);
        expect(lines[0]).toMatch(/^mig: the PostgreSQL in memory has been writing the dump of the database for \d+ seconds? and has not answered\. A call of this kind takes seconds as a rule\. Stop the command with Ctrl\+C if this goes on\.$/);
        watch.end();
    });

    test('that returns in time is not named, and neither is the time between two calls', async () => {
        const file = report();
        const watch = watcher({ after: 300, to: file });

        await watch('running a statement', async () => busyFor(50));
        await pause(600);
        expect(await watch('answering a question', async () => 'answer')).toBe('answer');

        expect(said(file)).toBe('');
        watch.end();
    });

    test('that fails gives its error on, and the watch ends with it', async () => {
        const file = report();
        const watch = watcher({ after: 300, to: file });

        await expect(watch('running a statement', async () => { throw new Error('refused'); })).rejects.toThrow('refused');
        await pause(600);

        expect(said(file)).toBe('');
        watch.end();
    });

    test('inside another call that is watched counts as that call: the outer one is named', async () => {
        const file = report();
        const watch = watcher({ after: 300, to: file });

        await watch('writing the dump of the database', async () => {
            await watch('running a statement', async () => undefined);
            busyFor(700);
        });

        expect(said(file)).toContain('has been writing the dump of the database for');
        expect(said(file)).not.toContain('running a statement');
        watch.end();
    });
});
