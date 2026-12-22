import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fingerprintOf, LIMITS } from '@openbrod/migace-postgresql';
import { scriptWith } from '../script/support.js';
import { hasJdk, programArguments, programStarted } from './java-program.js';
import { useServer } from './support.js';

const { bookshop, connect, run, rows, server } = useServer();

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
        const scriptFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'migace-phases-')), 'migration-script-pg.sql');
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
        const limit = Number(/^(\d+)s$/.exec(LIMITS.lock_timeout)![1]) * 1000;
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
        expect(longest).toBeLessThan(limit);
        expect(await phase(database)).toEqual([`started ${fingerprintOf(upgrade)}`]);
    });
});
