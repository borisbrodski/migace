import { afterEach, describe, expect, test } from 'vitest';
import type { Database, Plan, PlanPart } from '@openbrod/migace-core';
import { PGLITE } from '../src/pglite-database.js';
import { formsOfWhatWasRead } from '../src/expression-forms.js';
import { READ_SETTINGS } from '../src/read-settings.js';
import { applied, takenAway, buildSchema, checksThatHoldWhenEmpty, copyLine, dryRunBefore, hasLedger, loadStatements, psqlCommand, readModel, runOn, secondRun, StatementFailed, withoutRestrict } from '../src/proof.js';
import { writeScript } from '../src/script.js';

const opened: Database[] = [];

async function database(): Promise<Database> {
    const created = await PGLITE.create();
    opened.push(created);
    return created;
}

afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

const part = (name: string, sql: string): PlanPart => ({ name, checksum: `v1:${name}`, verifyBefore: [], verifyAfter: [], steps: [{ sql, outsideTransaction: false }] });

/** A script with one snippet whose parts run the statements. */
function script(parts: PlanPart[], install: string[] = []): string {
    const plan: Plan = {
        ledgerPrefix: 'mig_', snippets: [{ uid: '01JG0000000000000000000001', name: '20260302-0900-a', slug: 'a', parts }],
        install: install.map((sql, index) => ({ file: '10-tables.sql', line: index + 1, sql, checksum: `v1:${index}` })), objects: [], extensions: [], findings: [],
    };
    return writeScript(plan);
}

const EMPTY_LEDGER = writeScript({ ledgerPrefix: 'mig_', snippets: [], install: [], objects: [], extensions: [], findings: [] });

/** A database with a ledger of no snippet and a table orders in the schema. */
async function baseline(schema = 'public'): Promise<Database> {
    const target = await database();
    await target.send(`create schema if not exists "${schema}"`);
    await runOn(target, EMPTY_LEDGER, schema);
    await target.send(`set search_path to "${schema}"; create table orders (id bigint primary key, total integer); insert into orders values (1, 10), (2, null); set search_path to public`);
    return target;
}

// M5.2-AC-03
describe('The expected schema', () => {
    test('is built from the statements in their order, in the schema of the run, and read as a model', async () => {
        const target = await database();

        await buildSchema(target, 'Shop One', [
            { file: '10-tables.sql', line: 1, sql: 'create table orders (id bigint primary key)' },
            { file: '20-views.sql', line: 3, sql: 'create view v_orders as select id from orders' },
        ]);

        expect((await readModel(target, 'Shop One', 'mig_')).tables.map(table => table.name)).toEqual(['orders']);
    });

    test('names the statement that PostgreSQL refused, with the message of PostgreSQL', async () => {
        const statement = { file: '20-views.sql', line: 3, sql: 'create view v as select amount from orders' };

        const failure = await buildSchema(await database(), 'public', [statement]).catch(error => error as StatementFailed);

        expect(failure).toBeInstanceOf(StatementFailed);
        expect(failure).toMatchObject({ statement, message: 'relation "orders" does not exist' });
    });
});

// M5.2-AC-06, M5.2-AC-08, M5.2-AC-09
describe('A baseline', () => {
    test('is loaded statement by statement', async () => {
        const target = await database();

        await loadStatements(target, [{ file: '1.0.0.sql', line: 1, sql: 'create table t (id integer)' }, { file: '1.0.0.sql', line: 2, sql: 'insert into t values (1)' }]);

        expect(await target.query('select id from t')).toEqual([{ id: 1 }]);
    });

    test('leaves the session as it was before, whatever settings a dump makes', async () => {
        const target = await database();
        const notices: string[] = [];
        const before = await target.query("select current_setting('search_path') as path");

        await loadStatements(target, [
            { file: '1.0.0.sql', line: 1, sql: 'SET client_min_messages = warning' },
            { file: '1.0.0.sql', line: 2, sql: "SELECT pg_catalog.set_config('search_path', '', false)" },
        ]);
        await target.send("do $$ begin raise notice 'heard'; end $$", notice => notices.push(notice));

        expect(notices).toEqual(['heard']);
        expect(await target.query("select current_setting('search_path') as path")).toEqual(before);
    });

    test('a statement that fails names its file and line', async () => {
        const statement = { file: '1.0.0.sql', line: 7, sql: 'insert into missing values (1)' };

        await expect(loadStatements(await database(), [statement])).rejects.toMatchObject({ statement, message: 'relation "missing" does not exist' });
    });

    test('loses the restrict lines of pg_dump, and every other line keeps its number', () => {
        expect(withoutRestrict('\\restrict abc123\nSET x = 1;\n\\unrestrict abc123\n')).toBe('\nSET x = 1;\n\n');
    });

    test('a command of psql is found with its line', () => {
        expect(psqlCommand('SET x = 1;\n\\connect shop\n')).toEqual({ line: 2, command: '\\connect' });
        expect(psqlCommand("INSERT INTO t VALUES ('\\x');\n")).toBeUndefined();
    });

    test('a COPY from stdin is found with its line', () => {
        expect(copyLine('SET x = 1;\nCOPY public.t (id) FROM stdin;\n1\n\\.\n')).toBe(2);
        expect(copyLine("INSERT INTO t VALUES ('COPY x FROM stdin;');\n")).toBeUndefined();
    });
});

// M5.2-AC-10
describe('The ledger of a baseline', () => {
    test('is found in the schema of the run with the prefix of the project', async () => {
        const target = await baseline('shop');

        expect(await hasLedger(target, 'shop', 'mig_')).toBe(true);
        expect(await hasLedger(target, 'shop', 'lg_')).toBe(false);
        expect(await hasLedger(target, 'public', 'mig_')).toBe(false);
    });
});

// M5.2-AC-13, M5.2-AC-14, M5.2-AC-15
describe('A run of the script', () => {
    test('runs through the reference runner and gives its notices', async () => {
        const target = await baseline();

        const result = await runOn(target, script([part('note', 'alter table orders add column note text')]), 'public');

        expect(result.failure).toBeUndefined();
        expect(result.notices).toContain('20260302-0900-a, part note: done');
        expect(await applied(target, 'public', 'mig_')).toEqual({ snippets: 1, parts: 1 });
        expect((await readModel(target, 'public', 'mig_')).tables.map(table => table.name)).toEqual(['orders']);
    });

    // M7.15-AC-03
    test('says what it took away before a part: the views, and the functions and procedures, that used a column of the part', async () => {
        const target = await baseline();
        await target.send('create view v_totals as select sum(total) as total from orders; create function has_total() returns boolean begin atomic select exists (select 1 from orders where total > 0); end');
        const widen: PlanPart = { ...part('widen', 'alter table orders alter column total type bigint'), steps: [{ sql: 'alter table orders alter column total type bigint', outsideTransaction: false, columns: ['orders.total'] }] };

        expect((await runOn(target, script([part('note', 'alter table orders add column note text'), widen]), 'public')).failure).toBeUndefined();

        expect(await takenAway(target, 'public', 'mig_')).toEqual([
            { snippet: '20260302-0900-a', part: 'widen', what: 'views', names: 'v_totals' },
            { snippet: '20260302-0900-a', part: 'widen', what: 'functions and procedures', names: 'has_total()' },
        ]);
    });

    test('took nothing away when no part changed a column that something uses, and the run before does not count', async () => {
        const target = await baseline();
        await target.send('create view v_totals as select sum(total) as total from orders');
        const widen: PlanPart = { ...part('widen', 'alter table orders alter column total type bigint'), steps: [{ sql: 'alter table orders alter column total type bigint', outsideTransaction: false, columns: ['orders.total'] }] };
        await runOn(target, script([widen]), 'public');

        await runOn(target, script([widen, part('note', 'alter table orders add column note text')]), 'public');

        expect(await takenAway(target, 'public', 'mig_')).toEqual([]);
    });

    test('that fails names the snippet, the part, the statement and the message of PostgreSQL', async () => {
        const target = await baseline();
        const sql = 'alter table orders alter column total set not null';

        const { failure } = await runOn(target, script([part('mandatory', sql)]), 'public');

        expect(failure).toEqual({ label: '20260302-0900-a, part mandatory', statement: expect.stringContaining('alter table orders alter column total set not null'), message: expect.stringMatching(/column "total" of relation "orders" contains null values/) });
    });

    test('the model leaves out the tables of the ledger', async () => {
        const model = await readModel(await baseline(), 'public', 'mig_');

        expect(model.tables.map(table => table.name)).toEqual(['orders']);
    });
});

// M5.2-AC-18
describe('A second run', () => {
    test('that does nothing says so', async () => {
        const target = await baseline();
        const run = script([part('note', 'alter table orders add column note text')]);
        await runOn(target, run, 'public');

        expect(await secondRun(target, run, 'public', 'mig_')).toEqual({ steps: [], objects: [], failure: undefined });
    });

    test('lists the steps that ran again', async () => {
        const target = await baseline();
        await runOn(target, script([part('note', 'alter table orders add column note text')]), 'public');

        const second = await secondRun(target, script([part('note', 'alter table orders add column note text'), part('more', 'alter table orders add column more text')]), 'public', 'mig_');

        expect(second.steps).toEqual(['20260302-0900-a, part more: done']);
    });
});

// M7.32-AC-19: only the database knows the value of an expression.
describe('The check constraints that hold for a row in which their columns are empty', () => {
    test('are those whose expression is not false then: an expression without a value lets a row in, as PostgreSQL has it', async () => {
        const target = await baseline('Shop One');

        const hold = await checksThatHoldWhenEmpty(target, 'Shop One', [
            { table: 'orders', check: 'ck_positive', expression: '(total > 0)' },
            { table: 'orders', check: 'ck_given', expression: '(COALESCE(total, 0) > 0)' },
            { table: 'orders', check: 'ck_either', expression: '((total IS NULL) OR (total > 5))' },
        ]);

        expect([...hold].sort()).toEqual(['orders.ck_either', 'orders.ck_positive']);
    });

    test('asks nothing where there is no check to ask about', async () => {
        const target = await database();

        expect(await checksThatHoldWhenEmpty(target, 'a schema that is not there', [])).toEqual(new Set());
    });
});

// M7.32-AC-12: the proof plays the dry run of a script before the run, and holds the two against each other.
describe('The dry run before a run of the proof', () => {
    const NOTE = part('note', 'alter table orders add column note text');
    const MORE = part('more', 'alter table orders add column more text');
    /** A part with a condition on the rows of the table. */
    const paid = (sql: string): PlanPart => ({ ...part('paid', sql), when: { sql: 'exists (select 1 from orders where total > 100)', text: 'orders has a row with a total over 100' } });

    test('says which parts would run and changes nothing, and the run that follows agrees with it', async () => {
        const target = await baseline();
        await runOn(target, script([NOTE]), 'public');
        const upgrade = script([NOTE, MORE]);
        const columns = () => target.query("select column_name from information_schema.columns where table_name = 'orders' order by 1");
        const before = await columns();

        const dry = await dryRunBefore(target, upgrade, 'public', 'mig_');

        expect(dry.wouldRun).toEqual(['20260302-0900-a, part more']);
        expect(await columns()).toEqual(before);
        expect(await target.query('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 2 }]);
        await runOn(target, upgrade, 'public');
        expect(await dry.problems()).toEqual([]);
    });

    test('a part that ran and that the dry run did not announce is a problem, and so is one that it announced and that did not run', async () => {
        const target = await baseline();
        const dry = await dryRunBefore(target, script([NOTE]), 'public', 'mig_');

        await runOn(target, script([MORE]), 'public');

        expect(await dry.problems()).toEqual([
            '20260302-0900-a, part more ran, and the dry run before did not say that it would',
            'the dry run said that 20260302-0900-a, part note would run, and it did not',
        ]);
    });

    test('a dry run during which the schema changes is a problem', async () => {
        const target = await baseline();
        // A database that changes the schema when the dry run is sent: what a defect of the script would look like, if PostgreSQL let it write.
        let sneaked = false;
        const leaking: Database = {
            ...target,
            query: (sql, values) => target.query(sql, values),
            send: async (sql, onNotice) => {
                if (!sneaked && sql.includes('migace_fingerprint')) {
                    sneaked = true;
                    // A change that the catalog records at the column alone.
                    await target.send('alter table orders alter column total set default 0');
                }
                return target.send(sql, onNotice);
            },
        };
        const upgrade = script([NOTE]);

        const dry = await dryRunBefore(leaking, upgrade, 'public', 'mig_');
        await runOn(target, upgrade, 'public');

        expect(sneaked).toBe(true);
        expect(await dry.problems()).toEqual(['the dry run before the run changed the database']);
    });

    test('a dry run that fails is a problem, with the message of the script', async () => {
        const target = await baseline();
        await target.send("update mig_meta set value = '99' where key = 'format'");

        const dry = await dryRunBefore(target, script([NOTE]), 'public', 'mig_');

        expect(await dry.problems()).toEqual([expect.stringMatching(/^the dry run before the run failed: the script: The ledger of this database has the format 99\./)]);
    });

    test('a ledger of an older format has no dry run to hold: the script says that it cannot tell, and that is no problem', async () => {
        const target = await baseline();
        await target.send("update mig_meta set value = '4' where key = 'format'");
        const upgrade = script([NOTE]);

        const dry = await dryRunBefore(target, upgrade, 'public', 'mig_');
        await runOn(target, upgrade, 'public');

        expect(dry.wouldRun).toEqual([]);
        expect(await dry.problems()).toEqual([]);
    });

    test('a part that the dry run would leave out as the database is, and that ran, is a problem unless rows were inserted on the way', async () => {
        const target = await baseline();
        const upgrade = script([paid('alter table orders add column paid boolean')]);
        const dry = await dryRunBefore(target, upgrade, 'public', 'mig_');
        expect(dry).toMatchObject({ wouldRun: [], leftOut: ['20260302-0900-a, part paid'] });

        // A row of the test data arrives before the part, as a walk of the proof inserts it.
        await target.send('insert into orders values (3, 500)');
        await runOn(target, upgrade, 'public');

        expect(await dry.problems()).toEqual(['20260302-0900-a, part paid ran, and the dry run before did not say that it would']);
        expect(await dry.problems({ rowsOnTheWay: true })).toEqual([]);
    });

    test('with a phase it is the dry run of that phase, which names the parts of that phase only', async () => {
        const target = await baseline();
        const plan: Plan = {
            ledgerPrefix: 'mig_', install: [], objects: [], extensions: [], findings: [], ha: { compatible: ['s1:before'] },
            snippets: [{ uid: '01JG0000000000000000000001', name: '20260302-0900-a', slug: 'a', parts: [NOTE, { ...MORE, phase: 'finish' }] }],
        };
        const phases = writeScript(plan);
        await target.send("insert into mig_meta (key, value) values ('phase', 'finished s1:before')");

        const dry = await dryRunBefore(target, phases, 'public', 'mig_', { phase: 'start' });

        expect(dry.wouldRun).toEqual(['20260302-0900-a, part note']);
    });
});


// M7.29-AC-18, M7.29-AC-19: PostgreSQL reads its own text of an expression back into another text, and from then on the text stays.
// M7.29-AC-20: what a catalog gives back depends on the session that asks. The build reads with the settings of the measurement.
describe('The model of a schema is read with fixed settings of the session', () => {
    const OPENED = "create table shop (id bigint primary key, opened date default date '2020-01-31', seen timestamptz default timestamptz '2026-01-01 00:00:00+00', "
        + "pause interval default interval '1 day', path text default 'C:\\new')";
    const ODD = ["set datestyle = 'German, DMY'", "set intervalstyle = 'iso_8601'", "set timezone = 'Asia/Tokyo'", 'set quote_all_identifiers = on', 'set search_path to public, extensions'];
    const defaultsOf = async (...before: string[]) => {
        const target = await database();
        await target.send(OPENED);
        for (const setting of before) {
            await target.send(setting);
        }
        const model = await readModel(target, 'public', 'mig_');
        return { target, defaults: Object.fromEntries(model.tables[0].columns.filter(column => column.default !== undefined).map(column => [column.name, column.default])) };
    };

    test('a date, a moment, an interval and a name read the same whatever the session was set to', async () => {
        const plain = await defaultsOf();
        const odd = await defaultsOf(...ODD);

        expect(plain.defaults).toEqual({ opened: "'2020-01-31'::date", seen: "'2026-01-01 00:00:00+00'::timestamp with time zone", pause: "'1 day'::interval", path: "'C:\\new'::text" });
        expect(odd.defaults).toEqual(plain.defaults);
    });

    test('the session has its own settings again afterwards', async () => {
        const { target } = await defaultsOf(...ODD);

        expect(await target.query("select current_setting('datestyle') as date, current_setting('intervalstyle') as interval, current_setting('timezone') as zone, current_setting('quote_all_identifiers') as quotes, current_setting('search_path') as path"))
            .toEqual([{ date: 'German, DMY', interval: 'iso_8601', zone: 'Asia/Tokyo', quotes: 'on', path: '"public", "extensions"' }]);
    });

    test('the settings are one list in the code, the one of the measurement', () => {
        expect(READ_SETTINGS).toEqual({ datestyle: 'ISO, MDY', intervalstyle: 'postgres', timezone: 'UTC', standard_conforming_strings: 'on', quote_all_identifiers: 'off' });
    });
});

describe('The model of a schema has an expression in the form in which its text stays', () => {
    const PLACES = "create table shelf (id bigint primary key, place varchar(10) not null, stars integer default (1 + 1), constraint ck_place check (place in ('HALL', 'CELLAR')))";
    const INDEX = "create index ix_hall on shelf (id) where place in ('HALL', 'CELLAR')";
    /** The same table as a database has it that was loaded from a dump: the texts are those that pg_dump writes. */
    const LOADED = ["create table shelf (id bigint primary key, place varchar(10) not null, stars integer default (1 + 1), "
        + "constraint ck_place check (((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))))",
    "create index ix_hall on shelf (id) where ((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))"];
    const STAYS = "((place)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text]))";
    const shelfOf = async (...statements: string[]) => {
        const target = await database();
        await target.send(statements.join(';\n'));
        return (await readModel(target, 'public', 'mig_')).tables[0];
    };

    test('a check with a list of values reads the same after an install and after a load, in the form of the load', async () => {
        const installed = await shelfOf(PLACES);
        const loaded = await shelfOf(LOADED[0]);

        expect(installed.checks).toEqual([{ name: 'ck_place', expression: STAYS, columns: ['place'], definition: 'CHECK (…)' }]);
        expect(loaded.checks).toEqual(installed.checks);
    });

    test('the condition of a partial index reads the same too, and a default that PostgreSQL does not change stays as it is', async () => {
        const installed = await shelfOf(PLACES, INDEX);
        const loaded = await shelfOf(...LOADED);

        expect(installed.indexes[0].condition).toBe(STAYS);
        expect(loaded.indexes).toEqual(installed.indexes);
        expect(installed.columns.find(column => column.name === 'stars')!.default).toBe('(1 + 1)');
    });

    // M7.29-AC-18: the description of a schema has every form, so that a database with either one agrees.
    test('the forms on the way are known by the form that stays, for the description of a schema: of a check, and of each column of an index', async () => {
        await shelfOf(PLACES, "create index ix_known on shelf ((place in ('HALL', 'CELLAR')) desc, id)");
        const FIRST = "((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))";

        const forms = formsOfWhatWasRead();

        expect(forms(STAYS)).toEqual([FIRST, STAYS]);
        expect(forms(`(${STAYS})`)).toEqual([`(${FIRST})`, `(${STAYS})`]);
        expect(forms('(1 + 1)')).toEqual(['(1 + 1)']);
        expect(forms('never read')).toEqual(['never read']);
    });

    // The same list of values in the two other places that hold an expression of a table.
    describe('a computed column and an index on an expression', () => {
        const LIST = "place in ('HALL', 'CELLAR')";
        const AS_LOADED = "((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))";
        const shelf = (expression: string) => `create table shelf (id bigint primary key, place varchar(10) not null, known boolean generated always as (${expression}) stored)`;
        const index = (expression: string) => `create index ix_known on shelf ((${expression}), id)`;

        test('a computed column reads the same after an install and after a load', async () => {
            const [installed, loaded] = [await shelfOf(shelf(LIST)), await shelfOf(shelf(AS_LOADED))];
            const generated = (table: typeof installed) => table.columns.find(column => column.name === 'known')!.generated;

            expect(generated(installed)).toBe(STAYS);
            expect(generated(loaded)).toBe(STAYS);
        });

        test('two computed columns of one table are both read so: what tries the first is gone before the second is tried', async () => {
            const table = await shelfOf(`create table shelf (id bigint primary key, place varchar(10) not null, known boolean generated always as (${LIST}) stored, `
                + `unknown boolean generated always as (not (${LIST})) stored)`);

            expect(table.columns.filter(column => column.generated !== undefined).map(column => column.generated)).toEqual([STAYS, `(NOT ${STAYS})`]);
        });

        test('an index on an expression reads the same too, with its other columns in their order', async () => {
            const [installed, loaded] = [await shelfOf(shelf(LIST), index(LIST)), await shelfOf(shelf(AS_LOADED), index(AS_LOADED))];

            expect(installed.indexes).toEqual([{ name: 'ix_known', unique: false, method: 'btree', columns: [`(${STAYS})`, 'id'], definition: 'USING btree (…)' }]);
            expect(loaded.indexes).toEqual(installed.indexes);
        });

        test('an index of plain columns and a computed column that PostgreSQL does not change are as they were', async () => {
            const table = await shelfOf('create table shelf (id bigint primary key, place varchar(10) not null, twice bigint generated always as (id * 2) stored)', 'create index ix_place on shelf (place desc, id)');

            expect(table.indexes[0].columns).toEqual(['place DESC', 'id']);
            expect(table.columns.find(column => column.name === 'twice')!.generated).toBe('(id * 2)');
        });
    });

    // Found by the tester on 1 January 2027: the first baseline of a project with such a view could never be proven.
    describe('a view with a list of values', () => {
        const SHELF = 'create table shelf (id bigint primary key, place varchar(10) not null)';
        const installed = (kind: string) => [SHELF, `create ${kind} v as select id from shelf where place in ('HALL', 'CELLAR')`];
        /** As a database has it that was loaded from a dump. */
        const loaded = (kind: string) => [SHELF,
            `create ${kind} v as select id from shelf where ((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))`];
        const modelOf = async (statements: string[]) => {
            const target = await database();
            await target.send(statements.join(';\n'));
            return readModel(target, 'public', 'mig_');
        };

        test('reads the same after an install and after a load, in the form of the load', async () => {
            const [a, b] = [await modelOf(installed('view')), await modelOf(loaded('view'))];

            expect(a.views[0].definition).toContain("ANY (ARRAY['HALL'::character varying::text, 'CELLAR'::character varying::text])");
            expect(b.views).toEqual(a.views);
        });

        test('a materialized view reads the same too', async () => {
            const [a, b] = [await modelOf(installed('materialized view')), await modelOf(loaded('materialized view'))];

            expect(a.materializedViews[0].definition).toContain("ANY (ARRAY['HALL'::character varying::text, 'CELLAR'::character varying::text])");
            expect(b.materializedViews.map(each => each.definition)).toEqual(a.materializedViews.map(each => each.definition));
        });

        test('reading leaves no view behind, and a view that PostgreSQL does not change keeps its text', async () => {
            const target = await database();
            await target.send([...installed('view'), 'create view plain as select id, place from shelf where id > 0'].join(';\n'));
            const before = (await target.query("select pg_get_viewdef('plain'::regclass, true) as text"))[0].text;

            const model = await readModel(target, 'public', 'mig_');

            expect(model.views.find(view => view.name === 'plain')!.definition).toBe(before);
            expect(await target.query("select c.relname from pg_class c where c.relname like 'migace%'")).toEqual([]);
        });
    });

    test('the check of a domain, which has no table to be tried on, is read in the form of a load by its text', async () => {
        const domainOf = async (check: string) => {
            const target = await database();
            await target.send(`create domain place as varchar(10) constraint ck_place check (${check})`);
            return (await readModel(target, 'public', 'mig_')).domains[0].checks[0].expression;
        };

        const installed = await domainOf("value in ('HALL', 'CELLAR')");

        expect(installed).toBe("((VALUE)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text]))");
        expect(await domainOf("((VALUE)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))")).toBe(installed);
    });

    test('reading changes nothing: no table is left behind, and the rows and the checks of the table are as they were', async () => {
        const target = await database();
        // Expressions that no test before this one has asked about: what is known of an expression is kept for the process.
        await target.send(`${PLACES.replace("'CELLAR'", "'ATTIC'")};\n${INDEX.replace("'CELLAR'", "'ROOF'")};\ninsert into shelf values (1, 'HALL', 5)`);
        const tables = () => target.query("select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema') order by 1, 2");
        const before = await tables();

        await readModel(target, 'public', 'mig_');
        await readModel(target, 'public', 'mig_');

        expect(await tables()).toEqual(before);
        expect(await target.query('select * from shelf')).toEqual([{ id: 1, place: 'HALL', stars: 5 }]);
    });

    test('an expression that the database refuses to read back keeps its text, and the expressions behind it are still read', async () => {
        const target = await database();
        await target.send("create table shelf (id bigint primary key, place varchar(10) not null, constraint ck_a check (id > (0 + 0)), constraint ck_place check (place in ('HALL', 'CELLAR')))");
        const refusing: Database = { ...target, query: (sql, parameters) => target.query(sql, parameters), close: () => target.close(),
            send: (sql, onNotice) => (sql.startsWith('alter table pg_temp.') && sql.includes('(id > (0 + 0))') ? Promise.reject(new Error('refused')) : target.send(sql, onNotice)) };

        const sent: string[] = [];
        const watched: Database = { ...refusing, send: (sql, onNotice) => (sent.push(sql), refusing.send(sql, onNotice)) };

        const { checks } = (await readModel(watched, 'public', 'mig_')).tables[0];

        expect(checks.map(check => check.expression)).toEqual(['(id > (0 + 0))', STAYS]);
        expect(sent.some(sql => sql.startsWith('alter table pg_temp.') && sql.includes('(id > (0 + 0))'))).toBe(true);
    });

});
