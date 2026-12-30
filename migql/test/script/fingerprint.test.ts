import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { describeScript, fingerprintOf, LEDGER_FORMAT, runOn, runScript } from '@openbrod/migace-postgresql';
import { fromDump } from './proof-support.js';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, createScriptDatabase, FINALLY, scriptOf, scriptWith, storedFingerprintQuery } from './support.js';

const { bookshop, bookshopWithLedger, bare, launch, run, runFailing, rows, exec, schema, session } = createScriptDatabase();

const SNIPPET = { '20260302-0900-a': ['parts:', '  - p:', '      do: delete from no_such_table'] };

const stored = () => rows("select value from mig_meta where key = 'fingerprint'");

/** The fingerprint as anybody computes it from the file, without MIG-Ace. */
function digestOf(script: string): string {
    const lines = script.split('\n').filter(line => !line.startsWith('-- @migace fingerprint '));
    return `s1:${createHash('sha256').update(lines.join('\n')).digest('hex')}`;
}

/** The same for a script that says more about itself: the lines of that block are left out too. */
function digestWithout(script: string): string {
    const lines = script.split('\n').filter(line => !/^-- @migace (fingerprint|release|revision|built|migace|releases) /.test(line));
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
        expect(fingerprintOf('-- @migace script format=3\n')).toBeUndefined();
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
        const other = first.replace(FINALLY, `select 'another script with the same snippets'\n;\n${FINALLY}`);
        const renewed = other.replace(/^-- @migace fingerprint .*$/m, `-- @migace fingerprint ${digestOf(other)}`);

        await run(renewed);

        expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }, { outcome: 'nothing to do' }]);
        expect(digestOf(renewed)).not.toBe(digestOf(first));
        expect(await stored()).toEqual([{ value: digestOf(renewed) }]);
    });
});

// M7.4-AC-06
describe('A runner and the fingerprint line', () => {
    test('the script has format 3, and the runner sends the line as a line of a statement without reading it', async () => {
        const script = await scriptWith(SNIPPET);
        const sent: string[] = [];

        await runScript(script, async sql => {
            sent.push(sql);
            // A guard that asks whether a step is to run gets no row: nothing of the script has to run for this test.
            return [];
        }).catch(() => undefined);

        expect(script.split('\n')[0]).toBe('-- @migace script format=3');
        expect(sent[0]).toBe(`select set_config('migace.fingerprint', $migace_fingerprint$\n-- @migace fingerprint ${digestOf(script)}\n$migace_fingerprint$, false)`);
        expect(sent.filter(sql => sql.includes('-- @migace fingerprint '))).toHaveLength(1);
    });
});

describe('The fingerprint in the row of a run', () => {
    const runs = () => rows('select outcome, fingerprint from mig_run order by id');

    // M7.6-AC-01
    test('is the fingerprint of the script that ran, in a ledger of format 4 and later', async () => {
        await bookshop('create table no_such_table (id bigint)');
        const script = await scriptWith(SNIPPET);

        await run(script);

        expect(LEDGER_FORMAT).toBe(5);
        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: '5' }]);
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
    test('a ledger of format 3 is brought to the format of today by the next run; its runs from before have no fingerprint', async () => {
        const database = await fromDump(fileURLToPath(new URL('./fixtures/bookshop-baseline-ledger-format-3.sql', import.meta.url)));
        const query = (sql: string) => database.query(sql);
        expect(await query("select value from mig_meta where key = 'format'")).toEqual([{ value: '3' }]);
        await database.send("insert into mig_run (started_at, ended_at, outcome) values (timestamptz '2026-01-01 00:00:00+00', timestamptz '2026-01-01 00:01:00+00', 'done')");
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });

        const { failure } = await runOn(database, script, 'public');

        expect(failure).toBeUndefined();
        expect(await query("select value from mig_meta where key = 'format'")).toEqual([{ value: String(LEDGER_FORMAT) }]);
        expect(await query('select outcome, fingerprint from mig_run order by id')).toEqual([{ outcome: 'done', fingerprint: null }, { outcome: 'done', fingerprint: digestOf(script) }]);
    });
});

// M7.24-AC-09
describe('What a script says about itself', () => {
    const ABOUT = { release: '1.5.0', revision: '3f2a1bc', built: '2026-12-29T18:04:11Z', version: '0.3.0', releases: [{ release: '1.3.0', fingerprint: `s1:${'a'.repeat(64)}` }, { release: '1.4.0', fingerprint: `s1:${'b'.repeat(64)}` }] };

    test('stands in lines behind the fingerprint line, and the fingerprint leaves them out: the same project built at two times and two revisions has one fingerprint', async () => {
        const script = await scriptWith(SNIPPET);

        const [one, other] = [describeScript(script, ABOUT), describeScript(script, { ...ABOUT, revision: '77c0de1 with changes that are not committed', built: '2026-12-30T07:00:00Z' })];

        expect(one).not.toBe(other);
        expect([fingerprintOf(one), fingerprintOf(other)]).toEqual([fingerprintOf(script), fingerprintOf(script)]);
        const lines = one.split('\n');
        const at = lines.findIndex(line => line.startsWith('-- @migace fingerprint '));
        expect(lines.slice(at + 1, at + 6)).toEqual([
            '-- @migace release 1.5.0', '-- @migace revision 3f2a1bc', '-- @migace built 2026-12-29T18:04:11Z', '-- @migace migace 0.3.0',
            `-- @migace releases 1.3.0 s1:${'a'.repeat(64)}, 1.4.0 s1:${'b'.repeat(64)}`,
        ]);
        // Anybody can still compute the fingerprint from the file: the digest of the script without the lines of the block.
        expect(digestWithout(one)).toBe(fingerprintOf(script));
    });

    test('is written once: a script that is described again has the new lines and not the old ones, and what is not known has no line', async () => {
        const script = await scriptWith(SNIPPET);

        const again = describeScript(describeScript(script, ABOUT), { release: 'after 1.5.0', version: '0.3.1' });

        expect(again.split('\n').filter(line => /^-- @migace (release|revision|built|migace|releases) /.test(line))).toEqual(['-- @migace release after 1.5.0', '-- @migace migace 0.3.1']);
        expect(fingerprintOf(again)).toBe(fingerprintOf(script));
    });

    test('a value that could end the line or the text of the statement is refused', async () => {
        const script = await scriptWith(SNIPPET);

        expect(() => describeScript(script, { revision: 'one\ntwo' })).toThrow('The revision of a script is one line');
        expect(() => describeScript(script, { release: '1.0 $migace_fingerprint$' })).toThrow('The release of a script cannot hold the text $migace_fingerprint$');
    });
});

// M7.24-AC-10, M7.24-AC-11
describe('What a run that ends without a failure records about the database', () => {
    const DONE = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column seen integer'] };
    const ABOUT = { release: '1.5.0', revision: '3f2a1bc', built: '2026-12-29T18:04:11Z', version: '0.3.0', releases: [{ release: '1.4.0', fingerprint: `s1:${'b'.repeat(64)}` }] };
    const state = async () => Object.fromEntries((await rows("select key, value from mig_meta where key in ('release', 'revision', 'built', 'migace', 'releases', 'migrated-at', 'migrated-by')")).map(row => [row.key, row.value]));

    test('the release, the revision, the time of the build and the version of MIG-Ace of its script, when the run ended, and the user of the database that ran it', async () => {
        await bookshop();
        const [{ now, who }] = await rows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD') as now, current_user as who");

        await run(describeScript(await scriptWith(DONE), ABOUT));

        const found = await state();
        expect(found).toMatchObject({ release: '1.5.0', revision: '3f2a1bc', built: '2026-12-29T18:04:11Z', migace: '0.3.0', releases: `1.4.0 s1:${'b'.repeat(64)}`, 'migrated-by': who });
        expect(found['migrated-at']).toMatch(new RegExp(`^${now}T\\d\\d:\\d\\d:\\d\\dZ$`));
    });

    test('the row of the run has the same, so the table of runs is the history of the database: which release came when', async () => {
        await bookshop();

        await run(describeScript(await scriptWith(DONE), ABOUT));
        await run(describeScript(await scriptWith({ ...DONE, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column seen_again integer'] }), { ...ABOUT, release: 'after 1.5.0', revision: '77c0de1' }));

        expect(await rows('select outcome, release, revision, built, migace, db_user = current_user as by_me, ended_at is not null as ended from mig_run order by id')).toEqual([
            { outcome: 'done', release: '1.5.0', revision: '3f2a1bc', built: '2026-12-29T18:04:11Z', migace: '0.3.0', by_me: true, ended: true },
            { outcome: 'done', release: 'after 1.5.0', revision: '77c0de1', built: '2026-12-29T18:04:11Z', migace: '0.3.0', by_me: true, ended: true },
        ]);
        expect((await state()).release).toBe('after 1.5.0');
    });

    test('a failed run records itself in its row and leaves what the database says about its state as it was', async () => {
        await bookshop();
        await run(describeScript(await scriptWith(DONE), ABOUT));
        const before = await state();

        await runFailing(describeScript(await scriptWith({ ...DONE, '20260303-0900-b': ['parts:', '  - q:', '      do: delete from no_such_table'] }), { ...ABOUT, release: 'after 1.5.0' }));

        expect(await state()).toEqual(before);
        expect(await rows('select outcome, release from mig_run order by id')).toEqual([{ outcome: 'done', release: '1.5.0' }, { outcome: 'failed', release: 'after 1.5.0' }]);
    });

    test('a script that says nothing about itself leaves no word of an earlier script behind: only when and by whom', async () => {
        await bookshop();
        await run(describeScript(await scriptWith(DONE), ABOUT));

        await run(await scriptWith({ ...DONE, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column seen_again integer'] }));

        expect(Object.keys(await state()).sort()).toEqual(['migrated-at', 'migrated-by']);
        expect(await rows('select release, revision from mig_run order by id desc limit 1')).toEqual([{ release: null, revision: null }]);
    });

    test('in a project with rolling upgrades, the phase start records its run and leaves the state of the database as it was; the phase finish writes it', async () => {
        await bookshop();
        const before = await scriptWith(DONE, { ha: true });
        await run(describeScript(before, { ...ABOUT, release: '1.4.0' }));
        const upgrade = describeScript(await scriptWith({ ...DONE, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column seen_again integer'] }, { ha: true, compatible: [fingerprintOf(before)!] }), ABOUT);

        await run(upgrade, { schema: schema(), phase: 'start' });
        expect((await state()).release).toBe('1.4.0');
        await run(upgrade, { schema: schema(), phase: 'finish' });

        expect((await state()).release).toBe('1.5.0');
        expect(await rows('select release from mig_run order by id')).toEqual([{ release: '1.4.0' }, { release: '1.5.0' }, { release: '1.5.0' }]);
    });

    test('a ledger of format 4 is brought to format 5 by the next run, and its runs from before have no release', async () => {
        await bookshop();
        await run(await scriptWith(DONE));
        await exec("alter table mig_run drop column release, drop column revision, drop column built, drop column migace, drop column db_user; update mig_meta set value = '4' where key = 'format'");

        await run(describeScript(await scriptWith({ ...DONE, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column seen_again integer'] }), ABOUT));

        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: '5' }]);
        expect(await rows('select outcome, release from mig_run order by id')).toEqual([{ outcome: 'done', release: null }, { outcome: 'done', release: '1.5.0' }]);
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
        const question = storedFingerprintQuery(script);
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
        const broken = script.replace(/^-- @migace stored-fingerprint /m, '-- @migace stored-fingerprint select 1 / 0 as no_answer union all ');
        expect(broken).not.toBe(script);

        const { statements } = await launch(broken, undefined, { fingerprintFile: { text: JSON.stringify({ fingerprint: digestOf(script), script: 'a.sql', 'ledger-prefix': 'mig_', format: 3 }), script: 'a.sql' } });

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
