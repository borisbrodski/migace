import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { fingerprintOf, LEDGER_FORMAT, runOn, runScript } from '@openbrod/migace-postgresql';
import { fromDump } from './proof-support.js';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, createScriptDatabase, scriptOf, scriptWith } from './support.js';

const { bookshop, bookshopWithLedger, bare, launch, run, runFailing, rows, exec, schema, session } = createScriptDatabase();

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

describe('The fingerprint in the row of a run', () => {
    const runs = () => rows('select outcome, fingerprint from mig_run order by id');

    // M7.6-AC-01
    test('is the fingerprint of the script that ran, in a ledger of format 4', async () => {
        await bookshop('create table no_such_table (id bigint)');
        const script = await scriptWith(SNIPPET);

        await run(script);

        expect(LEDGER_FORMAT).toBe(4);
        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: '4' }]);
        expect(await runs()).toEqual([{ outcome: 'done', fingerprint: digestOf(script) }]);
    });

    // M7.6-AC-03
    test('is written when the run starts: a failed run has it, and the meta table keeps the fingerprint of the last run without a failure', async () => {
        await bookshop();
        const before = await stored();
        const script = await scriptWith(SNIPPET);

        await runFailing(script);

        expect(await runs()).toEqual([{ outcome: 'failed', fingerprint: digestOf(script) }]);
        expect(await stored()).toEqual(before);
        expect(before).not.toEqual([{ value: digestOf(script) }]);
    });

    // M7.6-AC-02
    test('a ledger of format 3 is brought to format 4 by the next run; its runs from before have no fingerprint', async () => {
        const database = await fromDump(fileURLToPath(new URL('./fixtures/bookshop-baseline-ledger-format-3.sql', import.meta.url)));
        const query = (sql: string) => database.query(sql);
        expect(await query("select value from mig_meta where key = 'format'")).toEqual([{ value: '3' }]);
        await database.send("insert into mig_run (started_at, ended_at, outcome) values (timestamptz '2026-01-01 00:00:00+00', timestamptz '2026-01-01 00:01:00+00', 'done')");
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });

        const { failure } = await runOn(database, script, 'public');

        expect(failure).toBeUndefined();
        expect(await query("select value from mig_meta where key = 'format'")).toEqual([{ value: '4' }]);
        expect(await query('select outcome, fingerprint from mig_run order by id')).toEqual([{ outcome: 'done', fingerprint: null }, { outcome: 'done', fingerprint: digestOf(script) }]);
    });
});

describe('The first check of a launcher', () => {
    const LEDGER = ['mig_meta', 'mig_run', 'mig_snippet', 'mig_part_run', 'mig_log', 'mig_object', 'mig_batch'];
    const ledger = async () => Object.fromEntries(await Promise.all(LEDGER.map(async table => [table, await rows(`select * from ${table} order by 1, 2`)])));
    const READY = 'create table no_such_table (id bigint)';

    // M7.6-AC-05, M7.6-AC-08
    test('sends no statement of the script to a database that holds its fingerprint, and reads only: the ledger is as before', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        const before = await ledger();

        const { notices, statements } = await launch(script);

        expect(notices).toEqual([`The database is up to date: ${digestOf(script)}.`]);
        expect(statements).toBe(0);
        expect(await ledger()).toEqual(before);
        expect(await session("select count(*)::integer as locks from pg_locks where locktype = 'advisory'")).toEqual([{ locks: 0 }]);
    });

    // M7.6-AC-06
    test('sends the script when the database holds the fingerprint of another script', async () => {
        await bookshop(READY);
        await run(await scriptWith(SNIPPET));
        const next = await scriptWith({ ...SNIPPET, '20260303-0900-b': ['parts:', '  - p:', '      do: delete from no_such_table where id < 0'] });

        const { notices, statements } = await launch(next);

        expect(statements).toBeGreaterThan(10);
        expect(notices).toContain('20260303-0900-b, part p: done');
        expect(await stored()).toEqual([{ value: digestOf(next) }]);
    });

    // M7.6-AC-06
    test('sends the script to a schema without a ledger, and to a ledger without a fingerprint', async () => {
        await bare();
        const install = await launch(await scriptWith(SNIPPET));
        await bookshop(READY);
        await exec("delete from mig_meta where key = 'fingerprint'");
        const first = await launch(await scriptWith(SNIPPET));

        expect(install.notices).toContain('Installed. Every snippet is recorded as included.');
        expect(first.notices).toContain('20260302-0900-a, part p: done');
    });

    // M7.6-AC-06
    test('the question is no error for a schema without a ledger and for a ledger without a fingerprint: no row, and a row without a value', async () => {
        const script = await scriptWith(SNIPPET);
        const question = /^-- @migace stored-fingerprint\n([\s\S]*?)\n-- @migace /m.exec(script)![1];
        const ask = async () => {
            await session(`select set_config('migace.schema', '${schema()}', false)`);
            try {
                return await session(question);
            } finally {
                await session("select set_config('migace.schema', '', false)");
            }
        };

        await bare();
        expect(await ask()).toEqual([]);
        await bookshop();
        await exec("delete from mig_meta where key = 'fingerprint'");
        expect(await ask()).toEqual([{ fingerprint: null }]);
        await run(script).catch(() => undefined);
        await exec('create table no_such_table (id bigint)');
        await run(script);
        expect(await ask()).toEqual([{ fingerprint: digestOf(script) }]);
    });

    // M7.6-AC-06
    test('sends the script when the database refuses the question, and the script says what is wrong', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        const broken = script.replace(/^-- @migace stored-fingerprint\n/m, "-- @migace stored-fingerprint\nselect 1 / 0 as no_answer union all\n");
        expect(broken).not.toBe(script);

        const { statements } = await launch(broken, undefined, { fingerprintFile: { text: JSON.stringify({ fingerprint: digestOf(script), script: 'a.sql', 'ledger-prefix': 'mig_', format: 2 }), script: 'a.sql' } });

        expect(statements).toBeGreaterThan(10);
    });

    // M7.6-AC-07
    test('sends the script to a database that is up to date when replace_objects is all, and when the launcher is told to send it always', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);

        const all = await launch(script, { schema: schema(), replace_objects: 'all' });
        const always = await launch(script, undefined, { always: true });

        expect(all.statements).toBeGreaterThan(10);
        expect(always.statements).toBe(all.statements);
        expect(always.notices).toContain('Nothing to do.');
    });

    // M7.6-AC-09
    test('looks at the ledger of the schema of the run only, with the prefix of the script', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        const upToDate = schema();
        await bookshop(READY);

        // Another schema of the same database, where this script has not run: the fingerprint of the first schema does not count.
        const other = await launch(script);
        expect(other.notices).toContain('20260302-0900-a, part p: done');
        expect((await launch(script, { schema: upToDate })).statements).toBe(0);

        // A ledger with another prefix in the same schema is another ledger.
        await bookshopWithLedger('lg_');
        await exec(READY);
        const prefixed = await scriptWith(SNIPPET, { ledgerPrefix: 'lg_' });
        await run(prefixed);
        await exec("create table mig_meta (key text primary key, value text not null); insert into mig_meta values ('fingerprint', 'x')");
        expect((await launch(prefixed)).statements).toBe(0);
        await exec(`update mig_meta set value = '${digestOf(prefixed)}'; update lg_meta set value = 'x' where key = 'fingerprint'`);
        expect((await launch(prefixed)).statements).toBeGreaterThan(10);
    });

    // M7.6-AC-09
    test('without the parameter schema it looks at the schema of the session, as the script does', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        await session(`set search_path to ${schema()}`);
        try {
            expect((await launch(script, {})).statements).toBe(0);
        } finally {
            await session('set search_path to public');
        }
    });
});

// M7.6-AC-11
describe('The proof and the first check', () => {
    test('the proof always sends the script: its second run is a run of the script that finds nothing to do', async () => {
        const database = await fromDump(fileURLToPath(new URL('./fixtures/bookshop-baseline-ledger-format-3.sql', import.meta.url)));
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        await runOn(database, script, 'public');

        const second = await runOn(database, script, 'public');

        expect(second.notices).toContain('Nothing to do.');
        expect(second.notices.join('\n')).not.toContain('up to date');
        expect(await database.query('select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }, { outcome: 'nothing to do' }]);
    });
});
