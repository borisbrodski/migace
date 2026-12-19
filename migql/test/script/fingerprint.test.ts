import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { fingerprintOf, runScript } from '@migace/postgresql';
import { createScriptDatabase, scriptWith } from './support.js';

const { bookshop, run, runFailing, rows, exec } = createScriptDatabase();

const SNIPPET = { '20260302-0900-a': ['parts:', '  - p:', '      do: delete from no_such_table'] };

const stored = () => rows("select value from mig_meta where key = 'fingerprint'");

/** The fingerprint as anybody computes it from the file, without MIG-Ace. */
function digestOf(script: string): string {
    const lines = script.split('\n').filter(line => !line.startsWith('-- @migace fingerprint '));
    return `s1:${createHash('sha256').update(lines.join('\n')).digest('hex')}`;
}

// M7.4-AC-01
describe('The fingerprint line of the script', () => {
    test('stands once, near the start, and carries the digest of the script without that line', async () => {
        const script = await scriptWith(SNIPPET);

        const lines = script.split('\n');
        const carrying = lines.filter(line => line.startsWith('-- @migace fingerprint '));
        expect(carrying).toEqual([`-- @migace fingerprint ${digestOf(script)}`]);
        expect(carrying[0]).toMatch(/^-- @migace fingerprint s1:[0-9a-f]{64}$/);
        expect(lines.indexOf(carrying[0])).toBeLessThan(5);
        expect(script.split(digestOf(script).slice(3))).toHaveLength(2);
    });

    test('is what fingerprintOf reads from a script', async () => {
        const script = await scriptWith(SNIPPET);

        expect(fingerprintOf(script)).toBe(digestOf(script));
    });

    test('a text without the line has no fingerprint', () => {
        expect(fingerprintOf('-- @migace script format=1\n')).toBeUndefined();
    });
});

// M7.4-AC-02, M4.1-AC-25
describe('The fingerprint of the script in the ledger', () => {
    test('is stored after a run without a failure, and not after a failed one', async () => {
        await bookshop();
        const before = await stored();
        const script = await scriptWith(SNIPPET);

        await runFailing(script);
        expect(await stored()).toEqual(before);
        expect(before).not.toEqual([{ value: digestOf(script) }]);

        await exec('create table no_such_table (id bigint)');
        await run(script);
        expect(await stored()).toEqual([{ value: digestOf(script) }]);
    });

    test('a run that had nothing to do stores the fingerprint of its script', async () => {
        await bookshop('create table no_such_table (id bigint)');
        const first = await scriptWith(SNIPPET);
        await run(first);
        const other = first.replace('-- @migace finally', "-- @migace statement\nselect 'another script with the same snippets'\n-- @migace finally");
        const renewed = other.replace(/^-- @migace fingerprint .*$/m, `-- @migace fingerprint ${digestOf(other)}`);

        await run(renewed);

        expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }, { outcome: 'nothing to do' }]);
        expect(digestOf(renewed)).not.toBe(digestOf(first));
        expect(await stored()).toEqual([{ value: digestOf(renewed) }]);
    });
});

// M7.4-AC-06
describe('A runner and the fingerprint line', () => {
    test('the script has format 1, and the runner sends the line as a line of a statement without reading it', async () => {
        const script = await scriptWith(SNIPPET);
        const sent: string[] = [];

        await runScript(script, async sql => {
            sent.push(sql);
            // A guard that asks whether a step is to run gets no row: nothing of the script has to run for this test.
            return [];
        }).catch(() => undefined);

        expect(script.split('\n')[0]).toBe('-- @migace script format=1');
        expect(sent[0]).toBe(`select set_config('migace.fingerprint', $migace_fingerprint$\n-- @migace fingerprint ${digestOf(script)}\n$migace_fingerprint$, false)`);
        expect(sent.filter(sql => sql.includes('-- @migace fingerprint '))).toHaveLength(1);
    });
});
