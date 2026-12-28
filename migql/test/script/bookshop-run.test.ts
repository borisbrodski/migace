import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule, parseSync } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { compare, differencesText, fingerprint } from '@openbrod/migace-core';
import { readModel, runOn, secondRun, statementsOfScript } from '@openbrod/migace-postgresql';
import { bookshopBaseline } from './proof-support.js';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, scriptOf } from './support.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));


beforeAll(() => loadModule());

// M4.1-AC-07, M4.1-AC-08, M4.1-AC-10
describe('The script of the bookshop', () => {
    test('is the committed expected file, the same every time, with LF line endings', async () => {
        const first = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const second = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });

        expect(second).toBe(first);
        expect(first).not.toContain('\r');
        expect(first.split('\n')[0]).toBe('-- @migace script format=3');
        await expect(first).toMatchFileSnapshot(path.join(HERE, 'bookshop-script.sql'));
    });

    // M7.21-AC-02
    test('every statement is accepted by PostgreSQL\'s own parser, and the control lines are those of psql and no others', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const statements = statementsOfScript(script);

        expect(statements.length).toBeGreaterThan(40);
        for (const statement of statements) {
            expect(parseSync(statement.sql).stmts, statement.sql).toHaveLength(1);
        }
        const controlLines = new Set(script.split('\n').filter(line => line.startsWith('\\')));
        expect([...controlLines].sort()).toEqual(['\\endif', '\\gset', '\\if :migace_guard', '\\set AUTOCOMMIT on', '\\set ON_ERROR_STOP on']);
        // A line of information is a comment for psql. Between two statements the script has these and no others.
        const information = new Set(script.split('\n').filter(line => line.startsWith('-- @migace ')).map(line => /^-- @migace ([a-z-]+)/.exec(line)?.[1]));
        expect([...information].sort()).toEqual(['finally', 'fingerprint', 'label', 'script', 'stored-fingerprint']);
    });
});

// M4.1-AC-18, M4.1-AC-19, M4.1-AC-24, M4.4-AC-13, M5.2-AC-31
describe('A run of the bookshop script', () => {
    test('runs every part once and in order on the baseline 1.0.0, and a second run has nothing to do', async () => {
        const database = await bookshopBaseline();
        const rows = (sql: string) => database.query(sql);
        const before = await readModel(database, 'public', 'mig_');
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });

        const firstRun = await runOn(database, script, 'public');

        expect(firstRun.failure).toBeUndefined();
        await expect(firstRun.notices.join('\n') + '\n').toMatchFileSnapshot(path.join(HERE, 'bookshop-first-run.txt'));
        // M4.4-AC-13
        const log = await rows("select concat_ws(' | ', event, snippet_name, part, step, message) as line from mig_log order by id");
        await expect(log.map(row => row.line).join('\n') + '\n').toMatchFileSnapshot(path.join(HERE, 'bookshop-first-run-log.txt'));
        const after = await readModel(database, 'public', 'mig_');
        await expect(differencesText(compare(before, after))).toMatchFileSnapshot(path.join(HERE, 'bookshop-changes.txt'));
        expect(await rows('select o.id, s.code as status, o.ship_by::text as ship_by from orders o join order_status s on s.id = o.status_id order by o.id')).toEqual([
            { id: 1, status: 'SHIPPED', ship_by: '2026-01-13' }, { id: 2, status: 'SHIPPED', ship_by: '2026-02-04' },
            { id: 3, status: 'UNKNOWN', ship_by: '2026-02-05' }, { id: 4, status: 'PAID', ship_by: '2026-02-06' },
        ]);
        expect(await rows('select loyalty_level, email from customer order by id')).toEqual([
            { loyalty_level: 'BRONZE', email: 'maria@example.org' }, { loyalty_level: 'BRONZE', email: null }, { loyalty_level: 'BRONZE', email: 'orders@harbour.example' },
        ]);

        const second = await secondRun(database, script, 'public', 'mig_');

        expect(second).toEqual({ steps: [], objects: [], failure: undefined });
        expect(fingerprint(await readModel(database, 'public', 'mig_'))).toBe(fingerprint(after));
        expect(await rows('select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }, { outcome: 'nothing to do' }]);
    });
});
