import { describe, expect, test } from 'vitest';
import { folderWith } from '../plan/project-folder.js';
import { createScriptDatabase, scriptWith } from './support.js';

const { bookshop, bare, interrupted, launch, run, runFailing, rows, exec } = createScriptDatabase();

const SNIPPET = { '20260302-0900-a': ['parts:', '  - p:', '      do: delete from no_such_table'] };
const SNIPPET_ON_ORDERS = { '20260302-0900-a': ['parts:', '  - p:', '      do: delete from orders where id < 0'] };
const READY = 'create table no_such_table (id bigint)';

const state = async () => (await rows("select value from mig_meta where key = 'run'")).map(row => row.value);

// M9.2-AC-02: an application that reads the meta table alone learns whether the last run ended, and where it failed.
describe('The state of the last run in the meta table', () => {
    test('is done after a run without a failure, also after one that had nothing to do, and after an install', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);

        await run(script);
        expect(await state()).toEqual(['done']);

        await run(script);
        expect(await rows('select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'nothing to do' }]);
        expect(await state()).toEqual(['done']);

        await bare();
        await run(script);
        expect(await state()).toEqual(['done']);
    });

    test('names the snippet and the part of a failed run, and is done after the run that got through', async () => {
        await bookshop();
        const script = await scriptWith(SNIPPET);

        await runFailing(script);
        expect(await state()).toEqual(['failed: 20260302-0900-a, part p']);

        await exec(READY);
        await run(script);
        expect(await state()).toEqual(['done']);
    });

    test('a part sees the run as running, with its own snippet and part', async () => {
        await bookshop();

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - first:', '      native:', '        postgresql: create table seen_first as select value from mig_meta where key = \'run\'',
            '  - second:', '      native:', '        postgresql: create table seen_second as select value from mig_meta where key = \'run\''] }));

        expect(await rows('select (select value from seen_first) as first, (select value from seen_second) as second'))
            .toEqual([{ first: 'running: 20260302-0900-a, part first', second: 'running: 20260302-0900-a, part second' }]);
    });

    test('a run that ended in the middle stays running, with the part that it started last', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        // A session that ends in the middle: nothing after the last statement of the part is sent.
        const cut = script.slice(0, script.indexOf("select pg_temp.migace_snippet("));
        expect(cut).toContain("select pg_temp.migace_step(");

        await interrupted(cut.replace(/-- @migace statement\n$/, ''));

        expect(await state()).toEqual(['running: 20260302-0900-a, part p']);
        expect(await rows('select outcome from mig_run')).toEqual([{ outcome: 'running' }]);
    });

    // M7.19-AC-01
    test('a run that finds nothing to do does not mark the database as running, at no moment of it', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        expect(await state()).toEqual(['done']);

        // The second run has no part to start. It is lost before its end: the state is what it was before it.
        await interrupted(script.slice(0, script.indexOf('-- @migace statement\nselect pg_temp.migace_finish()')));

        expect(await state()).toEqual(['done']);
        expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }, { outcome: 'running' }]);
    });

    // M7.19-AC-01
    test('the first run of a database that has nothing to do leaves the state done, although no part wrote it', async () => {
        await bare();
        const script = await scriptWith({});

        await run(script);
        await run(script);

        expect(await state()).toEqual(['done']);
    });

    // M7.19-AC-01
    test('a run that replaces a view marks the database as running while it does so, with the object', async () => {
        await bare();
        const tables = 'create table orders (id bigint primary key, total integer);\n';
        const withView = (body: string) => scriptWith(SNIPPET_ON_ORDERS, { schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': `create view v_totals as ${body};` }) });
        await run(await withView('select id from orders'));
        const script = await withView('select id, total from orders');

        // Lost behind the statement that replaced the view.
        const at = script.indexOf('-- @migace statement\nselect pg_temp.migace_finish()');
        await interrupted(script.slice(0, at));

        expect((await state())[0]).toMatch(/^running: objects, part view v_totals/);
    });

    test('a failure of a view or a function is named with the object', async () => {
        await bare();
        const tables = 'create table orders (id bigint primary key, total integer);\n';
        const withFunction = (f: string) => scriptWith(SNIPPET_ON_ORDERS, { schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': `${f}\ncreate view v_f as select f() as value;` }) });
        await run(await withFunction('create function f() returns integer language sql as $$ select 1 $$;'));

        // A function that a view uses cannot be dropped, and its result type cannot be changed without that.
        await runFailing(await withFunction("create function f() returns text language sql as $$ select '1' $$;"));

        expect(await state()).toEqual(['failed: objects, part function f()']);
    });
});

// M9.2-AC-07: a launcher sends the script when the database holds its fingerprint from a run before, and the last run did not end well.
describe('The first check of a launcher and the state of the last run', () => {
    test('sends the script to a database whose last run failed or did not end, although it holds the fingerprint of the script', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        expect((await launch(script)).statements).toBe(0);

        for (const left of ['failed: 20260302-0900-a, part p', 'failed', 'running', 'running: 20260302-0900-a, part p']) {
            await exec(`update mig_meta set value = '${left}' where key = 'run'`);

            const { statements } = await launch(script);

            expect(statements, left).toBeGreaterThan(10);
            expect(await state()).toEqual(['done']);
        }
    });

    test('a ledger that has no state of a run yet, written by an earlier script, is asked for its fingerprint alone', async () => {
        await bookshop(READY);
        const script = await scriptWith(SNIPPET);
        await run(script);
        await exec("delete from mig_meta where key = 'run'");

        expect((await launch(script)).statements).toBe(0);
    });
});
