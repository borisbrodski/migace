import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import type { SchemaModel, Table } from '@openbrod/migace-core';
import { cannotMakeText, laterChecks, refusedRowsText } from '../src/checks-of-the-phase-finish.js';

// The checks are read with PostgreSQL's parser, which a command loads before it compiles.
beforeAll(() => loadModule());

const column = (name: string, type = 'integer') => ({ name, type, nullable: true });
const table = (name: string, columns: string[], checks: Table['checks'] = []): Table =>
    ({ name, columns: columns.map(each => column(each)), uniques: [], foreignKeys: [], checks, indexes: [], triggers: [] });
const model = (...tables: Table[]): SchemaModel => ({ tables, sequences: [], enums: [], domains: [], views: [], materializedViews: [], routines: [] } as unknown as SchemaModel);
const GOLD = { name: 'ck_level', expression: "(level = ANY (ARRAY['BRONZE', 'GOLD']))" };
const PREMIUM = { name: 'ck_level', expression: "(level = ANY (ARRAY['BRONZE', 'PREMIUM']))" };

// M7.39-AC-10
describe('The checks that come in the phase finish, on a column that the older release writes', () => {
    test('are those of schema/ that the database does not have behind the phase start, each with what the older release may write and the check refuses', () => {
        const kept = model(table('customer', ['id', 'level'], [GOLD]), table('book', ['id', 'stock']));
        // The phase start took the old check away; the new ones come in finish.
        const started = model(table('customer', ['id', 'level']), table('book', ['id', 'stock']));
        const expected = model(table('customer', ['id', 'level'], [PREMIUM]), table('book', ['id', 'stock'], [{ name: 'ck_stock', expression: '(stock >= 0)' }]));

        expect(laterChecks(kept, started, expected)).toEqual([
            { table: 'customer', name: 'ck_level', column: 'level', values: ["'GOLD'"] },
            { table: 'book', name: 'ck_stock', column: 'stock', values: ['-1'] },
        ]);
    });

    test('are none that the database has already, under its name or with its words, none of a new table or a new column, and none over two columns', () => {
        const kept = model(table('customer', ['id', 'level'], [GOLD]));
        const expected = model(table('customer', ['id', 'level', 'points'], [GOLD, { name: 'ck_points', expression: '(points >= 0)' }, { name: 'ck_both', expression: '(id > level)' }]),
            table('shipment', ['id'], [{ name: 'ck_id', expression: '(id > 0)' }]));

        expect(laterChecks(kept, model(table('customer', ['id', 'level'], [GOLD])), expected)).toEqual([]);
        expect(laterChecks(kept, model(table('customer', ['id', 'level'], [{ ...GOLD, name: 'another_name' }])), expected)).toEqual([]);
    });

    test('say nothing of values where the checks do not tell which ones the older release writes: the walk notes that', () => {
        const found = laterChecks(model(table('customer', ['id', 'level'])), model(table('customer', ['id', 'level'])), model(table('customer', ['id', 'level'], [PREMIUM])));

        expect(found).toEqual([{ table: 'customer', name: 'ck_level', column: 'level' }]);
        expect(cannotMakeText(found[0], '1.2.1')).toBe('note: the check customer.ck_level comes in the phase finish. Rows that an application of the release 1.2.1 writes until then have to pass it: '
            + 'the proof could not make a value of level that the release allows and the check refuses, so it has not tried one.');
    });
});

describe('A phase finish that stops at a check for which the proof wrote rows as the older version', () => {
    const written = [{ table: 'customer', name: 'ck_level', column: 'level', values: ["'GOLD'"], value: "'GOLD'" }];

    test('says which rows it wrote, why they are there at an installation, and the way: convert once more in finish, before the check', () => {
        expect(refusedRowsText({ statement: 'alter table customer validate constraint ck_level', message: 'check constraint "ck_level" of relation "customer" is violated by some row' }, written, '1.2.1')).toEqual([
            "  The proof wrote a row into customer between the phases, as an application of the release 1.2.1 writes them: level = 'GOLD'.",
            '  The release 1.2.1 allows that, and the check ck_level refuses it. Such rows are there at an installation when the phase finish begins.',
            '  Convert them once more in the phase finish, in a part before the one that adds the check.',
        ]);
    });

    test('says nothing for a failure that is about something else', () => {
        expect(refusedRowsText({ statement: 'alter table book drop column stock', message: 'column "stock" does not exist' }, written, '1.2.1')).toEqual([]);
    });
});
