import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { fingerprint } from '@openbrod/migace-core';
import { fingerprintOf, holderOfTheLock, LEDGER_FORMAT, LIMITS, RUN_SETTINGS, ScriptError, writeScript } from '@openbrod/migace-postgresql';
import { ADMINISTRATOR_TEXTS } from '../../src/constructs/administrator-texts.js';
import { projectWith } from '../plan/project-folder.js';
import { BOOKSHOP_MIGRATIONS, createScriptDatabase, FINALLY, leavingWhatItMade, mainAndLast, planOf, scriptOf, scriptWith } from './support.js';

const { bare, bookshop, bookshopWithLedger, empty, run, runFailing, rows, exec, model, schema, session, sessionState } = createScriptDatabase();

const CUSTOMERS = "insert into customer (id, name, mail, created_at) values (1, 'Maria', 'maria@example.org', now()), (2, 'Jo', null, now())";

const partRuns = () => rows('select snippet_name, part, step, steps, state from mig_part_run order by id');
const states = async () => (await partRuns()).map(row => `${row.part} ${row.step}/${row.steps} ${row.state}`);

// M4.1-AC-13, M4.1-AC-15, M4.1-AC-16, M4.1-AC-17
describe('The ledger', () => {
    // M4.7-AC-09
    test('is created by the first run, with the prefix mig_', async () => {
        await bare();

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: create table customer (id bigint)'] }));

        expect((await model({ ledgerPrefix: 'none_' })).tables.map(table => table.name).filter(name => name.startsWith('mig_')))
            .toEqual(['mig_batch', 'mig_log', 'mig_meta', 'mig_object', 'mig_part_run', 'mig_run', 'mig_snippet']);
        expect(await rows("select key, value from mig_meta where key not in ('fingerprint', 'migrated-at', 'migrated-by') order by key")).toEqual([{ key: 'format', value: '5' }, { key: 'install', value: 'done' }, { key: 'run', value: 'done' }]);
    });

    test('its prefix is a parameter of the compiler', async () => {
        await bookshopWithLedger('lg_');

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from customer'] }, { ledgerPrefix: 'lg_' }));

        expect(await rows('select part, state from lg_part_run')).toEqual([{ part: 'p', state: 'done' }]);
    });

    test('the fingerprint of a schema is the same with and without the ledger', async () => {
        await bookshop();
        const before = fingerprint(await model());

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from customer'] }));

        expect(fingerprint(await model())).toBe(before);
    });

    test('every run writes one row, and every attempt of a step one row with what ran', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - fill:', "      do: update customer set mail = 'none' where mail is null", '  - mandatory:', '      column-set-not-null: { table: customer, column: mail }'] });

        await run(script);

        expect(await rows('select outcome, started_at <= ended_at as ordered from mig_run')).toEqual([{ outcome: 'done', ordered: true }]);
        expect(await rows(`select snippet_uid, snippet_name, part, step, steps, state, sql, left(checksum, 3) as rule, started_at <= ended_at as ordered,
            error_code, error_message from mig_part_run where part = 'fill'`)).toEqual([{
            snippet_uid: 'UID1', snippet_name: '20260302-0900-a', part: 'fill', step: 1, steps: 1, state: 'done',
            sql: "update customer set mail = 'none' where mail is null", rule: 'v1:', ordered: true, error_code: null, error_message: null,
        }]);
        expect(await states()).toEqual(['fill 1/1 done', 'mandatory 1/4 done', 'mandatory 2/4 done', 'mandatory 3/4 done', 'mandatory 4/4 done']);
        expect(await rows('select uid, name, state from mig_snippet')).toEqual([{ uid: 'UID1', name: '20260302-0900-a', state: 'done' }]);
    });

    test('the run holds a lock of the session and releases it at the end, also after a failure', async () => {
        await bookshop();
        const locks = () => rows("select count(*)::integer as held from pg_locks where locktype = 'advisory'");

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from customer'] }));
        expect(await locks()).toEqual([{ held: 0 }]);

        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from customer', '  - q:', '      do: delete from no_such_table'] });
        const [main, last] = mainAndLast(script);
        await session(`select set_config('migace.parameters', 'schema', false), set_config('migace.schema', '${schema()}', false), set_config('migace.extra_schemas', '', false)`);
        for (const statement of main.slice(0, -1)) {
            await session(statement);
        }
        expect(await locks()).toEqual([{ held: 1 }]);
        await expect(session(main[main.length - 1])).rejects.toThrow('20260302-0900-a, part q: relation "no_such_table" does not exist');
        expect(await locks()).toEqual([{ held: 1 }]);
        for (const statement of last) {
            await session(statement);
        }
        expect(await locks()).toEqual([{ held: 0 }]);
    });

    // M4.1-AC-14
    test('a ledger with a higher format number than the script knows stops the run, and nothing is changed', async () => {
        await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column note varchar(10)'] });
        await run(script.replace('add column note', 'add column first_note'));
        await exec(`update mig_meta set value = '${LEDGER_FORMAT + 1}' where key = 'format'`);
        const before = await model();

        const { error } = await runFailing(script);

        expect(error).toBe(`The ledger of this database has the format ${LEDGER_FORMAT + 1}. This script knows the format ${LEDGER_FORMAT} and changes nothing. Use the script of a newer version.`);
        expect(fingerprint(await model())).toBe(fingerprint(before));
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 1 }]);
    });
});

// M4.1-AC-39
describe('The schema of a run', () => {
    test('is a parameter of the runner, and no other schema is touched', async () => {
        await empty('create table customer (id bigint)');
        const other = schema();
        await empty('create table customer (id bigint)');

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column note varchar(10)'] }));

        const columns = (name: string) => rows(`select column_name from information_schema.columns where table_schema = '${name}' and table_name = 'customer' order by 1`);
        expect(await columns(schema())).toEqual([{ column_name: 'id' }, { column_name: 'note' }]);
        expect(await columns(other)).toEqual([{ column_name: 'id' }]);
        expect(await rows(`select count(*)::integer as tables from information_schema.tables where table_schema = 'public' and table_name like 'mig_%'`))
            .toEqual([{ tables: 0 }]);
        expect(await rows(`select count(*)::integer as runs from ${other}.mig_run`)).toEqual([{ runs: 0 }]);
    });
});

describe('One schema, nothing shared', () => {
    const ledgerOf = (name: string) => rows(`select snippet_name, part, state from ${name}.mig_part_run order by id`);

    // M4.4-AC-01
    test('a run finds its ledger only in the schema of the migration, also when the search path of the session names another one', async () => {
        await bookshop();
        const first = schema();
        await run(await scriptOf(BOOKSHOP_MIGRATIONS));
        const ledgerOfFirst = await ledgerOf(first);
        await bookshop();
        const second = schema();
        await session(`set search_path to public, ${first}`);

        await run(await scriptOf(BOOKSHOP_MIGRATIONS), { schema: second });

        expect(await ledgerOf(second)).toEqual(ledgerOfFirst);
        expect(await ledgerOf(first)).toEqual(ledgerOfFirst);
        expect(await rows(`select count(*)::integer as runs from ${first}.mig_run`)).toEqual([{ runs: 1 }]);
    });

    // M4.4-AC-02
    test('the search path of a run is its schema; a table of another schema is not found without its schema', async () => {
        await empty('create table archive (id bigint)');
        const other = schema();
        await empty('create table customer (id bigint)');
        await session(`set search_path to ${other}, public`);

        const { error } = await runFailing(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from archive'] }));

        expect(error).toBe('20260302-0900-a, part p: relation "archive" does not exist');
    });

    // M4.4-AC-04
    test('a schema that extra_schemas names is seen, and its own ledger is neither read nor written', async () => {
        await bookshop();
        const first = schema();
        await run(await scriptOf(BOOKSHOP_MIGRATIONS));
        const ledgerOfFirst = await ledgerOf(first);
        await bookshop();
        const second = schema();

        await run(await scriptOf(BOOKSHOP_MIGRATIONS), { schema: second, extra_schemas: first });

        expect(await ledgerOf(second)).toEqual(ledgerOfFirst);
        expect(await ledgerOf(first)).toEqual(ledgerOfFirst);
        expect(await rows(`select count(*)::integer as runs from ${first}.mig_run`)).toEqual([{ runs: 1 }]);
    });

    // M4.4-AC-03
    test('a schema that extra_schemas names is found by a statement of a snippet', async () => {
        await empty('create table archive (id bigint)');
        const other = schema();
        await empty('create table customer (id bigint)');

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from archive'] }), { schema: schema(), extra_schemas: other });

        expect(await rows('select state from mig_part_run')).toEqual([{ state: 'done' }]);
    });
});

describe('Every try is recorded', () => {
    const log = () => rows('select event, snippet_name, part, step, message from mig_log order by id');

    // M4.4-AC-11
    test('the start of a try is committed before its statement runs', async () => {
        await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      native:', '        postgresql: |',
            '          do $$ begin',
            "            if not exists (select 1 from mig_part_run where part = 'p' and state = 'started') then raise exception 'the try is not recorded'; end if;",
            '          end $$'] });

        await run(script);

        expect(await states()).toEqual(['p 1/1 done']);
    });

    // M4.4-AC-12
    test('a try that did not end is marked as abandoned by the next run, which writes a row of its own', async () => {
        await bookshop();
        const earlier = { '20260301-0900-z': ['parts:', '  - z:', '      do: delete from customer'] };
        const script = await scriptWith({ ...earlier, '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column note varchar(10)'] });
        await run(await scriptWith(earlier));
        // What a session leaves that ended in the middle of the step.
        await exec(`insert into mig_part_run (run_id, snippet_uid, snippet_name, part, step, steps, state, sql, checksum, started_at)
            values (1, 'UID2', '20260302-0900-a', 'p', 1, 1, 'started', 'alter table customer add column note varchar(10)', 'v1:x', now())`);

        await run(script);

        expect((await rows("select state, ended_at is not null as ended from mig_part_run where part = 'p' order by id")))
            .toEqual([{ state: 'abandoned', ended: true }, { state: 'done', ended: true }]);
        expect((await log()).filter(line => line.part === 'p').map(line => line.event)).toEqual(['abandoned', 'started', 'done']);
    });

    // M4.4-AC-13
    test('the log has a line for the start and the end of the run, and for every start, end, failure and skip of a step', async () => {
        await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:',
            '  - skipped:', '      when: column customer.no_such_column exists', '      do: delete from customer',
            '  - done:', '      do: delete from customer',
            '  - broken:', '      do: delete from no_such_table'] });

        await runFailing(script);

        expect(await log()).toEqual([
            { event: 'run started', snippet_name: null, part: null, step: null, message: null },
            { event: 'skipped', snippet_name: '20260302-0900-a', part: 'skipped', step: 1, message: 'when is not true: column customer.no_such_column exists' },
            { event: 'started', snippet_name: '20260302-0900-a', part: 'done', step: 1, message: null },
            { event: 'done', snippet_name: '20260302-0900-a', part: 'done', step: 1, message: null },
            { event: 'started', snippet_name: '20260302-0900-a', part: 'broken', step: 1, message: null },
            { event: 'failed', snippet_name: '20260302-0900-a', part: 'broken', step: 1, message: 'relation "no_such_table" does not exist' },
            { event: 'run ended', snippet_name: null, part: null, step: null, message: 'failed' },
        ]);
    });
});

describe('Limits', () => {
    const DELETE = { '20260302-0900-a': ['parts:', '  - p:', '      do: delete from customer'] };

    // M4.4-AC-19
    test('a parameter that the script does not know stops the run before it changes anything, and the message lists the parameters', async () => {
        await bookshop();

        const { error } = await runFailing(await scriptWith(DELETE), { schema: schema(), lock_timout: '1s' });

        expect(error).toBe('The parameter "lock_timout" is unknown. The parameters of this script are: schema, extra_schemas, lock_timeout, lock_attempts, lock_pause, lock_report, statement_timeout, replace_objects, install, dry_run, decide_again.');
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 0 }]);
        // The end of the script takes away what the list named, also a name that the script does not know: the next run in this session does not meet it.
        expect(await session("select current_setting('migace.lock_timout', true) as left_behind")).toEqual([{ left_behind: '' }]);
    });

    // M7.21-AC-04: an administrator sets the parameters by hand, as settings of the session, and a mistyped name is found in each of its two places.
    test('a parameter that has a value and that the list of the parameters does not name stops the run: a value by hand alone is never taken, and never ignored', async () => {
        await bookshop();
        const [main, last] = mainAndLast(await scriptWith(DELETE));
        // What an administrator gives to psql, with two names forgotten in the list.
        await session(`select set_config('migace.parameters', 'schema', false), set_config('migace.schema', '${schema()}', false),
            set_config('migace.install', 'yes', false), set_config('migace.lock_timeout', '1s', false)`);

        let error: string | undefined;
        for (const statement of main) {
            error ??= await session(statement).then(() => undefined, (failure: Error) => failure.message);
        }
        for (const statement of last) {
            await session(statement);
        }

        expect(error).toBe('The settings migace.lock_timeout and migace.install have a value, and migace.parameters does not name them. A run takes the parameters that migace.parameters names, ' +
            'separated by commas: add lock_timeout and install there, or take the values away. With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".');
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 0 }]);
        // The run gave the session back as it was, and its parameters are gone: the next run is one without them.
        expect(await run(await scriptWith(DELETE))).toEqual(['20260302-0900-a, part p: done', 'Done: 1 step ran.']);
    });

    // M7.21-AC-04
    test('a parameter that the list names and that has no value stops the run: the name of its setting may be mistyped', async () => {
        await bookshop();

        const { error } = await runFailing(await scriptWith(DELETE), { schema: schema(), lock_timeout: '' });

        expect(error).toBe('The parameter lock_timeout is named in migace.parameters, and the setting migace.lock_timeout has no value. Give it one, or take the name out of migace.parameters.');
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 0 }]);
    });

    // M4.4-AC-16, M4.4-AC-17
    // M7.19-AC-09: waiting for a lock is no failure, so the number of attempts has no limit by default.
    // M7.32-AC-25: the answer to question 175.
    test('every limit has a default: one wait for a lock takes half a second, the pause after it five seconds, the attempts have no limit, a waiting step says so once a minute, a statement has no limit', () => {
        expect(Object.keys(LIMITS)).toEqual(['lock_timeout', 'lock_attempts', 'lock_pause', 'lock_report', 'statement_timeout']);
        expect(LIMITS.lock_timeout).toBe('500ms');
        expect(LIMITS.lock_pause).toBe('5s');
        expect(LIMITS.lock_attempts).toBe('0');
        expect(LIMITS.lock_report).toBe('1min');
        expect(LIMITS.statement_timeout).toBe('0');
    });
});

describe('What a run leaves in its session', () => {
    const CLEAN = { lock_timeout: '0', statement_timeout: '0', strings: 'on', read_only: 'off', settings: '', locks: 0, functions: 0 };
    const before = async () => {
        for (const setting of ['set search_path to public, extensions', "set lock_timeout = '7s'", "set statement_timeout = '1h'"]) {
            await session(setting);
        }
        return sessionState();
    };
    const reset = async () => {
        for (const setting of ['set search_path to public', 'reset lock_timeout', 'reset statement_timeout']) {
            await session(setting);
        }
    };

    // M4.4-AC-06
    test('after a good run: the search path and the limits it had before, no lock, no function and no setting of MIG-Ace', async () => {
        await bookshop();
        const state = await before();

        await run(await scriptOf(BOOKSHOP_MIGRATIONS));

        expect(await sessionState()).toEqual(state);
        expect(state).toEqual({ ...CLEAN, search_path: 'public, extensions', lock_timeout: '7s', statement_timeout: '1h' });
        await reset();
    });

    // M7.39-AC-06: PostgreSQL converts a timestamp to a timestamptz with the zone of the session. The JDBC driver sets that
    // to the zone of its Java machine, and psql leaves the one of the server: the same script gave 12:00, 11:00 and 17:00.
    describe('the time zone', () => {
        const MEETINGS = "create table meeting (id bigint primary key, at timestamp); insert into meeting values (1, timestamp '2026-06-01 12:00:00')";
        const CONVERT = { '20260302-0900-a': ['parts:', '  - convert:', '      native:', '        postgresql: alter table meeting alter column at type timestamptz'] };
        const instant = async () => (await rows("select to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as utc from meeting"))[0].utc;
        const inZone = async (zone: string, play: () => Promise<void>) => {
            await session(`set timezone = '${zone}'`);
            try {
                await play();
            } finally {
                await session('reset timezone');
            }
        };

        test.each(['America/New_York', 'Europe/Berlin', 'UTC'])('a run converts a time as UTC, whatever zone its session came with: %s', async zone => {
            await bookshop(MEETINGS);
            const script = await scriptWith(CONVERT);

            await inZone(zone, async () => {
                await run(script);
                expect(await session('show timezone')).toEqual([{ TimeZone: zone }]);
            });

            expect(await instant()).toBe('2026-06-01 12:00');
        });

        test('a project can name another zone for its runs, and the script converts with it', async () => {
            await bookshop(MEETINGS);
            const script = writeScript({ ...await planOf(projectWith(CONVERT)), timeZone: 'Europe/Berlin' });

            await inZone('America/New_York', () => run(script).then(() => undefined));

            // Noon in Berlin in summer is ten o'clock in UTC.
            expect(await instant()).toBe('2026-06-01 10:00');
        });

        test('says once when the session came with another zone than the run takes, and nothing where it is the same', async () => {
            await bookshop(MEETINGS);
            const script = await scriptWith(CONVERT);
            let notices: string[] = [];

            await inZone('America/New_York', async () => { notices = await run(script); });

            expect(notices.filter(notice => /time zone/.test(notice))).toEqual([
                'This session came with the time zone America/New_York. A run has a time zone of its own, UTC, so that a statement means the same whoever sends the script; the session has its own again after the run.',
            ]);
            // Another name of the same zone is no other zone.
            for (const same of ['UTC', 'GMT', 'Etc/UTC']) {
                await bookshop(MEETINGS);
                await inZone(same, async () => { notices = await run(script); });
                expect(notices.filter(notice => /time zone/.test(notice)), same).toEqual([]);
            }
        });

        test('the session has its zone again after a run that failed', async () => {
            await bookshop(MEETINGS);
            const failing = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from no_such_table'] });

            await inZone('America/New_York', async () => {
                await runFailing(failing);
                expect(await session('show timezone')).toEqual([{ TimeZone: 'America/New_York' }]);
            });
        });
    });

    // M7.21-AC-21
    test('in a session that reads a backslash the old way, the run reads its statements the standard way, and the session has its own way again after a good run and after a failure', async () => {
        await bookshop(CUSTOMERS);
        await session('set standard_conforming_strings = off');
        try {
            // The part writes down what its session has, and a text with a backslash that the old way would read as an escape.
            const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      native:',
                "        postgresql: update customer set name = current_setting('standard_conforming_strings') || ' a\\b' where id = 1"] });

            // The first notice says that the database reads another way than the project: M7.21-AC-24, below.
            expect((await run(script)).slice(1)).toEqual(['20260302-0900-a, part p: done', 'Done: 1 step ran.']);
            expect(await rows('select name from customer where id = 1')).toEqual([{ name: 'on a\\b' }]);
            expect(await session('show standard_conforming_strings')).toEqual([{ standard_conforming_strings: 'off' }]);

            await runFailing(await scriptWith({ '20260303-0900-b': ['parts:', '  - q:', '      do: delete from no_such_table'] }));
            expect(await session('show standard_conforming_strings')).toEqual([{ standard_conforming_strings: 'off' }]);
        } finally {
            await session('set standard_conforming_strings = on');
        }
    });

    // M7.21-AC-22
    test('in a project that reads a backslash the old way, a native part is read so and nothing else is: a part of MigQL is read the standard way, and behind the native part the session is back, also when it failed', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:',
            '  - native:', '      native:', "        postgresql: update customer set name = 'a\\\\b ' || current_setting('standard_conforming_strings') where id = 1",
            '  - migql:', "      do: update customer set name = 'c\\\\d' where id = 2",
            '  - failing:', '      native:', "        postgresql: update customer set name = 'e\\\\f' where id = 1 / (id - id)"] }, { nativeStrings: 'off' });

        const { error, notices } = await runFailing(script);

        // The old way reads two backslashes as one; the standard way reads them as two. The part of MigQL runs behind the native one: the session is back there.
        expect(await rows('select id, name from customer order by id')).toEqual([{ id: 1, name: 'a\\b off' }, { id: 2, name: 'c\\\\d' }]);
        expect(notices.filter(notice => notice.includes('part'))).toEqual(['20260302-0900-a, part native: done', '20260302-0900-a, part migql: done',
            expect.stringMatching(/^20260302-0900-a, part failing: FAILED: division by zero/), 'Stopped. Nothing after the failed part was run.']);
        // PostgreSQL warns about every backslash that it reads the old way. The build has said it already, so a run is not filled with it.
        expect(notices.filter(notice => notice.includes('nonstandard'))).toEqual([]);
        expect(error).toBe('20260302-0900-a, part failing: division by zero');
        expect(await rows("select error_message from mig_part_run where state = 'failed'")).toEqual([{ error_message: 'division by zero' }]);
    });

    // M7.21-AC-24
    test('a run says once, before its first part, when the database reads a backslash another way than the project, and what that means', async () => {
        await bookshop(CUSTOMERS);
        const part = ['parts:', '  - p:', '      do: alter table customer add column a integer', '  - q:', '      do: alter table customer add column b integer'];
        const more = { '20260303-0900-b': ['parts:', '  - r:', '      do: alter table customer add column c integer'] };
        const said = (database: string, project: string) => `This database reads a backslash in an ordinary text another way than the project of this script: standard_conforming_strings is ${database} here, `
            + `and ${project} for the native SQL of the project. The native SQL of the script is read as the project says, not as this database does, and everything else of the run the standard way. `
            + 'No other session of the database is touched. See https://migace.openbrod.org/docs/host/#a-database-that-reads-a-backslash-the-old-way';

        await session('set standard_conforming_strings = off');
        try {
            expect(await run(await scriptWith({ '20260302-0900-a': part }))).toEqual([said('off', 'on'), '20260302-0900-a, part p: done', '20260302-0900-a, part q: done', 'Done: 2 steps ran.']);
            // The same way on both sides: nothing to say.
            expect(await run(await scriptWith({ '20260302-0900-a': part, ...more }, { nativeStrings: 'off' })))
                .toEqual(['20260302-0900-a, part p: already done', '20260302-0900-a, part q: already done', '20260303-0900-b, part r: done', 'Done: 1 step ran.']);
        } finally {
            await session('set standard_conforming_strings = on');
        }
        expect((await run(await scriptWith({ '20260302-0900-a': part, ...more }, { nativeStrings: 'off' })))[0]).toBe(said('on', 'off'));
    });

    // M7.21-AC-22
    test('a condition of MigQL at a native part of such a project is read the standard way, like everything of MigQL: the old reading ends with the statement', async () => {
        await bookshop(CUSTOMERS);
        // The native statement writes two backslashes, which the old way reads as one. The condition names the text with one, the standard way.
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - native:', '      native:', "        postgresql: update customer set name = 'c\\\\d' where id = 2",
            "      verify-after: exists (select 1 from customer where name = 'c\\d')"] }, { nativeStrings: 'off' });

        // The first notice says that this database reads the standard way and the project the old way.
        expect((await run(script)).slice(1)).toEqual(['20260302-0900-a, part native: done', 'Done: 1 step ran.']);
        expect(await rows('select name from customer where id = 2')).toEqual([{ name: 'c\\d' }]);
    });

    // M7.21-AC-22
    test('in a project that reads a backslash the standard way, which is the default, a native part is read the standard way', async () => {
        await bookshop(CUSTOMERS);

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - native:', '      native:',
            "        postgresql: update customer set name = 'a\\\\b ' || current_setting('standard_conforming_strings') where id = 1"] }));

        expect(await rows('select name from customer where id = 1')).toEqual([{ name: 'a\\\\b on' }]);
    });

    // M4.4-AC-07
    test('after a failure that the script reports at its end', async () => {
        await bookshop();
        const state = await before();

        const { error } = await runFailing(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from no_such_table'] }));

        expect(error).toBe('20260302-0900-a, part p: relation "no_such_table" does not exist');
        expect(await sessionState()).toEqual(state);
        await reset();
    });

    // M4.4-AC-07
    test('after a failure at a statement outside a transaction, after which the runner stops', async () => {
        await bookshop();
        const state = await before();

        const { error } = await runFailing(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: create index concurrently ix_x on customer (no_such_column)'] }));

        expect(error).toBe('20260302-0900-a, part p: column "no_such_column" does not exist');
        expect(await sessionState()).toEqual(state);
        // M7.28-AC-02: the runner told the script what failed, and the try has it.
        expect(await rows('select state, error_code from mig_part_run')).toEqual([{ state: 'failed', error_code: '42703' }]);
        await reset();
    });

    test('every setting of MIG-Ace that the script uses is one that its last statements set back', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS);
        const used = new Set([...script.matchAll(/'migace\.(\w+)'/g), ...script.matchAll(/migace_setting\('(\w+)'/g)].map(match => match[1]));

        expect([...used].filter(name => !(RUN_SETTINGS as readonly string[]).includes(name))).toEqual([]);
        expect(used.size).toBeGreaterThan(10);
    });
});

// M4.1-AC-20, M4.1-AC-21, M4.1-AC-22, M4.1-AC-23
describe('A changed project', () => {
    const FIRST = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column a integer'] };

    test('a new snippet: only its parts run', async () => {
        await bookshop();
        await run(await scriptWith(FIRST));

        const notices = await run(await scriptWith({ ...FIRST, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column b integer'] }));

        expect(notices).toEqual(['20260302-0900-a, part p: already done', '20260303-0900-b, part q: done', 'Done: 1 step ran.']);
    });

    test('a snippet whose file was renamed keeps its uid and is known as already run', async () => {
        await bookshop();
        await run(await scriptWith(FIRST));

        const notices = await run(await scriptWith({ '20260101-0900-moved': FIRST['20260302-0900-a'] }));

        expect(notices).toEqual(['20260101-0900-moved, part p: already done', 'Nothing to do.']);
        expect(await rows('select uid, name, state from mig_snippet')).toEqual([{ uid: 'UID1', name: '20260101-0900-moved', state: 'done' }]);
    });

    test('a part that ran and was changed afterwards is not run again; a notice says that the versions differ', async () => {
        await bookshop();
        await run(await scriptWith(FIRST));

        const notices = await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column a bigint'] }));

        expect(notices).toEqual([
            expect.stringMatching(/^20260302-0900-a, part p: already done, in another version than this script has \(ran v1:[0-9a-f]{64}, now v1:[0-9a-f]{64}\)$/),
            'Nothing to do.',
        ]);
        expect((await model()).tables.find(table => table.name === 'customer')!.columns.find(column => column.name === 'a')!.type).toBe('integer');
    });

    // M7.18-AC-07
    test('the reason of a change is said only for a part that ran in another version: a part that ran as it is, and a part of another snippet, get the plain lines', async () => {
        await bookshop();
        const second = { '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column b integer'] };
        await run(await scriptWith({ ...FIRST, ...second }));
        const corrected = { '20260302-0900-a': ["changed: It's a larger number now", 'parts:', '  - p:', '      do: alter table customer add column a bigint', '  - r:', '      do: alter table customer add column r integer'] };
        await run(await scriptWith({ ...corrected, ...second }));

        const notices = await run(await scriptWith({ ...corrected, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column b bigint'] }));

        expect(notices).toEqual([
            expect.stringMatching(/^20260302-0900-a, part p: already done, in another version than this script has \(ran v1:[0-9a-f]{64}, now v1:[0-9a-f]{64}\), and not run again\. Changed: It's a larger number now$/),
            '20260302-0900-a, part r: already done',
            expect.stringMatching(/^20260303-0900-b, part q: already done, in another version than this script has \(ran v1:[0-9a-f]{64}, now v1:[0-9a-f]{64}\)$/),
            'Nothing to do.',
        ]);
    });

    test('a script of snippets without a reason of a change is the script it was: no word of a reason is in it', async () => {
        expect(await scriptWith(FIRST)).not.toMatch(/Changed: |migace_changed|v_changed/);
    });

    // M7.1-AC-21
    test('a part of a snippet that says why it changed is skipped where the old version ran, and the ledger keeps the checksum of that version', async () => {
        await bookshop();
        await run(await scriptWith(FIRST));
        const ran = await rows('select part, checksum from mig_part_run order by id');
        const corrected = { '20260302-0900-a': ['changed: The column has to hold larger numbers', 'parts:', '  - p:', '      do: alter table customer add column a bigint'] };

        const notices = await run(await scriptWith(corrected));

        // M7.18-AC-07: one line names the part and the reason of the change.
        expect(notices[0]).toMatch(/^20260302-0900-a, part p: already done, in another version than this script has \(ran v1:[0-9a-f]{64}, now v1:[0-9a-f]{64}\), and not run again\. Changed: The column has to hold larger numbers$/);
        expect(await rows('select part, checksum from mig_part_run order by id')).toEqual(ran);
        expect((await model()).tables.find(table => table.name === 'customer')!.columns.find(column => column.name === 'a')!.type).toBe('integer');
    });

    // M7.1-AC-21
    test('a database that has not run the part runs the corrected version', async () => {
        await bookshop();

        await run(await scriptWith({ '20260302-0900-a': ['changed: The column has to hold larger numbers', 'parts:', '  - p:', '      do: alter table customer add column a bigint'] }));

        expect((await model()).tables.find(table => table.name === 'customer')!.columns.find(column => column.name === 'a')!.type).toBe('bigint');
    });

    // M5.6-AC-04
    test('a new doc of a part and of its snippet that ran changes nothing: no notice of another version, and no changed key', async () => {
        await bookshop();
        await run(await scriptWith(FIRST));

        const notices = await run(await scriptWith({ '20260302-0900-a': ['doc: Adds the column a.', 'parts:', '  - p:', '      doc: |', '        Adds a to customer.',
            '        Takes a short lock.', '      do: alter table customer add column a integer'] }));

        expect(notices).toEqual(['20260302-0900-a, part p: already done', 'Nothing to do.']);
    });

    test('a retired snippet never runs and is recorded as retired', async () => {
        await bookshop();

        const notices = await run(await scriptWith({ '20260302-0900-a': ['retired: The column was a bad idea.', ...FIRST['20260302-0900-a']] }));

        expect(notices).toEqual(['20260302-0900-a: retired, never runs: The column was a bad idea.', 'Nothing to do.']);
        expect(await rows('select name, state from mig_snippet')).toEqual([{ name: '20260302-0900-a', state: 'retired' }]);
        expect((await model()).tables.find(table => table.name === 'customer')!.columns.map(column => column.name)).not.toContain('a');
    });
});

// M4.1-AC-26, M4.1-AC-27, M4.1-AC-28
describe('A step that fails', () => {
    const PROJECT = {
        '20260302-0900-a': ['parts:', '  - first:', '      do: alter table customer add column a integer', '  - broken:', "      do: update customer set a = 1 / (select count(*) from book)",
            '  - after:', '      do: alter table customer add column b integer'],
        '20260303-0900-b': ['parts:', '  - later:', '      do: alter table customer add column c integer'],
    };

    test('leaves nothing of its statement, one row with the full error, and nothing after it runs', async () => {
        await bookshop(CUSTOMERS);

        const { error, notices } = await runFailing(await scriptWith(PROJECT));

        expect(error).toBe('20260302-0900-a, part broken: division by zero');
        expect(notices).toEqual([
            '20260302-0900-a, part first: done',
            // M6.5-AC-25: the notice says what the statement of the part does.
            `20260302-0900-a, part broken: FAILED: division by zero\nAbout this part:\n${ADMINISTRATOR_TEXTS.update}`,
            'Stopped. Nothing after the failed part was run.',
        ]);
        expect(await states()).toEqual(['first 1/1 done', 'broken 1/1 failed']);
        expect(await rows("select error_code, error_message, error_context is not null as has_context, sql from mig_part_run where state = 'failed'")).toEqual([
            { error_code: '22012', error_message: 'division by zero', has_context: true, sql: 'update customer set a = 1 / (select count(*) from book)' },
        ]);
        expect(await rows('select a from customer order by id')).toEqual([{ a: null }, { a: null }]);
        expect((await model()).tables.find(table => table.name === 'customer')!.columns.map(column => column.name)).not.toContain('b');
        expect(await rows('select outcome from mig_run')).toEqual([{ outcome: 'failed' }]);
        expect(await rows('select name, state from mig_snippet order by name')).toEqual([
            { name: '20260302-0900-a', state: 'failed' }, { name: '20260303-0900-b', state: 'pending' },
        ]);
    });

    test('the next run repeats the failed step and continues with everything that follows', async () => {
        await bookshop(CUSTOMERS);
        await runFailing(await scriptWith(PROJECT));
        await exec("insert into book (id, title, author, price_cents, stock) values (1, 'T', 'A', 1, 1)");

        const notices = await run(await scriptWith(PROJECT));

        expect(notices).toEqual([
            '20260302-0900-a, part first: already done',
            '20260302-0900-a, part broken: done',
            '20260302-0900-a, part after: done',
            '20260303-0900-b, part later: done',
            'Done: 3 steps ran.',
        ]);
        expect(await states()).toEqual(['first 1/1 done', 'broken 1/1 failed', 'broken 1/1 done', 'after 1/1 done', 'later 1/1 done']);
    });

    // M4.1-AC-29
    // M7.39-AC-04
    test('a part with several steps takes away what its steps before had made, says so, and starts at its first step when it runs again', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - mandatory:', '      column-set-not-null: { table: customer, column: mail }'] });

        const { error, notices: failed } = await runFailing(script);

        expect(error).toMatch(/^20260302-0900-a, part mandatory: check constraint "customer_mail_not_null" of relation "customer" is violated by some row/);
        expect(await states()).toEqual(['mandatory 1/4 done', 'mandatory 2/4 failed']);
        expect(failed).toContain('20260302-0900-a, part mandatory: what its steps before had made is taken away again. The part starts at its first step when it runs again.');
        expect((await model()).tables.find(table => table.name === 'customer')!.checks).toEqual([]);

        await exec("update customer set mail = 'jo@example.org' where mail is null");
        const notices = await run(script);

        expect(notices).toEqual(['20260302-0900-a, part mandatory: done', 'Done: 4 steps ran.']);
        expect(await states()).toEqual(['mandatory 1/4 done', 'mandatory 2/4 failed', 'mandatory 1/4 done', 'mandatory 2/4 done', 'mandatory 3/4 done', 'mandatory 4/4 done']);
        const customer = (await model()).tables.find(table => table.name === 'customer')!;
        expect(customer.columns.find(column => column.name === 'mail')!.nullable).toBe(false);
        expect(customer.checks).toEqual([]);
    });
});

// Found by the tester on 1 January 2027: three parameters took any value, where the others were checked.
describe('A parameter with a value that it does not take', () => {
    const FIRST = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column a integer'] };

    test.each([
        [{ install: 'YES' }, 'The parameter install is "YES". It takes yes or no.'],
        [{ install: 'maybe' }, 'The parameter install is "maybe". It takes yes or no.'],
        [{ replace_objects: 'maybe' }, 'The parameter replace_objects is "maybe". It takes all.'],
        [{ lock_attempts: 'many' }, 'The parameter lock_attempts is "many". It takes a whole number; 0 means that the tries have no limit.'],
        [{ lock_attempts: '-1' }, 'The parameter lock_attempts is "-1". It takes a whole number; 0 means that the tries have no limit.'],
    ])('%o ends the run before it begins, with the values that the parameter takes, and nothing is recorded', async (parameters, message) => {
        await bookshop();
        const script = await scriptWith(FIRST);
        await run(script);
        const runs = await rows('select count(*)::integer as runs from mig_run');

        const { error } = await runFailing(await scriptWith({ ...FIRST, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table customer add column b integer'] }), { schema: schema(), ...parameters });

        expect(error).toBe(message);
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual(runs);
    });

    test.each([{ install: 'no' }, { install: 'yes' }, { replace_objects: 'all' }, { lock_attempts: '0' }, { lock_attempts: '12' }])('%o is taken', async parameters => {
        await bookshop();

        expect((await run(await scriptWith(FIRST), { schema: schema(), ...parameters })).at(-1)).toBe('Done: 1 step ran.');
    });
});

// M4.1-AC-30, M4.1-AC-31, M4.1-AC-32, M4.1-AC-33
describe('Conditions on parts', () => {
    // M4.4-AC-40
    test('a retired part never runs and is recorded once; "ran" stays true where it ran before it was retired', async () => {
        await bookshop(CUSTOMERS);
        const before = { '20260302-0900-a': ['parts:', '  - fill:', "      do: update customer set mail = 'none' where mail is null", '  - other:', '      do: alter table customer add column a integer'] };
        const repair = { '20260303-0900-repair': ['parts:', '  - fix:', '      when: ran a.fill', '      do: alter table customer add column fixed integer'] };
        await run(await scriptWith(before));
        const retired = { '20260302-0900-a': [...before['20260302-0900-a'].slice(0, 2), '      retired: The application fills the mail now.', ...before['20260302-0900-a'].slice(2),
            '  - third:', '      do: alter table customer add column b integer'] };
        const script = await scriptWith({ ...retired, ...repair });

        expect(await run(script)).toEqual([
            '20260302-0900-a, part fill: retired, never runs: The application fills the mail now.',
            '20260302-0900-a, part other: already done',
            '20260302-0900-a, part third: done',
            '20260303-0900-repair, part fix: done',
            'Done: 2 steps ran.',
        ]);
        await run(script);
        expect(await rows("select part, state, error_message from mig_part_run where part = 'fill' order by id")).toEqual([
            { part: 'fill', state: 'done', error_message: null }, { part: 'fill', state: 'retired', error_message: 'The application fills the mail now.' },
        ]);
        expect(await rows('select state from mig_snippet order by name')).toEqual([{ state: 'done' }, { state: 'done' }]);
    });

    test('a retired part never runs on a new database, and "ran" is false there', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({
            '20260302-0900-a': ['parts:', '  - fill:', '      retired: Not needed.', "      do: update customer set mail = 'none' where mail is null"],
            '20260303-0900-repair': ['parts:', '  - fix:', '      when: ran a.fill', '      do: alter table customer add column fixed integer'],
        });

        expect(await run(script)).toEqual([
            '20260302-0900-a, part fill: retired, never runs: Not needed.',
            '20260303-0900-repair, part fix: skipped, because this is not true: ran a.fill',
            'Nothing to do.',
        ]);
        expect(await rows('select count(*)::integer as without_mail from customer where mail is null')).toEqual([{ without_mail: 1 }]);
        // The snippet is done: a retired part does not count.
        expect(await rows("select state from mig_snippet where name = '20260302-0900-a'")).toEqual([{ state: 'done' }]);
    });

    // M4.4-AC-25
    test('a run in which every part is done or skipped has nothing pending and stores the fingerprint of the script', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - done:', '      do: alter table customer add column a integer',
            '  - skipped:', '      when: column customer.no_such_column exists', '      do: delete from customer'] });

        await run(script);

        expect(await rows("select value from mig_meta where key = 'fingerprint'")).toEqual([{ value: fingerprintOf(script) }]);
        expect(await rows('select outcome from mig_run')).toEqual([{ outcome: 'done' }]);
        expect(await rows("select count(*)::integer as pending from mig_snippet where state = 'pending'")).toEqual([{ pending: 0 }]);
    });

    // M4.4-AC-26
    test('the condition of a part that is half done is not decided again: the part ends', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - mandatory:', '      when: not exists (select 1 from customer where id = 99)',
            '      column-set-not-null: { table: customer, column: mail }'] });
        // The first step is done, then the session ends; as a lost connection leaves it.
        const [main, last] = mainAndLast(script);
        await session(`select set_config('migace.parameters', 'schema', false), set_config('migace.schema', '${schema()}', false)`);
        const secondStep = main.findIndex(text => text.startsWith('select pg_temp.migace_begin(') && /, 2, 4,/.test(text));
        for (const statement of [...main.slice(0, secondStep), ...last]) {
            await session(statement);
        }
        expect(await states()).toEqual(['mandatory 1/4 done']);
        await exec("update customer set mail = 'none' where mail is null; insert into customer (id, name, mail, created_at) values (99, 'Ann', 'ann@example.org', now())");

        expect(await run(script)).toEqual(['20260302-0900-a, part mandatory: done', 'Done: 3 steps ran.']);
        expect(await states()).toEqual(['mandatory 1/4 done', 'mandatory 2/4 done', 'mandatory 3/4 done', 'mandatory 4/4 done']);
    });
});

describe('Conditions', () => {
    const COPY = ['parts:', '  - copy:', '      when: column customer.legacy_mail exists', '      do: update customer set mail = legacy_mail', '  - other:', '      do: alter table customer add column a integer'];
    const today = async () => (await rows("select to_char(current_date, 'YYYY-MM-DD') as day"))[0].day as string;
    /** A database on which a run of the script left the part copy out, and whose condition has become true since. */
    const leftOutAndNowTrue = async (script: string) => {
        await bookshop(CUSTOMERS);
        expect(await run(script)).toEqual([
            '20260302-0900-a, part copy: skipped, because this is not true: column customer.legacy_mail exists',
            '20260302-0900-a, part other: done',
            'Done: 1 step ran.',
        ]);
        expect(await rows('select state from mig_snippet')).toEqual([{ state: 'skipped' }]);
        await exec("alter table customer add column legacy_mail varchar(255) default 'old@example.org'");
    };

    // M7.28-AC-08: a script decides a condition once for a database (question 170).
    test('a part whose when is false is skipped, and stays left out for every later run of the same script, also when the condition has become true', async () => {
        const script = await scriptWith({ '20260302-0900-a': COPY });
        await leftOutAndNowTrue(script);

        expect(await run(script)).toEqual([`20260302-0900-a, part copy: left out by its condition, decided on ${await today()}`, '20260302-0900-a, part other: already done', 'Nothing to do.']);

        expect(await rows('select distinct mail from customer')).not.toEqual([{ mail: 'old@example.org' }]);
        expect(await states()).toEqual(['copy 1/1 skipped', 'other 1/1 done']);
        expect(await rows("select outcome from mig_run order by id desc limit 1")).toEqual([{ outcome: 'nothing to do' }]);
    });

    // M7.40-AC-10: found by the tester on 1 January 2027. The second run took back that the snippet was complete, and after the next
    // archive the database was too old for every later release.
    test('a second run of the same script leaves the snippet as the first decision left it: skipped, not pending', async () => {
        const script = await scriptWith({ '20260302-0900-a': COPY });
        await bookshop(CUSTOMERS);
        await run(script);
        expect(await rows('select state from mig_snippet')).toEqual([{ state: 'skipped' }]);

        await run(script);

        expect(await rows('select state from mig_snippet')).toEqual([{ state: 'skipped' }]);
    });

    test('a part that ran after it had been left out no longer makes its snippet skipped: with a part that is still to run, the snippet is pending', async () => {
        await bookshop(CUSTOMERS);
        const before = await scriptWith({ '20260301-0900-r': ['parts:', '  - p:', '      do: alter table customer add column r integer'] }, { ha: true });
        await run(before);
        const script = await scriptWith({ '20260301-0900-r': ['parts:', '  - p:', '      do: alter table customer add column r integer'],
            '20260302-0900-a': [...COPY, '  - later:', '      do: alter table customer drop column r', '      phase: finish'] }, { ha: true, compatible: [fingerprintOf(before)!] });
        const state = async () => (await rows("select state from mig_snippet where name = '20260302-0900-a'"))[0].state;
        await run(script, { schema: schema(), phase: 'start' });
        expect(await state()).toBe('skipped');
        await exec("alter table customer add column legacy_mail varchar(255) default 'old@example.org'");

        await run(script, { schema: schema(), phase: 'start', decide_again: 'yes' });

        expect(await states()).toContain('copy 1/1 done');
        expect(await state()).toBe('pending');
    });

    describe('A second run of the same script changes no state of a snippet', () => {
        const RETIRED = ['retired: The column was a bad idea.', 'parts:', '  - p:', '      do: alter table customer add column r integer'];
        const FAILS = ['parts:', '  - p:', '      do: alter table customer add column a integer', '  - again:', '      do: alter table customer add column a integer'];
        const snippets = () => rows('select name, state from mig_snippet order by name');
        const SNIPPETS: Array<[state: string, snippet: string[], parameters?: Record<string, string>]> = [
            ['done', ['parts:', '  - p:', '      do: alter table customer add column a integer']],
            ['skipped', COPY],
            ['retired', RETIRED],
            ['failed', FAILS],
        ];
        const KINDS: Array<[kind: string, parameters: Record<string, string>]> = [['the same script again', {}], ['with decide_again', { decide_again: 'yes' }], ['a dry run', { dry_run: 'yes' }]];

        for (const [state, snippet] of SNIPPETS) {
            test.each(KINDS)(`a snippet that is ${state}: %s`, async (_, parameters) => {
                const script = await scriptWith({ '20260302-0900-a': snippet });
                await bookshop(CUSTOMERS);
                await (state === 'failed' ? runFailing(script) : run(script));
                expect(await snippets()).toEqual([{ name: '20260302-0900-a', state }]);

                await (state === 'failed' && parameters.dry_run === undefined ? runFailing(script, { schema: schema(), ...parameters }) : run(script, { schema: schema(), ...parameters }));

                expect(await snippets()).toEqual([{ name: '20260302-0900-a', state }]);
            });
        }

        test.each(KINDS)('a snippet that came with the install: %s', async (_, parameters) => {
            const script = await scriptWith({ '20260302-0900-a': COPY });
            await bare();
            await run(script);
            expect(await snippets()).toEqual([{ name: '20260302-0900-a', state: 'included' }]);

            await run(script, { schema: schema(), ...parameters });

            expect(await snippets()).toEqual([{ name: '20260302-0900-a', state: 'included' }]);
        });
    });

    // M7.28-AC-08
    test('a script with another fingerprint decides the condition again, and runs the part when the condition has become true', async () => {
        await leftOutAndNowTrue(await scriptWith({ '20260302-0900-a': COPY }));
        const later = await scriptWith({ '20260302-0900-a': COPY, '20260309-0900-b': ['parts:', '  - more:', '      do: alter table customer add column b integer'] });

        expect(await run(later)).toEqual(['20260302-0900-a, part copy: done', '20260302-0900-a, part other: already done', '20260309-0900-b, part more: done', 'Done: 2 steps ran.']);
        expect(await rows('select distinct mail from customer')).toEqual([{ mail: 'old@example.org' }]);
        expect(await states()).toEqual(['copy 1/1 skipped', 'other 1/1 done', 'copy 1/1 done', 'more 1/1 done']);
    });

    // M7.28-AC-08
    test('a script with another fingerprint whose condition is still false leaves the part out again, and that decision holds for its own later runs', async () => {
        await bookshop(CUSTOMERS);
        await run(await scriptWith({ '20260302-0900-a': COPY }));
        const later = await scriptWith({ '20260302-0900-a': COPY, '20260309-0900-b': ['parts:', '  - more:', '      do: alter table customer add column b integer'] });

        expect((await run(later))[0]).toBe('20260302-0900-a, part copy: skipped, because this is not true: column customer.legacy_mail exists');
        await exec("alter table customer add column legacy_mail varchar(255) default 'old@example.org'");
        expect((await run(later))[0]).toBe(`20260302-0900-a, part copy: left out by its condition, decided on ${await today()}`);
        expect(await states()).toEqual(['copy 1/1 skipped', 'other 1/1 done', 'copy 1/1 skipped', 'more 1/1 done']);
    });

    // M7.28-AC-08
    test('a part of several steps that was left out stays left out with all its steps', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - mandatory:', '      when: column customer.legacy_mail exists', '      column-set-not-null: { table: customer, column: legacy_mail }'] });
        await run(script);
        await exec("alter table customer add column legacy_mail varchar(255) default 'old@example.org'");

        expect(await run(script)).toEqual([`20260302-0900-a, part mandatory: left out by its condition, decided on ${await today()}`, 'Nothing to do.']);

        expect(await states()).toEqual(['mandatory 1/4 skipped']);
        expect(await rows("select is_nullable from information_schema.columns where table_schema = current_schema() and table_name = 'customer' and column_name = 'legacy_mail'")).toEqual([{ is_nullable: 'YES' }]);
    });

    // M7.28-AC-09
    test('with the parameter decide_again a run of the same script asks the condition once more, and runs the part when it has become true', async () => {
        const script = await scriptWith({ '20260302-0900-a': COPY });
        await leftOutAndNowTrue(script);

        expect(await run(script, { schema: schema(), decide_again: 'yes' })).toEqual(['20260302-0900-a, part copy: done', '20260302-0900-a, part other: already done', 'Done: 1 step ran.']);
        expect(await rows('select distinct mail from customer')).toEqual([{ mail: 'old@example.org' }]);
        expect(await states()).toEqual(['copy 1/1 skipped', 'other 1/1 done', 'copy 1/1 done']);
        // What is done is done: the parameter asks nothing again that ran.
        expect(await run(script, { schema: schema(), decide_again: 'yes' })).toEqual(['20260302-0900-a, part copy: already done', '20260302-0900-a, part other: already done', 'Nothing to do.']);
    });

    // M7.28-AC-09
    test('with decide_again a condition that is still false leaves the part out again, with a new row; the value no is a plain run, and another value stops the run', async () => {
        const script = await scriptWith({ '20260302-0900-a': COPY });
        await bookshop(CUSTOMERS);
        await run(script);

        expect((await run(script, { schema: schema(), decide_again: 'yes' }))[0]).toBe('20260302-0900-a, part copy: skipped, because this is not true: column customer.legacy_mail exists');
        expect(await states()).toEqual(['copy 1/1 skipped', 'other 1/1 done', 'copy 1/1 skipped']);
        expect((await run(script, { schema: schema(), decide_again: 'no' }))[0]).toBe(`20260302-0900-a, part copy: left out by its condition, decided on ${await today()}`);
        const { error } = await runFailing(script, { schema: schema(), decide_again: 'perhaps' });
        expect(error).toBe('The parameter decide_again is "perhaps". It takes yes or no.');
    });

    // M7.35-AC-05: a repair that nearly every installation leaves out, a release that drops its column, and a third release.
    describe('that ask for a column or a table which is gone', () => {
        const WHEN = 'exists (select 1 from customer where points < 0)';
        const REPAIR = ['parts:', '  - repair:', `      when: ${WHEN}`, '      do: update customer set points = 0 where points < 0'];
        const DROP = ['parts:', '  - drop:', '      do: alter table customer drop column points'];
        const MORE = ['parts:', '  - more:', '      do: alter table customer add column b integer'];
        const first = () => scriptWith({ '20260302-0900-a': REPAIR });
        const second = () => scriptWith({ '20260302-0900-a': REPAIR, '20260309-0900-b': DROP });
        const third = () => scriptWith({ '20260302-0900-a': REPAIR, '20260309-0900-b': DROP, '20260316-0900-c': MORE });
        const GONE = `20260302-0900-a, part repair: left out as before: its condition asks for something that is gone (column "points" does not exist): ${WHEN}`;
        /** A database that took the first release, which left the repair out, and the second, which dropped the column. */
        const afterTwoReleases = async () => {
            await bookshop(CUSTOMERS);
            await exec('alter table customer add column points integer default 0');
            expect((await run(await first()))[0]).toBe(`20260302-0900-a, part repair: skipped, because this is not true: ${WHEN}`);
            expect((await run(await second()))[0]).toBe(`20260302-0900-a, part repair: skipped, because this is not true: ${WHEN}`);
        };

        test('a part that an earlier script left out stays left out, and the run says so in one line with the name that is gone', async () => {
            await afterTwoReleases();

            expect(await run(await third())).toEqual([GONE, '20260309-0900-b, part drop: already done', '20260316-0900-c, part more: done', 'Done: 1 step ran.']);

            expect((await rows("select state, error_message from mig_part_run where part = 'repair' order by id")).at(-1)).toEqual(
                { state: 'skipped', error_message: `when asks for something that is gone (column "points" does not exist): ${WHEN}` });
            // The script has decided now: its next run does not ask.
            expect((await run(await third()))[0]).toBe(`20260302-0900-a, part repair: left out by its condition, decided on ${await today()}`);
        });

        test('the same for a table that is gone, and for a run that decides again', async () => {
            await bookshop(CUSTOMERS);
            await exec('create table complaint (id bigint primary key)');
            const when = 'exists (select 1 from complaint)';
            const tidy = { '20260302-0900-a': ['parts:', '  - tidy:', `      when: ${when}`, '      do: delete from complaint'] };
            await run(await scriptWith(tidy));
            await exec('drop table complaint');
            const later = await scriptWith({ ...tidy, '20260316-0900-c': MORE });
            const gone = `20260302-0900-a, part tidy: left out as before: its condition asks for something that is gone (relation "complaint" does not exist): ${when}`;

            expect((await run(later))[0]).toBe(gone);
            expect((await run(later, { schema: schema(), decide_again: 'yes' }))[0]).toBe(gone);
        });

        test('a dry run says the same as the run, and counts no part that would run', async () => {
            await afterTwoReleases();

            const said = await run(await third(), { schema: schema(), dry_run: 'yes' });

            expect(said.slice(1)).toEqual([
                `20260302-0900-a, part repair: would be left out as before: its condition asks for something that is gone (column "points" does not exist): ${WHEN}`,
                '20260309-0900-b, part drop: already done', '20260316-0900-c, part more: would run', 'Dry run: 1 part would run. Nothing was changed.']);
        });

        test('a part of several steps stays left out with all its steps', async () => {
            await bookshop(CUSTOMERS);
            await exec('alter table customer add column points integer default 0');
            const mandatory = { '20260302-0900-a': ['parts:', '  - mandatory:', `      when: ${WHEN}`, '      column-set-not-null: { table: customer, column: name }'] };
            await run(await scriptWith(mandatory));
            await exec('alter table customer drop column points');

            const said = await run(await scriptWith({ ...mandatory, '20260316-0900-c': MORE }));

            expect(said).toEqual([GONE.replace('part repair', 'part mandatory'), '20260316-0900-c, part more: done', 'Done: 1 step ran.']);
            expect(await states()).toEqual(['mandatory 1/4 skipped', 'mandatory 1/4 skipped', 'more 1/1 done']);
        });

        test('for a part that no script has decided yet the error stays an error, so that a typing mistake is seen', async () => {
            await bookshop(CUSTOMERS);

            const { error } = await runFailing(await first());

            expect(error).toContain('20260302-0900-a, part repair: column "points" does not exist');
            expect(await states()).toEqual(['repair 1/1 failed']);
        });

        test('another error of a condition stays an error for a part that was left out before', async () => {
            await bookshop(CUSTOMERS);
            const divided = { '20260302-0900-a': ['parts:', '  - repair:', '      when: exists (select 1 from customer where 10 / (id - 1) < 0)', '      do: delete from customer'] };
            await exec('delete from customer');
            await run(await scriptWith(divided));
            await exec(CUSTOMERS);

            const { error } = await runFailing(await scriptWith({ ...divided, '20260316-0900-c': MORE }));

            expect(error).toContain('division by zero');
        });
    });

    // M7.28-AC-08
    test('a part that failed, or whose try did not end, behind the decision is not left out by it: its last try counts', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - copy:', '      when: column customer.legacy_mail exists', '      do: update customer set id = null'] });
        await run(script);
        await exec("alter table customer add column legacy_mail varchar(255) default 'old@example.org'");
        await runFailing(script, { schema: schema(), decide_again: 'yes' });
        expect(await states()).toEqual(['copy 1/1 skipped', 'copy 1/1 failed']);

        const { error } = await runFailing(script);

        expect(error).toContain('20260302-0900-a, part copy: null value in column "id"');
    });

    test('names of let work in the condition of every part', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': [
            'let:', '  has_customers: exists (select 1 from customer)', '  has_books: exists (select 1 from book where stock > 0)',
            'parts:', '  - one:', '      when: has_customers and not has_books', '      do: alter table customer add column a integer',
            '  - two:', '      when: has_books', '      do: alter table customer add column b integer',
            '  - three:', '      when: not has_books', '      do: alter table customer add column c integer',
        ] });

        expect(await run(script)).toEqual([
            '20260302-0900-a, part one: done',
            '20260302-0900-a, part two: skipped, because this is not true: has_books',
            '20260302-0900-a, part three: done',
            'Done: 2 steps ran.',
        ]);

        await empty('create table customer (id bigint)', 'create table book (id bigint, stock integer)');
        expect((await run(script))[0]).toBe('20260302-0900-a, part one: skipped, because this is not true: has_customers and not has_books');
    });

    test('a condition on the history is true when the part ran with success on this database', async () => {
        await bookshop(CUSTOMERS);
        const first = { '20260302-0900-first': ['parts:', '  - link:', '      when: column customer.mail exists', '      do: alter table customer add column a integer'] };
        const repair = { '20260303-0900-repair': ['parts:', '  - fix:', '      when: ran first.link', '      do: alter table customer add column fixed integer'] };

        await exec('alter table customer rename column mail to email');
        expect(await run(await scriptWith({ ...first, ...repair }))).toEqual([
            '20260302-0900-first, part link: skipped, because this is not true: column customer.mail exists',
            '20260303-0900-repair, part fix: skipped, because this is not true: ran first.link',
            'Nothing to do.',
        ]);

        // M7.28-AC-08: the same script has decided. Its conditions are asked again by the word of a person.
        await exec('alter table customer rename column email to mail');
        expect(await run(await scriptWith({ ...first, ...repair }), { schema: schema(), decide_again: 'yes' })).toEqual([
            '20260302-0900-first, part link: done', '20260303-0900-repair, part fix: done', 'Done: 2 steps ran.',
        ]);
    });

    test('a part that stopped with what its steps had made still in place continues at the step that failed: a script of before, or a session that ended', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - mandatory:', '      column-set-not-null: { table: customer, column: mail }'] });
        await runFailing(leavingWhatItMade(script));
        await exec("update customer set mail = 'jo@example.org' where mail is null");

        expect(await run(script)).toEqual(['20260302-0900-a, part mandatory: done', 'Done: 3 steps ran.']);
    });

    test('a part of several steps that stopped at a later step has not run', async () => {
        await bookshop(CUSTOMERS);
        // "ran" names only parts that run before, so the script never asks this during a run. The function of the script is asked directly.
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - mandatory:', '      column-set-not-null: { table: customer, column: mail }'] });
        const [main, last] = mainAndLast(script);
        await session(`select set_config('migace.parameters', 'schema', false), set_config('migace.schema', '${schema()}', false)`);
        for (const statement of main.slice(0, main.findIndex(text => text.startsWith('select pg_temp.migace_begin(')))) {
            await session(statement);
        }
        const ran = async () => (await session("select pg_temp.migace_ran('UID1', array['mandatory']) as ran"))[0].ran;
        const done = (step: number) => exec(`insert into mig_part_run (run_id, snippet_uid, snippet_name, part, step, steps, state, checksum, started_at)
            values (1, 'UID1', '20260302-0900-a', 'mandatory', ${step}, 4, 'done', 'v1:x', now())`);

        await done(1);
        await done(2);
        expect(await ran()).toBe(false);
        await done(3);
        await done(4);
        expect(await ran()).toBe(true);
        for (const statement of last) {
            await session(statement);
        }
    });
});

// M7.28-AC-01
describe('A part of several steps that was repaired after it stopped half-way', () => {
    const SHELVES = 'create table shelf (id bigint primary key); create table room (id bigint primary key); create table box (id bigint primary key, shelf_id bigint); '
        + 'insert into shelf values (1); insert into room values (7); insert into box values (1, 1)';
    /** A foreign key of the boxes, added without a look at the rows and validated in a second step. */
    const foreignKeyTo = (table: string) => ({ '20260302-0900-a': ['parts:', '  - link:', '      constraint-add-foreign-key:', '        table: box', '        name: box_shelf_fk',
        '        columns: [shelf_id]', `        references: ${table}`] });
    const constraints = () => rows("select conname as name, confrelid::regclass::text as to, convalidated as valid from pg_constraint where conrelid = 'box'::regclass and contype = 'f'");
    const checksumOf = async (script: string) => /migace_begin\('UID1', '20260302-0900-a', 'link', '(v1:[0-9a-f]+)'/.exec(script)![1];

    test('starts again at its first step with the text of the script, over what the text of before left, and says so in one line', async () => {
        await bookshop(SHELVES);
        const [wrong, repaired] = [await scriptWith(foreignKeyTo('room')), await scriptWith(foreignKeyTo('shelf'))];
        await runFailing(leavingWhatItMade(wrong));
        expect(await states()).toEqual(['link 1/2 done', 'link 2/2 failed']);
        expect(await constraints()).toEqual([{ name: 'box_shelf_fk', to: 'room', valid: false }]);

        const notices = await run(repaired);

        expect(notices).toEqual([
            `20260302-0900-a, part link: starts again at its first step: it stopped before its end in another version than this script has (ran ${await checksumOf(wrong)}, now ${await checksumOf(repaired)})`,
            '20260302-0900-a, part link: done', 'Done: 2 steps ran.',
        ]);
        expect(await constraints()).toEqual([{ name: 'box_shelf_fk', to: 'shelf', valid: true }]);
        expect(await states()).toEqual(['link 1/2 done', 'link 2/2 failed', 'link 1/2 done', 'link 2/2 done']);
        expect(await rows("select event, part, step, message from mig_log where event = 'starts again'")).toEqual([
            { event: 'starts again', part: 'link', step: 1, message: `ran ${await checksumOf(wrong)}, now ${await checksumOf(repaired)}` },
        ]);
    });

    test('a repair that stops too takes away what it made, and at the next run nothing is said about another text', async () => {
        await bookshop(SHELVES);
        await exec('insert into box values (2, 5)');
        await runFailing(leavingWhatItMade(await scriptWith(foreignKeyTo('room'))));
        const repaired = await scriptWith(foreignKeyTo('shelf'));
        await runFailing(repaired);
        expect(await states()).toEqual(['link 1/2 done', 'link 2/2 failed', 'link 1/2 done', 'link 2/2 failed']);
        expect(await constraints()).toEqual([]);
        await exec('delete from box where id = 2');

        const notices = await run(repaired);

        expect(notices).toEqual(['20260302-0900-a, part link: done', 'Done: 2 steps ran.']);
        expect(await constraints()).toEqual([{ name: 'box_shelf_fk', to: 'shelf', valid: true }]);
    });

    test('the text that the part had first, taken up again after another text ran a step, starts again too: the last text that ran is the one that counts', async () => {
        await bookshop(SHELVES);
        await exec('insert into box values (2, 5)');
        const [first, second] = [await scriptWith(foreignKeyTo('room')), await scriptWith(foreignKeyTo('shelf'))];
        await runFailing(leavingWhatItMade(first));
        await runFailing(leavingWhatItMade(second));
        // The boxes are in rooms now: the first text can be validated.
        await exec('insert into room values (1), (5)');

        const notices = await run(first);

        expect(notices[0]).toBe(`20260302-0900-a, part link: starts again at its first step: it stopped before its end in another version than this script has (ran ${await checksumOf(second)}, now ${await checksumOf(first)})`);
        expect(await constraints()).toEqual([{ name: 'box_shelf_fk', to: 'room', valid: true }]);
    });

    test('an index that the text of before built while the application wrote goes before the text of the script builds its own', async () => {
        // The name of the unique constraint is taken by another constraint: the index is built, and the constraint that is to take it fails.
        await bookshop('create table crate (id bigint primary key, code integer, shelf_id bigint, constraint crate_code_key check (code > 0))');
        const unique = (columns: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - one:', `      do: alter table crate add constraint crate_code_key unique (${columns})`] }, { ha: true });
        const indexed = () => rows("select pg_get_indexdef(indexrelid) as definition from pg_index where indrelid = 'crate'::regclass and not indisprimary");
        await runFailing(leavingWhatItMade(await unique('code')));
        expect(await states()).toEqual(['one 1/2 done', 'one 2/2 failed']);
        expect((await indexed())[0].definition).toMatch(/crate_code_key ON .*crate USING btree \(code\)$/);
        await exec('alter table crate drop constraint crate_code_key');

        const notices = await run(await unique('code, shelf_id'));

        expect(notices.slice(1)).toEqual(['20260302-0900-a, part one: done', 'Done: 2 steps ran.']);
        expect((await indexed()).map(each => each.definition)).toEqual([expect.stringMatching(/crate_code_key ON .*crate USING btree \(code, shelf_id\)$/)]);
    });

    test('a primary key that is built in steps: the check that stood for it on the way goes, and the key is built on the columns of the script', async () => {
        await bookshop('create table crate (code integer, place bigint not null); insert into crate values (null, 1), (2, 2)');
        const key = (column: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - key:', `      do: alter table crate add constraint crate_key primary key (${column})`] }, { ha: true });
        await runFailing(leavingWhatItMade(await key('code')));
        expect(await states()).toEqual(['key 1/5 done', 'key 2/5 failed']);

        const notices = await run(await key('place'));

        expect(notices.slice(1)).toEqual(['20260302-0900-a, part key: done', 'Done: 5 steps ran.']);
        // A mandatory column has a constraint of its own in the catalog of PostgreSQL 18, which is none of the part.
        expect(await rows("select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'crate'::regclass and contype <> 'n' order by 1"))
            .toEqual([{ name: 'crate_key', definition: 'PRIMARY KEY (place)' }]);
    });

    test('a new column with a unique rule that is built in steps: the column of the text of before goes, and the one of the script comes', async () => {
        await bookshop('create table crate (id bigint primary key); insert into crate values (1), (2)');
        const tagged = (rest: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - tag:', `      do: alter table crate add column tag integer ${rest}`] }, { ha: true });
        // Every row gets the default, so the unique index cannot be built.
        await runFailing(leavingWhatItMade(await tagged('default 0 unique')));
        expect((await states())[0]).toBe('tag 1/3 done');

        const notices = await run(await tagged('unique'));

        expect(notices.at(-1)).toBe('Done: 3 steps ran.');
        expect(await rows("select column_default from information_schema.columns where table_name = 'crate' and column_name = 'tag' and table_schema = current_schema()")).toEqual([{ column_default: null }]);
        expect(await rows("select pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'crate'::regclass and contype = 'u'")).toEqual([{ definition: 'UNIQUE (tag)' }]);
    });

    test('what the text of before left under another name stays where it is: a repair that changes the name of a thing takes the old one away itself', async () => {
        await bookshop(SHELVES);
        const named = (name: string, table: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - link:', '      constraint-add-foreign-key:', '        table: box', `        name: ${name}`,
            '        columns: [shelf_id]', `        references: ${table}`] });
        await runFailing(leavingWhatItMade(await named('box_room_fk', 'room')));

        await run(await named('box_shelf_fk', 'shelf'));

        expect(await constraints()).toEqual([{ name: 'box_room_fk', to: 'room', valid: false }, { name: 'box_shelf_fk', to: 'shelf', valid: true }]);
    });

    test('an undo that the database refuses is a failure of the part, with words that say what was tried, and the next run tries it again', async () => {
        await bookshop('create table crate (id bigint primary key); insert into crate values (1), (2)');
        const tagged = (rest: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - tag:', `      do: alter table crate add column tag integer ${rest}`] }, { ha: true });
        await runFailing(leavingWhatItMade(await tagged('default 0 unique')));
        // Somebody built a view on the column that the text of before left.
        await exec('create view v_crate as select tag from crate');

        const { error } = await runFailing(await tagged('unique'));

        expect(error).toMatch(/^20260302-0900-a, part tag: what the text of before left cannot be taken away: cannot drop column tag of table crate because other objects depend on it/);
        expect((await states()).at(-1)).toBe('tag 1/3 failed');
        expect(await rows("select column_default from information_schema.columns where table_name = 'crate' and column_name = 'tag' and table_schema = current_schema()")).toEqual([{ column_default: '0' }]);

        await exec('drop view v_crate');
        expect((await run(await tagged('unique'))).at(-1)).toBe('Done: 3 steps ran.');
    });

    test('only the steps that the text of before had done are undone: what stands under the name of a step that the part never reached is none of its things, and stays', async () => {
        await bookshop('create table crate (id bigint primary key, code integer, shelf_id bigint, constraint crate_code_key check (code > 0))');
        const unique = (columns: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - one:', `      do: alter table crate add constraint crate_code_key unique (${columns})`] }, { ha: true });
        await runFailing(leavingWhatItMade(await unique('code')));

        const { error } = await runFailing(await unique('code, shelf_id'));

        // The second step fails as before: the name is taken, by a constraint that the part did not make. PostgreSQL says so in the words of its catalog.
        expect(error).toMatch(/^20260302-0900-a, part one: .*(already exists|pg_constraint_conrelid_contypid_conname_index)/);
        expect(await rows("select contype::text as kind from pg_constraint where conrelid = 'crate'::regclass and conname = 'crate_code_key'")).toEqual([{ kind: 'c' }]);
    });

    test('a part that failed at its first step left nothing: the text of the script runs, and nothing is said about a start', async () => {
        await bookshop(SHELVES);
        await runFailing(await scriptWith(foreignKeyTo('no_such_table')));
        expect(await states()).toEqual(['link 1/2 failed']);

        expect(await run(await scriptWith(foreignKeyTo('shelf')))).toEqual(['20260302-0900-a, part link: done', 'Done: 2 steps ran.']);
    });

    test('a part that ran to its end in another version stays done: only a part that stopped before its end starts again', async () => {
        await bookshop(SHELVES);
        await exec('delete from box');
        await run(await scriptWith(foreignKeyTo('room')));

        const notices = await run(await scriptWith(foreignKeyTo('shelf')));

        expect(notices[0]).toMatch(/^20260302-0900-a, part link: already done, in another version than this script has/);
        expect(await constraints()).toEqual([{ name: 'box_shelf_fk', to: 'room', valid: true }]);
    });

    test('a dry run says of such a part that it would run again, and clears nothing away', async () => {
        await bookshop(SHELVES);
        await runFailing(leavingWhatItMade(await scriptWith(foreignKeyTo('room'))));

        const notices = await run(await scriptWith(foreignKeyTo('shelf')), { schema: schema(), dry_run: 'yes' });

        expect(notices).toContain('20260302-0900-a, part link: would run again: it failed at its last try');
        expect(await constraints()).toEqual([{ name: 'box_shelf_fk', to: 'room', valid: false }]);
    });
});

// M4.1-AC-34, M4.1-AC-35
describe('Checks and stop', () => {
    test('a false verify-before fails the part before its statement runs', async () => {
        await bookshop("insert into book (id, title, author, price_cents, stock) values (1, 'T', 'A', -5, 1)");
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - check:', '      verify-before:', '        - none: book.price_cents < 0',
            '      do: update book set stock = 99'] });

        const { error } = await runFailing(script);

        expect(error).toBe('20260302-0900-a, part check: verify-before is not true: none: book.price_cents < 0');
        expect(await rows('select stock from book')).toEqual([{ stock: 1 }]);
        expect(await states()).toEqual(['check 1/1 failed']);
    });

    test('a false verify-after fails the part, and its statement is undone', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - fill:', "      do: update customer set mail = 'x' where id = 1", '      verify-after:', '        - all: customer.mail is not null'] });

        const { error } = await runFailing(script);

        expect(error).toBe('20260302-0900-a, part fill: verify-after is not true: all: customer.mail is not null');
        expect(await rows('select mail from customer order by id')).toEqual([{ mail: 'maria@example.org' }, { mail: null }]);
    });

    test('a check as a boolean expression works before and after', async () => {
        await bookshop(CUSTOMERS);
        const script = (before: string, after: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - p:', `      verify-before: ${before}`,
            '      do: delete from customer where mail is null', `      verify-after: ${after}`] });

        expect((await runFailing(await script('(select count(*) from customer) > 5', 'true'))).error)
            .toBe('20260302-0900-a, part p: verify-before is not true: (select count(*) from customer) > 5');
        expect((await runFailing(await script('true', 'not exists (select 1 from customer)'))).error)
            .toBe('20260302-0900-a, part p: verify-after is not true: not exists (select 1 from customer)');
        expect(await rows('select count(*)::integer as customers from customer')).toEqual([{ customers: 2 }]);
        expect(await run(await script('exists (select 1 from customer)', '(select count(*) from customer) = 1'))).toEqual(['20260302-0900-a, part p: done', 'Done: 1 step ran.']);
    });

    test('the four checks on rows', async () => {
        await bookshop(CUSTOMERS);

        const notices = await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from book', '      verify-after:',
            "        - all: customer.name <> ''", '        - none: customer.id > 2', "        - exists: customer.mail like '%@example.org'", "        - single: customer.name = 'Jo'"] }));

        expect(notices).toEqual(['20260302-0900-a, part p: done', 'Done: 1 step ran.']);
    });

    test('a part with stop ends the run with its text, and nothing after it runs; with a false when it is skipped', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - no-source-left:', '      when: not column customer.mail exists',
            '      stop: |', '        The mail column is gone.', '        Restore it from a backup, then run again.', '  - after:', '      do: alter table customer add column a integer'] });

        expect(await run(script)).toEqual([
            '20260302-0900-a, part no-source-left: skipped, because this is not true: not column customer.mail exists',
            '20260302-0900-a, part after: done',
            'Done: 1 step ran.',
        ]);

        await bookshop('alter table customer drop column mail');
        const { error, notices } = await runFailing(script);
        expect(error).toBe('20260302-0900-a, part no-source-left: The mail column is gone.\nRestore it from a backup, then run again.');
        expect(notices).toHaveLength(2);
        expect((await model()).tables.find(table => table.name === 'customer')!.columns.map(column => column.name)).not.toContain('a');
    });
});

// M4.1-AC-36, M4.1-AC-37
describe('A statement outside a transaction', () => {
    const INDEX = { '20260302-0900-a': ['parts:', '  - index:', '      do: create unique index concurrently ux_customer_name on customer (name)', '  - after:', '      do: alter table customer add column a integer'] };

    test('is sent on its own, with a guard before and a record after, and not again on a second run', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith(INDEX);

        // M7.21-AC-02: the guard is a query whose answer psql keeps, and an \if around the statement.
        expect(script).toContain(`-- @migace label="20260302-0900-a, part index"\n-- part index\n--   ${ADMINISTRATOR_TEXTS['create-index']}\nselect pg_temp.migace_begin(`);
        expect(script).toContain(' as migace_guard\n\\gset\n\\if :migace_guard\n-- @migace label="20260302-0900-a, part index"\ncreate unique index concurrently ux_customer_name on customer (name)\n;\n\\endif\n');
        expect(await run(script)).toEqual(['20260302-0900-a, part index: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.']);
        expect(await states()).toEqual(['index 1/1 done', 'after 1/1 done']);
        expect(await run(script)).toEqual(['20260302-0900-a, part index: already done', '20260302-0900-a, part after: already done', 'Nothing to do.']);
    });

    test('one that fails is repeated on the next run, and no invalid index remains', async () => {
        await bookshop(CUSTOMERS, "insert into customer (id, name, created_at) values (3, 'Jo', now())");
        const script = await scriptWith(INDEX);

        const { error } = await runFailing(script);

        expect(error).toMatch(/^20260302-0900-a, part index: could not create unique index "ux_customer_name"/);
        // M7.28-AC-02: the database gave its error to the runner alone, and the runner told the script: the try has the code
        // and the message, as the try of a step inside a transaction has them, and the index that is not valid is gone at once.
        expect(await states()).toEqual(['index 1/1 failed']);
        expect(await rows('select error_code, error_message from mig_part_run')).toEqual([{ error_code: '23505', error_message: expect.stringMatching(/^could not create unique index "ux_customer_name"/) }]);
        expect(await rows("select count(*)::integer as indexes from pg_index where indrelid = 'customer'::regclass and not indisvalid")).toEqual([{ indexes: 0 }]);
        // M7.19-AC-11: the session lives and sends the last statements of the script: the run is recorded as failed at that
        // part, not as one that ended without a word.
        expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'failed' }]);
        expect(await rows("select value from mig_meta where key = 'run'")).toEqual([{ value: 'failed: 20260302-0900-a, part index' }]);
        expect(await rows("select event, part, message from mig_log where event in ('failed', 'run ended') order by id")).toEqual([
            { event: 'failed', part: 'index', message: expect.stringMatching(/^could not create unique index/) }, { event: 'run ended', part: null, message: 'failed' },
        ]);

        await exec('delete from customer where id = 3');
        // Where the index could not go at once, because another session held the table, it is still there: the next try takes it away first.
        await exec('create index ux_customer_name on customer (id)');
        expect(await run(script)).toEqual(['20260302-0900-a, part index: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.']);
        expect(await rows("select pg_get_indexdef('ux_customer_name'::regclass) like '%(name)' as of_the_script")).toEqual([{ of_the_script: true }]);
        expect(await states()).toEqual(['index 1/1 failed', 'index 1/1 done', 'after 1/1 done']);
        expect(await rows("select indisvalid from pg_index where indexrelid = 'ux_customer_name'::regclass")).toEqual([{ indisvalid: true }]);
        expect(await rows("select outcome from mig_run order by id")).toEqual([{ outcome: 'failed' }, { outcome: 'done' }]);
    });
});

// M7.28-AC-02
describe('A statement outside a transaction and the limit of a lock', () => {
    const INDEX = { '20260302-0900-a': ['parts:', '  - index:', '      do: create index concurrently ix_customer_name on customer (name)', '  - after:', '      do: alter table customer add column a integer'] };
    /** Sends the statements of a script by hand up to its index build, as a session does whose statement is about to wait. Returns the statements behind the line of finally. */
    async function upToTheIndex(script: string, parameters: Record<string, string> = {}): Promise<string[]> {
        const [main, last] = mainAndLast(script);
        const all = { schema: schema(), ...parameters };
        await session(`select ${Object.entries(all).map(([name, value]) => `set_config('migace.${name}', '${value}', false)`).join(', ')}, set_config('migace.parameters', '${Object.keys(all).join(',')}', false)`);
        for (const statement of main.slice(0, main.findIndex(text => text.startsWith('create index concurrently')))) {
            await session(statement);
        }
        return last;
    }
    const lockTimeout = async () => (await session('show lock_timeout'))[0].lock_timeout;
    const finish = async (last: string[]) => {
        for (const statement of last) {
            await session(statement);
        }
    };

    test('waits for as long as it takes by default: before it the limit of one wait is lifted, and behind it the limit of the run holds again', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith(INDEX);
        const [main] = mainAndLast(script);
        const last = await upToTheIndex(script);

        expect(await lockTimeout()).toBe('0');
        const index = main.findIndex(text => text.startsWith('create index concurrently'));
        await session(main[index]);
        await session(main[index + 1]);
        expect(await lockTimeout()).toBe(LIMITS.lock_timeout);
        await finish(last);
    });

    test('with a limit of tries it waits once, for as long as all the tries and their pauses would take', async () => {
        await bookshop(CUSTOMERS);
        const last = await upToTheIndex(await scriptWith(INDEX), { lock_attempts: '3', lock_timeout: '2s', lock_pause: '1s' });

        expect(await lockTimeout()).toBe('8s');
        await finish(last);
    });

    test('that ends by that limit gave up at a lock: the run is not failed, what the statement left is gone, and the next run builds the index', async () => {
        await bookshop(CUSTOMERS);
        const script = await scriptWith(INDEX);
        const last = await upToTheIndex(script, { lock_attempts: '1', lock_timeout: '1s' });
        // The statement ended by the limit and left an index that is not valid. The runner tells the script.
        await session(`create index ix_customer_name on ${schema()}.customer (name)`);
        await session(`update pg_index set indisvalid = false where indexrelid = '${schema()}.ix_customer_name'::regclass`);
        await session("select set_config('migace.error_code', '55P03', false), set_config('migace.error_message', 'canceling statement due to lock timeout', false)");

        await finish(last);

        expect(await states()).toEqual(['index 1/1 failed']);
        expect(await rows('select error_code, error_message from mig_part_run')).toEqual([{ error_code: '55P03',
            error_message: 'no lock within 1s. The statement waited for a lock, or for a transaction of this database that began before it. Nothing is wrong with the database: start the same run again.' }]);
        expect(await rows('select outcome from mig_run')).toEqual([{ outcome: 'gave up at a lock' }]);
        expect(await rows("select value from mig_meta where key = 'run'")).toEqual([{ value: 'no lock: 20260302-0900-a, part index' }]);
        expect(await rows("select event from mig_log where event in ('gave up at a lock', 'failed', 'run ended') order by id")).toEqual([{ event: 'gave up at a lock' }, { event: 'run ended' }]);
        expect(await rows("select to_regclass('ix_customer_name') is null as gone")).toEqual([{ gone: true }]);

        // The next try clears away what a failed try may have left, and here finds nothing.
        expect(await run(script)).toEqual(['index "ix_customer_name" does not exist, skipping', '20260302-0900-a, part index: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.']);
    });
});

// M4.1-AC-09
describe('Hostile text in a snippet', () => {
    test('a text with quotes, with the delimiter of the blocks and with something like a call of the script is only data', async () => {
        await bookshop(CUSTOMERS);
        const hostile = "x'); select pg_temp.migace_finish(null); $migace$ drop table customer; --";

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: |', `        update customer set name = '${hostile.replace(/'/g, "''")}' where id = 1`,
            '      verify-after: |', `        exists (select 1 from customer where name = '${hostile.replace(/'/g, "''")}')`] }));

        expect(await rows('select name from customer where id = 1')).toEqual([{ name: hostile }]);
        expect(await rows('select count(*)::integer as customers from customer')).toEqual([{ customers: 2 }]);
    });

    // The client contract: a label ends at its double quote. A runner that reads up to the first quote gets all of it.
    test('a label has no double quote, also where the name of a file of schema/ has one', async () => {
        await bare();
        const plan = { ...await planOf(projectWith({})), install: [{ file: '10-a"b.sql', line: 1, order: 1, sql: 'create table customer (id bigint)', checksum: 'v1:x' }] };

        const notices = await run(writeScript(plan));

        expect(notices).toContain('install, part 10-a"b.sql: done');
        expect(writeScript(plan)).toContain('label="install, schema/10-a\'b.sql:1"');
    });

    // M7.21-AC-05
    test('no line of a text can be taken for a line of the script: the text arrives in the rows as written', async () => {
        await bookshop(CUSTOMERS);
        const text = ['first', '\\if :migace_guard', ';', '\\gset', '-- @migace finally', "it's \\ the last"];
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      native:', '        postgresql: |', "          update customer set name = 'first",
            ...text.slice(1, -1).map(line => `          ${line}`), "          it''s \\ the last' where id = 1"] });

        // What the script would read as a line of its own stands in no line of it: the text is written with escapes, on one line.
        expect(script.split('\n').filter(line => line.startsWith('\\')).every(line => /^\\(set [A-Z_]+ on|gset|if :migace_guard|endif)$/.test(line))).toBe(true);
        expect(script.split('\n').filter(line => line === FINALLY)).toHaveLength(1);
        expect(await run(script)).toEqual(['20260302-0900-a, part p: done', 'Done: 1 step ran.']);
        expect(await rows('select name from customer where id = 1')).toEqual([{ name: text.join('\n') }]);
    });

    // M7.21-AC-02: the one kind of statement that stands in the script as it is, because the database refuses it inside a function.
    test.each([
        ["create index concurrently ix_a on customer (name) where name <> 'a\n;\nb'", 'a line holds ";" alone, which ends a statement of the script'],
        ["create index concurrently ix_a on customer (name) where name <> 'a\n\\gset\nb'", 'a line starts with a backslash, which is a line of psql in the script'],
        ['create index concurrently ix_a on customer ((tags[1:PORT]))', 'psql would put the value of its variable PORT in the place of ":PORT"'],
        ['create index concurrently ix_a on customer (name); drop table customer', 'a ";" outside a text ends a statement in psql: the text holds more than one statement'],
        ['-- @migace finally\ncreate index concurrently ix_a on customer (name)', 'its first line starts with "-- @migace", which is a line of the script itself'],
    ])('a statement outside a transaction that psql would read in another way is refused when the script is written: %j', async (sql, problem) => {
        const plan = await planOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: create index concurrently ix_a on customer (name)'] }));
        plan.snippets[0].parts[0].steps[0].sql = sql;

        expect(() => writeScript(plan)).toThrow(ScriptError);
        expect(() => writeScript(plan)).toThrow(`20260302-0900-a, part p: ${problem}. The script is a file that psql runs, and this statement cannot stand in it as it is. Write it another way.`);
    });

    test('the prefix of the ledger is a plain name', async () => {
        const plan = await planOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t'] }), { ledgerPrefix: 'x; drop table t; --' });

        expect(() => writeScript(plan)).toThrow('The prefix of the ledger tables is made of lower-case letters, digits and underscores');
    });

    test.each(['Mig_', '1mig_', 'mig-'])('the prefix %s is refused: it must start and go on with lower-case letters, digits and underscores', async prefix => {
        const plan = await planOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t'] }), { ledgerPrefix: prefix });

        expect(() => writeScript(plan)).toThrow('The prefix of the ledger tables is made of lower-case letters, digits and underscores');
    });
});

// M4.1-AC-38
describe('Time', () => {
    test('compiling the bookshop and running its script is measured', async () => {
        await scriptOf(BOOKSHOP_MIGRATIONS);
        const startCompile = performance.now();
        const script = await scriptOf(BOOKSHOP_MIGRATIONS);
        const compiled = performance.now();
        await bookshop(CUSTOMERS);
        const startRun = performance.now();
        await run(script);
        const firstRun = performance.now();
        await run(script);
        const secondRun = performance.now();

        expect(fs.existsSync(path.join(BOOKSHOP_MIGRATIONS, '20260302-0900-customer-loyalty.migql.yaml'))).toBe(true);
        console.log(`bookshop: load and compile ${(compiled - startCompile).toFixed(0)} ms, script ${script.length} characters, ` +
            `first run ${(firstRun - startRun).toFixed(0)} ms, second run ${(secondRun - firstRun).toFixed(0)} ms (PGlite)`);
    });
});

// M4.4-AC-36
describe('What happens to a deleted row', () => {
    test('is part of a foreign key, under do and as the parameter on-delete of the action', async () => {
        await bookshop('create table review (id bigint primary key, book_id bigint, customer_id bigint)');
        const script = await scriptWith({ '20260302-0900-a': ['parts:',
            '  - fk-book:', '      constraint-add-foreign-key: { name: fk_review_book, table: review, columns: book_id, references: book, on-delete: cascade }',
            '  - fk-customer:', '      do: alter table review add constraint fk_review_customer foreign key (customer_id) references customer on delete set null'] });

        await run(script);

        const review = (await model()).tables.find(table => table.name === 'review')!;
        expect(review.foreignKeys.map(key => [key.name, key.onDelete])).toEqual([['fk_review_book', 'cascade'], ['fk_review_customer', 'set null']]);
    });
});

// M4.4-AC-43
describe('A type and its alias', () => {
    test.each([
        ['timestamp with time zone', 'timestamptz'], ['timestamptz', 'timestamp with time zone'], ['character varying(40)', 'varchar(40)'],
        ['double precision', 'float8'], ['time(3) without time zone', 'time(3)'],
    ])('are one type: a column created as %s is kept by column-ensure with %s', async (created, ensured) => {
        await bookshop(CUSTOMERS);
        const add = ['parts:', '  - add:', `      do: alter table customer add column seen_at ${created}`];
        const typeOfColumn = async () => (await model()).tables.find(table => table.name === 'customer')!.columns.find(each => each.name === 'seen_at')!.type;
        await run(await scriptWith({ '20260302-0900-a': add }));
        const before = await typeOfColumn();

        await run(await scriptWith({ '20260302-0900-a': [...add, '  - ensure:', '      column-ensure:', '        table: customer', '        column: seen_at', `        type: ${ensured}`] }));

        expect(await states()).toEqual(['add 1/1 done', 'ensure 1/1 done']);
        expect(await typeOfColumn()).toBe(before);
    });
});

describe('Former names in the ledger', () => {
    const log = () => rows("select event, part, message from mig_log where event in ('renamed', 'failed') order by id");
    const OLD = { '20260302-0900-a': ['parts:', '  - link-staus:', '      do: alter table customer add column a integer'] };
    const NEW = { '20260302-0900-a': ['parts:', '  - link-status:', '      former-names: [link-staus]', '      do: alter table customer add column a integer'] };

    // M4.5-AC-08, M4.5-AC-09
    test('a part that ran under its former name is done and does not run again; one line in the log says so', async () => {
        await bookshop();
        await run(await scriptWith(OLD));

        expect(await run(await scriptWith(NEW))).toEqual(['20260302-0900-a, part link-status: already done', 'Nothing to do.']);
        await run(await scriptWith(NEW));

        expect(await rows('select part, state from mig_part_run order by id')).toEqual([{ part: 'link-staus', state: 'done' }]);
        expect(await log()).toEqual([{ event: 'renamed', part: 'link-status', message: 'link-staus' }]);
        expect(await rows("select state from mig_snippet")).toEqual([{ state: 'done' }]);
    });

    // M4.5-AC-10
    test('ran is true for a part that ran under a former name', async () => {
        await bookshop();
        await run(await scriptWith(OLD));
        const repair = { '20260303-0900-repair': ['parts:', '  - fix:', '      when: ran a.link-status', '      do: alter table customer add column fixed integer'] };

        expect(await run(await scriptWith({ ...NEW, ...repair }))).toEqual([
            '20260302-0900-a, part link-status: already done', '20260303-0900-repair, part fix: done', 'Done: 1 step ran.',
        ]);
    });

    // M4.5-AC-11
    test('a part that failed under its old name continues under its new name at the step that failed', async () => {
        await bookshop(CUSTOMERS);
        const part = (name: string, former: string[]) => ({ '20260302-0900-a': ['parts:', `  - ${name}:`, ...former, '      column-set-not-null: { table: customer, column: mail }'] });
        await runFailing(leavingWhatItMade(await scriptWith(part('mandatory', []))));
        await exec("update customer set mail = 'none' where mail is null");

        await run(await scriptWith(part('mail-mandatory', ['      former-names: mandatory'])));

        expect(await states()).toEqual(['mandatory 1/4 done', 'mandatory 2/4 failed', 'mail-mandatory 2/4 done', 'mail-mandatory 3/4 done', 'mail-mandatory 4/4 done']);
    });

    // M7.39-AC-04
    test('a part that failed under its old name and took away what it had made starts at its first step under its new name', async () => {
        await bookshop(CUSTOMERS);
        const part = (name: string, former: string[]) => ({ '20260302-0900-a': ['parts:', `  - ${name}:`, ...former, '      column-set-not-null: { table: customer, column: mail }'] });
        await runFailing(await scriptWith(part('mandatory', [])));
        await exec("update customer set mail = 'none' where mail is null");

        await run(await scriptWith(part('mail-mandatory', ['      former-names: mandatory'])));

        expect((await states()).slice(2)).toEqual(['mail-mandatory 1/4 done', 'mail-mandatory 2/4 done', 'mail-mandatory 3/4 done', 'mail-mandatory 4/4 done']);
    });

    // M4.5-AC-12
    test('a renamed snippet is found by its uid', async () => {
        await bookshop();
        await run(await scriptWith(OLD));
        const renamed = { '20260302-0900-b': ['former-names: a', ...OLD['20260302-0900-a']] };

        expect(await run(await scriptWith(renamed))).toEqual(['20260302-0900-b, part link-staus: already done', 'Nothing to do.']);
    });

    // M4.5-AC-13, M4.5-AC-14, as question 178 decided them (M7.32-AC-26): there is no stop.
    describe('a part that the script does not know, in a snippet with a part that did not run', () => {
        const NEW_NAME = ['  - link-status:', '      do: alter table customer add column linked integer'];
        const MORE = ['  - more:', '      do: alter table customer add column b integer'];
        const later = { '20260303-0900-b': ['parts:', '  - other:', '      do: alter table customer add column c integer'] };
        const UNKNOWN = '20260302-0900-a: the ledger has the part "link-staus", which this script does not know. It was removed, or renamed without former-names.';

        test('is named in one line, and nothing stops: a part that the ledger does not have under its name is a new part and runs', async () => {
            await bookshop();
            await run(await scriptWith(OLD));

            expect(await run(await scriptWith({ '20260302-0900-a': ['parts:', ...NEW_NAME, ...MORE], ...later }))).toEqual([
                UNKNOWN, '20260302-0900-a, part link-status: done', '20260302-0900-a, part more: done', '20260303-0900-b, part other: done', 'Done: 3 steps ran.',
            ]);
            expect(await states()).toEqual(['link-staus 1/1 done', 'link-status 1/1 done', 'more 1/1 done', 'other 1/1 done']);
            expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }, { outcome: 'done' }]);
        });

        test('with former-names it is that part: it does not run again, and no line names it', async () => {
            await bookshop();
            await run(await scriptWith(OLD));
            const remembered = { '20260302-0900-a': ['parts:', NEW_NAME[0], '      former-names: link-staus', OLD['20260302-0900-a'][2], ...MORE] };

            expect(await run(await scriptWith({ ...remembered, ...later }))).toEqual([
                '20260302-0900-a, part link-status: already done', '20260302-0900-a, part more: done', '20260303-0900-b, part other: done', 'Done: 2 steps ran.',
            ]);
        });

        test('only a part that ran is named: one that its condition left out under another name is not', async () => {
            await bookshop();
            await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - link-staus:', '      when: column customer.no_such exists', '      do: alter table customer add column a integer'] }));

            expect(await run(await scriptWith({ '20260302-0900-a': ['parts:', ...NEW_NAME] }))).toEqual(['20260302-0900-a, part link-status: done', 'Done: 1 step ran.']);
        });

        test('a dry run says the same: the line, and that the part would run', async () => {
            await bookshop();
            await run(await scriptWith(OLD));

            const said = await run(await scriptWith({ '20260302-0900-a': ['parts:', ...NEW_NAME, ...MORE] }), { schema: schema(), dry_run: 'yes' });

            expect(said.slice(1)).toEqual([UNKNOWN, '20260302-0900-a, part link-status: would run', '20260302-0900-a, part more: would run', 'Dry run: 2 parts would run. Nothing was changed.']);
        });
    });

    // M4.5-AC-15
    test('a part that was removed from a snippet whose other parts all ran is only reported', async () => {
        await bookshop();
        await run(await scriptWith({ '20260302-0900-a': [...OLD['20260302-0900-a'], '  - kept:', '      do: alter table customer add column b integer'] }));

        expect(await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - kept:', '      do: alter table customer add column b integer'] }))).toEqual([
            '20260302-0900-a: the ledger has the part "link-staus", which this script does not know. It was removed, or renamed without former-names.',
            '20260302-0900-a, part kept: already done',
            'Nothing to do.',
        ]);
    });

    // M4.5-AC-16
    test('a part that was renamed and changed does not run again, and the changed checksum is reported', async () => {
        await bookshop();
        await run(await scriptWith(OLD));
        const changed = { '20260302-0900-a': ['parts:', '  - link-status:', '      former-names: [link-staus]', '      do: alter table customer add column a bigint'] };

        const [notice] = await run(await scriptWith(changed));

        expect(notice).toMatch(/^20260302-0900-a, part link-status: already done, in another version than this script has \(ran v1:\w+, now v1:\w+\)$/);
    });
});

// M7.22: one session on the primary
describe('One session on the primary', () => {
    const TABLES = ['create table t_a (id bigint primary key, old_a integer)'];
    const SNIPPETS = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table t_a add column r integer', '  - q:', '      do: alter table t_a add column s integer'] };
    const script = async () => writeScript(await planOf(projectWith(SNIPPETS)));
    const runs = async () => (await rows('select count(*)::integer as runs from mig_run'))[0].runs;
    const columns = async () => (await rows(`select column_name from information_schema.columns where table_schema = '${schema()}' and table_name = 't_a' order by 1`)).map(row => row.column_name);

    /** The lock of a run in a schema, as a session takes it. */
    const lockOf = (name: string) => `(1296648001::bigint << 32) | '${name}'::regnamespace::oid::bigint`;

    // M7.22-AC-01
    describe('A run on a server that only reads', () => {
        const REPLICA = 'This server only reads: it is a replica, and a migration needs the primary, the server that takes writes. Nothing was changed and nothing was locked. '
            + 'Connect to the primary and start the run again. Its address is often the service whose name ends in -rw, or the port of the primary where a proxy has two.';
        /** No server of the tests in memory is a replica. The session is told that it is one: a function of that name stands before the one of PostgreSQL. */
        const asAReplica = async <T>(during: () => Promise<T>): Promise<T> => {
            await session('create schema if not exists replica');
            await session("create or replace function replica.pg_is_in_recovery() returns boolean language sql as 'select true'");
            await session('set search_path to replica, pg_catalog, public');
            try {
                return await during();
            } finally {
                await session('set search_path to public');
            }
        };

        test.each([['a run', {}], ['a dry run', { dry_run: 'yes' }]])('%s ends at the question, before it changes or locks anything, and says where a migration belongs', async (_what, more) => {
            await bookshop(...TABLES);
            let sent = 0;

            const { error, notices } = await asAReplica(async () => runFailing(await script(), { schema: schema(), ...more }, { beforeStatement: async () => { sent++; } }));

            expect(error).toBe(REPLICA);
            expect(notices).toEqual([]);
            // The first statement tells the session the fingerprint of the script. The second is the question.
            expect(sent).toBe(2);
            expect(await runs()).toBe(0);
            expect(await columns()).toEqual(['id', 'old_a']);
        });
    });

    // M7.22-AC-02
    describe('A run in a session that holds the lock of a run already', () => {
        const SHARED = 'Another run of a migration script works in this same session of the database: the session held the lock of a run before this run asked for it. '
            + 'That happens behind a pooler in transaction mode, which gives every transaction a session that others use too. This run changed nothing. '
            + 'Connect to the server itself, or through a pooler in session mode, and start the run again.';

        test('ends before it changes anything, says that the session is shared, and leaves the lock to the run that took it', async () => {
            await bookshop(...TABLES);
            await session(`select pg_advisory_lock(${lockOf(schema())})`);
            try {
                const { error } = await runFailing(await script());

                expect(error).toBe(SHARED);
                expect(await runs()).toBe(0);
                expect(await columns()).toEqual(['id', 'old_a']);
                expect(await session("select count(*)::integer as locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()")).toEqual([{ locks: 1 }]);
            } finally {
                await session('select pg_advisory_unlock_all()');
            }
        });

        test('a session that holds the lock of a run in another schema is a session of its own for this one', async () => {
            await bookshop(...TABLES);
            const other = schema();
            await bookshop(...TABLES);
            await session(`select pg_advisory_lock(${lockOf(other)})`);
            try {
                await run(await script());

                expect(await columns()).toEqual(['id', 'old_a', 'r', 's']);
            } finally {
                await session('select pg_advisory_unlock_all()');
            }
        });
    });

    // M7.22-AC-03
    describe('A run whose statement reaches another session than the statements before it', () => {
        const ANOTHER = 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. '
            + 'What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.';
        /**
         * The tests have one session. It is told, before a part, that the run noted another backend at its start: what a
         * statement finds in a session that is not its own. The last statements of the script, which have no label, find
         * the session of the run again, as they do where a pooler gives them that session: there the run gives its
         * settings back.
         */
        const swappedBefore = (part: string) => {
            let noted: string | undefined;
            return {
                beforeStatement: async (label: string | undefined) => {
                    if (noted === undefined && label === `20260301-0900-r, part ${part}`) {
                        noted = String((await session("select current_setting('migace.session_pid') as pid"))[0].pid);
                        await session("select set_config('migace.session_pid', '1', false)");
                    } else if (noted !== undefined && label === undefined) {
                        await session(`select set_config('migace.session_pid', '${noted}', false)`);
                    }
                },
            };
        };
        /** M7.32-AC-14: the statement says which session holds the lock of the run, and so the settings: here it is the one session of the tests. */
        const STAYED = / The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number \d+, which holds the lock of the run\. End that session \(select pg_terminate_backend\(<number>\)\), and take the address of the server itself for every command of MIG-Ace but check\.$/;

        test('ends before the part with a message in words, and the parts before it stay done', async () => {
            await bookshop(...TABLES);

            const { error } = await runFailing(await script(), undefined, swappedBefore('q'));

            expect(error).toContain(`20260301-0900-r, part q: ${ANOTHER}`);
            expect(error.slice(`20260301-0900-r, part q: ${ANOTHER}`.length)).toMatch(STAYED);
            expect(await columns()).toEqual(['id', 'old_a', 'r']);
            expect(await rows('select part, state from mig_part_run order by id')).toEqual([{ part: 'p', state: 'done' }]);
        });

        test('is no failed run: the session that found it is not the one of the run and records nothing, and the next run says that the run before ended without a word and goes on', async () => {
            await bookshop(...TABLES);
            await runFailing(await script(), undefined, swappedBefore('q'));
            expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'running' }]);

            await run(await script());

            expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'interrupted' }, { outcome: 'done' }]);
            expect(await columns()).toEqual(['id', 'old_a', 'r', 's']);
        });

        // The fourth statement is the question right behind the one in which the run notes its session; the tenth is a
        // setting of the run, some statements before the lock.
        test.each([[4, 'right behind the statement that notes the session'], [10, 'between that question and the lock']])(
            'is found before the lock too: a run whose statement %i is in another session, %s, ends there, with no part named and no run recorded', async at => {
                await bookshop(...TABLES);
                let sent = 0;

                const { error } = await runFailing(await script(), undefined, { beforeStatement: async () => {
                    if (++sent === at) {
                        await session("select set_config('migace.session_pid', '', false)");
                    }
                } });

                expect(error).toBe(ANOTHER);
                expect(await runs()).toBe(0);
            });
    });

    // M7.22-AC-04
    describe('A run whose statement a server refuses because it only reads', () => {
        /** What a replica answers to a statement that writes, said by the part itself: the tests have no replica. */
        const REFUSED = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table t_a add column r integer', '  - q:', '      native:', '        postgresql: |',
            '          do $$ begin', "            raise exception using errcode = '25006', message = 'cannot execute ALTER TABLE in a read-only transaction';", '          end $$'] };
        const REPLICA = 'This statement reached a server that only reads, a replica: a proxy that sends statements to several servers stands between this run and the primary. '
            + 'What the run did before is recorded, and nothing is half done by this. Connect to the primary itself and start the run again. PostgreSQL said: cannot execute ALTER TABLE in a read-only transaction';

        test('ends with a message in words, and its outcome is one of its own that breaks no installation', async () => {
            await bookshop(...TABLES);

            const { error, notices } = await runFailing(writeScript(await planOf(projectWith(REFUSED))));

            expect(error).toBe(`20260301-0900-r, part q: ${REPLICA}`);
            expect(notices.at(-1)).toBe('Stopped: a statement did not reach the session of this run on the primary. Nothing is wrong with the database: start the same run again on the server itself.');
            expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'another session' }]);
            expect(await rows("select value from mig_meta where key = 'run'")).toEqual([{ value: 'no session: 20260301-0900-r, part q' }]);
            expect(await rows('select part, state, error_code from mig_part_run order by id')).toEqual([{ part: 'p', state: 'done', error_code: null }, { part: 'q', state: 'failed', error_code: '25006' }]);
        });

        test('the next run goes on at that part', async () => {
            await bookshop(...TABLES);
            await runFailing(writeScript(await planOf(projectWith(REFUSED))));

            const notices = await run(await script());

            expect(notices).toContain('20260301-0900-r, part p: already done');
            expect(await columns()).toEqual(['id', 'old_a', 'r', 's']);
            expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'another session' }, { outcome: 'done' }]);
        });
    });

    // M7.22-AC-05
    describe('What a run that waits says about the session that holds the lock of a run', () => {
        const said = async (state: string | null, idle: number) => (await session(`select ${holderOfTheLock(state === null ? 'null::text' : `'${state}'`, String(idle), '4711')} as said`))[0].said;

        test('how long it has been idle, when it is', async () => {
            expect(await said('idle', 42)).toBe(' The session that holds the lock (process 4711) has been idle for 42 seconds.');
            expect(await said('idle', 1)).toBe(' The session that holds the lock (process 4711) has been idle for 1 second.');
            expect(await said('idle in transaction', 180)).toBe(' The session that holds the lock (process 4711) has been idle for 3 minutes.');
        });

        test('after five minutes of idleness, that the run may be over and its lock left behind in a pooler; the wait goes on', async () => {
            expect(await said('idle', 299)).toBe(' The session that holds the lock (process 4711) has been idle for 4 minutes.');
            expect(await said('idle', 300)).toBe(' The session that holds the lock (process 4711) has been idle for 5 minutes: the run may be over, and its lock left behind in a pooler, '
                + 'which keeps a session open when its client has gone. This wait goes on. Look at that session, and end it if no run belongs to it.');
        });

        test('the wait of the Java check asks the database with the same words', () => {
            const check = fs.readFileSync(fileURLToPath(new URL('../../../clients/java/src/startCheck/java/org/openbrod/migace/MigAceCheck.java', import.meta.url)), 'utf8');

            expect(check).toContain(`HOLDER_OF_THE_LOCK = ${JSON.stringify(holderOfTheLock('a.state', 'extract(epoch from clock_timestamp() - a.state_change)', 'l.pid'))};`);
        });

        test('nothing about a session that works, and nothing where the user may not read the state of the sessions of others', async () => {
            expect(await said('active', 900)).toBe('');
            expect(await said(null, 900)).toBe('');
        });
    });
});

// Found by the tester on 2 January 2027: a script speaks by notices, and in a database or for a role with
// client_min_messages = warning a dry run said nothing and ended well, as did a run: "six parts are waiting" and "nothing to
// do" looked the same.
describe('A session that does not take notices', () => {
    const NOTE = { '20260302-0900-a': ['parts:', '  - note:', '      do: alter table orders add column note varchar(10)'] };

    test.each(['warning', 'error'])('hears a run all the same, and has its setting back afterwards: %s', async level => {
        await empty('create table orders (id bigint primary key)');
        await exec(`set client_min_messages = ${level}`);

        const notices = await run(await scriptWith(NOTE));

        expect(notices).toContain('20260302-0900-a, part note: done');
        expect(await rows('show client_min_messages')).toEqual([{ client_min_messages: level }]);
    });

    test('hears a dry run, which changes nothing', async () => {
        await empty('create table orders (id bigint primary key)');
        await run(await scriptWith({}));
        await exec('set client_min_messages = warning');

        const notices = await run(await scriptWith(NOTE), { schema: schema(), dry_run: 'yes' });

        expect(notices.join('\n')).toContain('20260302-0900-a, part note: would run');
        expect(await rows('show client_min_messages')).toEqual([{ client_min_messages: 'warning' }]);
    });

    test('a session that asks for more than notices keeps what it asked for during the run', async () => {
        await empty('create table orders (id bigint primary key)');
        await exec('set client_min_messages = debug1');

        const notices = await run(await scriptWith(NOTE));

        expect(notices).toContain('20260302-0900-a, part note: done');
        expect(await rows('show client_min_messages')).toEqual([{ client_min_messages: 'debug1' }]);
    });
});
