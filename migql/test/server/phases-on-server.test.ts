import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { folderWith } from '../plan/project-folder.js';
import { scriptWith } from '../script/support.js';
import { hasJdk, programArguments, programStarted } from './java-program.js';
import { useServer } from './support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import { happensWithin } from '../../../tools/testing/time.js';

const { bookshop, connect, run, rows, server } = useServer();
let databases = 0;

/** The release before, and the upgrade: each snippet has a part that is safe for older instances and one that breaks them. */
const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table book add column r integer'] };
const UPGRADE = {
    ...BEFORE,
    '20260302-0900-a': ['parts:', '  - add:', '      do: alter table book add column language varchar(2)', '  - drop:', '      do: alter table book drop column r', '      phase: finish'],
    '20260303-0900-b': ['parts:', '  - add:', '      do: alter table orders add column note varchar(50)', '  - wait:', '      native:', '        postgresql: select pg_sleep(1.5)',
        '  - fill:', "      do: update orders set note = ''", '  - mandatory:', '      do: alter table orders alter column note set not null', '      phase: finish'],
};

async function scripts(): Promise<{ before: string, upgrade: string }> {
    const before = await scriptWith(BEFORE, { ha: true });
    return { before, upgrade: await scriptWith(UPGRADE, { ha: true, compatible: [fingerprintOf(before)!] }) };
}

const PARTS_DONE_TWICE = "select snippet_name, part from mig_part_run where state = 'done' group by snippet_name, part, step having count(*) > 1";
const phase = async (database: string) => (await rows(database, "select value from mig_meta where key = 'phase'")).map(row => row.value);

// M7.8-AC-13
describe.skipIf(!hasJdk)('Two runners in the same phase at the same time, as real processes', () => {
    test('each part of the phase runs once, in start and in finish, and both runners end well', async () => {
        const { before, upgrade } = await scripts();
        const database = await bookshop();
        await run(database, before);
        const scriptFile = path.join(temporaryFolder('migace-phases-'), 'migration-script-pg.sql');
        fs.writeFileSync(scriptFile, upgrade);
        const both = (name: string) => Promise.all([1, 2].map(() => programStarted(programArguments(server().connection(database), database, ['--param', 'lock_timeout=60s', '--phase', name, scriptFile]))));
        const partsDone = (runs: Array<{ lines: string[] }>) => runs.flatMap(each => each.lines.filter(line => /, part .*: done$/.test(line))).sort();

        const started = await both('start');

        expect(started.map(each => each.errors)).toEqual(['', '']);
        expect(started.map(each => each.code)).toEqual([0, 0]);
        expect(partsDone(started)).toEqual(['20260302-0900-a, part add: done', '20260303-0900-b, part add: done', '20260303-0900-b, part fill: done', '20260303-0900-b, part wait: done']);
        expect(await rows(database, PARTS_DONE_TWICE)).toEqual([]);
        expect(await phase(database)).toEqual([`started ${fingerprintOf(upgrade)}`]);

        const finished = await both('finish');

        expect(finished.map(each => each.errors)).toEqual(['', '']);
        expect(finished.map(each => each.code)).toEqual([0, 0]);
        expect(partsDone(finished)).toEqual(['20260302-0900-a, part drop: done', '20260303-0900-b, part mandatory: done']);
        expect(await rows(database, PARTS_DONE_TWICE)).toEqual([]);
        expect(await phase(database)).toEqual([`finished ${fingerprintOf(upgrade)}`]);
    });
});

// M7.8-AC-14
describe('While the phase start runs', () => {
    test('another session reads and writes a table that the run does not touch and one that gets a column, without an error and without a wait beyond the lock limit of a part', async () => {
        const { before, upgrade } = await scripts();
        const database = await bookshop();
        await run(database, before);
        const application = await connect(database);
        // Five seconds, which was the limit of one try until question 175: a write waits here behind the work of a step, not behind a try that waits.
        const limit = 5000;
        let running = true;
        let rounds = 0;
        let longest = 0;
        const timed = async (sql: string) => {
            const from = Date.now();
            await application.query(sql);
            longest = Math.max(longest, Date.now() - from);
        };
        // What an older instance of the application does all the time: it reads and writes with the columns it knows.
        const work = (async () => {
            while (running) {
                await timed('select count(*) from customer');
                await timed("update customer set name = name where id = (select min(id) from customer)");
                await timed('select id, title, author from book order by id limit 5');
                await timed("update book set title = title where id = (select min(id) from book)");
                await timed('select id, status from orders order by id limit 5');
                await timed("update orders set status = status where id = (select min(id) from orders)");
                rounds++;
            }
        })();

        const notices = await run(database, upgrade, { phase: 'start' });
        running = false;
        await work;

        expect(notices).toContain('20260303-0900-b, part fill: done');
        // The run took at least the wait of its middle part, and the other session worked all through it.
        expect(rounds).toBeGreaterThan(3);
        happensWithin('the other session does its work while the run waits', longest, limit);
        expect(await phase(database)).toEqual([`started ${fingerprintOf(upgrade)}`]);
    });
});

// M7.12-AC-12
describe('A view and a function that schema/ no longer has, on a column that a finish part drops', () => {
    const TABLES = 'create table orders (id bigint primary key, total integer not null, handled boolean, note varchar(10));\n';
    const KEPT = 'create function f_total() returns bigint language sql begin atomic select sum(total) from orders; end;\n';
    // PostgreSQL knows that these two use the column: it refuses to drop the column while they exist.
    const GONE = 'create view v_handled as select id from orders where handled;\n'
        + 'create function f_handled() returns bigint language sql begin atomic select count(*) from orders where handled; end;\n';
    const A = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] };
    const DROP = { ...A, '20260309-0900-b': ['parts:', '  - drop:', '      do: alter table orders drop column handled', '      phase: finish'] };
    const schema = (tables: string, objects: string) => folderWith({ '10-tables.sql': tables, '20-objects.sql': objects });
    const objects = (database: string) => rows(database, "select viewname as name from pg_views where schemaname = 'public' union all "
        + "select proname from pg_proc where pronamespace = 'public'::regnamespace order by name").then(found => found.map(row => row.name));

    test('start leaves both, and finish removes both before its parts run, and ends', async () => {
        const older = await scriptWith(A, { ha: true, schemaFolder: schema(TABLES, KEPT + GONE) });
        const newer = await scriptWith(DROP, { ha: true, compatible: [fingerprintOf(older)!], schemaFolder: schema(TABLES.replace(' handled boolean,', ''), KEPT) });
        const database = `gone_objects_${++databases}`;
        await server().createDatabase(database);
        await run(database, older);
        expect(await objects(database)).toEqual(['f_handled', 'f_total', 'v_handled']);

        await run(database, newer, { phase: 'start' });
        expect(await objects(database)).toEqual(['f_handled', 'f_total', 'v_handled']);
        const notices = await run(database, newer, { phase: 'finish' });

        expect(notices.filter(notice => /: dropped$|: done$|FAILED/.test(notice))).toEqual(['view v_handled: dropped', 'function f_handled(): dropped', '20260309-0900-b, part drop: done']);
        expect(await objects(database)).toEqual(['f_total']);
        expect(await rows(database, "select column_name from information_schema.columns where table_name = 'orders' and column_name = 'handled'")).toEqual([]);
        expect(await phase(database)).toEqual([`finished ${fingerprintOf(newer)}`]);
        // A second finish has nothing left to do.
        expect((await run(database, newer, { phase: 'finish' })).filter(notice => /: dropped$|: done$|FAILED/.test(notice))).toEqual([]);
    });
});
