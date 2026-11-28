import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@migace/core';
import { runScript } from '@migace/postgresql';
import { folderWith } from '../plan/project-folder.js';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, scriptOf, scriptWith } from '../script/support.js';
import { EXTENSIONS, executeOn, RUN_PARAMETERS, useServer } from './support.js';

const { connect, model, rows, run, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

let count = 0;

/** A new database with the schema of the extensions and nothing else. */
async function emptyDatabase(): Promise<string> {
    const name = `objects_${++count}`;
    await server().createDatabase(name);
    const admin = await connect(name);
    await admin.query(`create schema ${EXTENSIONS}; create extension pg_trgm with schema ${EXTENSIONS}`);
    await admin.end();
    return name;
}

const TABLES = 'create table orders (id bigint primary key, total integer not null, handled boolean);\n';
const SNIPPET = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] };
const scriptWithObjects = (objects: string) => scriptWith(SNIPPET, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': objects }) });

/** Runs a statement again and again in its own session until `stop` is set. Returns the errors it got. */
async function keepRunning(database: string, sql: string, stop: { done: boolean }): Promise<string[]> {
    const client: pg.Client = await connect(database);
    const errors: string[] = [];
    while (!stop.done) {
        await client.query(sql).catch((error: Error) => errors.push(error.message));
    }
    await client.end();
    return errors;
}

// M4.6-AC-17
describe('An install on a real server', () => {
    test('does not count the objects of an extension in the schema of the migration', async () => {
        const database = await emptyDatabase();
        const admin = await connect(database);
        await admin.query('create extension "uuid-ossp" with schema public');

        await run(database, await scriptWithObjects('create view v as select sum(total) as total from orders;'));

        expect(await rows(database, "select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
    });

    // M4.6-AC-21
    test('that loses its connection after any statement ends, after a normal run, in the same model', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const reference = await emptyDatabase();
        let statements = 0;
        const counting = await connect(reference);
        await runScript(script, async (sql, onNotice) => { statements++; return executeOn(counting)(sql, onNotice); }, { parameters: RUN_PARAMETERS });
        const expected = await model(reference);

        for (let last = 1; last < statements; last++) {
            const database = await emptyDatabase();
            const client = await connect(database);
            let sent = 0;
            await runScript(script, async (sql, onNotice) => {
                if (sent === last) {
                    await client.end();
                    throw new Error('connection closed by the test');
                }
                sent++;
                return executeOn(client)(sql, onNotice);
            }, { parameters: RUN_PARAMETERS }).catch(() => undefined);

            await run(database, script);

            expect(differencesText(compare(expected, await model(database))), `closed after statement ${last}`).toBe('');
            expect(await rows(database, "select value from mig_meta where key = 'install'"), `closed after statement ${last}`).toEqual([{ value: 'done' }]);
        }
    }, 600_000);
});

// M4.6-AC-42 to M4.6-AC-45
describe('Replacing objects while the application works', () => {
    const installed = async (objects: string): Promise<string> => {
        const database = await emptyDatabase();
        await run(database, await scriptWithObjects(objects));
        const admin = await connect(database);
        await admin.query('insert into orders (id, total) select id, id from generate_series(1, 100) as id');
        await admin.end();
        return database;
    };

    test('a session that reads a view while it is replaced gets the old or the new view, never an error', async () => {
        const database = await installed('create view v as select sum(total) as total from orders;');
        const stop = { done: false };
        const reading = keepRunning(database, 'select * from v', stop);

        for (let round = 0; round < 6; round++) {
            await run(database, await scriptWithObjects(`create view v as select sum(total) + ${round} as total from orders;`));
        }
        stop.done = true;

        expect(await reading).toEqual([]);
    });

    test('a session that inserts while a trigger is replaced writes no row without the trigger', async () => {
        const trigger = (n: number) => [
            `create function mark() returns trigger language plpgsql as $$ begin new.handled := true; new.total := new.total + ${n} * 0; return new; end $$;`,
            'create trigger trg_mark before insert on orders for each row execute function mark();',
            `-- ${n}`,
        ].join('\n').replace('before insert on', n % 2 === 0 ? 'before insert on' : 'before insert or update on');
        const database = await installed(trigger(0));
        const stop = { done: false };
        const inserting = keepRunning(database, 'insert into orders (id, total) values ((select coalesce(max(id), 0) + 1 from orders), 1)', stop);

        for (let round = 1; round <= 6; round++) {
            await run(database, await scriptWithObjects(trigger(round)));
        }
        stop.done = true;

        expect((await inserting).filter(error => !error.includes('duplicate key'))).toEqual([]);
        expect(await rows(database, 'select count(*)::integer as unhandled from orders where id > 100 and handled is not true')).toEqual([{ unhandled: 0 }]);
        expect((await rows(database, 'select count(*)::integer as inserted from orders where id > 100'))[0].inserted).toBeGreaterThan(0);
    });

    test('a call that runs while its function is replaced ends with the old body; the next call uses the new one', async () => {
        const body = (answer: string) => `create function slow_answer() returns text language plpgsql as $$ begin perform pg_sleep(1); return '${answer}'; end $$;`;
        const database = await installed(body('old'));
        const caller = await connect(database);

        const running = caller.query('select slow_answer() as answer');
        await sleep(300);
        const started = performance.now();
        await run(database, await scriptWithObjects(body('new')));

        expect(performance.now() - started).toBeLessThan(700);
        expect((await running).rows).toEqual([{ answer: 'old' }]);
        expect((await caller.query('select slow_answer() as answer')).rows).toEqual([{ answer: 'new' }]);
    });

    test('the replacement of a view waits for an open transaction that read it, within the limits, and the ledger shows the attempts', async () => {
        const database = await installed('create view v as select sum(total) as total from orders;');
        const reader = await connect(database);
        await reader.query('begin; select * from v');
        const changed = await scriptWithObjects('create view v as select sum(total) + 1 as total from orders;');
        const quick = { lock_timeout: '200ms', lock_pause: '100ms', lock_attempts: '3' };

        await expect(run(database, changed, quick)).rejects.toThrow('objects, part view v: no lock within 200ms, attempt 3 of 3. Locked by another session: orders');
        expect((await rows(database, "select state from mig_part_run where snippet_uid = '@objects' and part = 'view v' order by id")).map(row => row.state))
            .toEqual(['done', 'no lock', 'no lock', 'failed']);

        await reader.query('commit');
        expect(await run(database, changed, quick)).toContain('view v: replaced');
    });
});
