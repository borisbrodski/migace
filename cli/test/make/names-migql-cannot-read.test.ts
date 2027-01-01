import { describe, expect, test } from 'vitest';
import { namesMigqlCannotRead } from '../../src/make/names-migql-cannot-read.js';
import { column, ID, model, table } from './models.js';

// M7.41-AC-13: found by the tester on 1 January 2027. mig make wrote a snippet for a table with a double quote in its name and ended
// well; mig test then found up to thirty errors in the files, which led elsewhere.
describe('The names of a schema that MigQL cannot read', () => {
    test('are those with a double quote: of a table, a column, a constraint, an index, a sequence and a type, each with the sentence of MigQL', () => {
        const odd = table('a"b', [ID, column('c"d', 'text')], {
            primaryKey: { name: 'pk"', columns: ['id'] }, uniques: [{ name: 'uq"', columns: ['id'] }],
            foreignKeys: [{ name: 'fk"', columns: ['id'], target: 'a"b', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' }],
            checks: [{ name: 'ck"', expression: '(id > 0)' }], indexes: [{ name: 'ix"', unique: false, method: 'btree', columns: ['id'] }],
        });
        const schema = { ...model([odd]), sequences: [{ name: 's"q', type: 'bigint', start: '1', increment: '1', min: '1', max: '9', cache: '1', cycle: false }],
            enums: [{ name: 'e"n', labels: ['A'] }], domains: [{ name: 'd"m', type: 'text', nullable: true, checks: [] }] };

        expect(namesMigqlCannotRead(schema)).toEqual([
            'the table a"b', 'the column a"b.c"d', 'the constraint pk" of a"b', 'the constraint uq" of a"b', 'the constraint fk" of a"b', 'the constraint ck" of a"b', 'the index ix" of a"b',
            'the sequence s"q', 'the type e"n', 'the domain d"m',
        ].map(what => `${what} has a double quote in its name. A double quote inside a name is not supported. Choose a name without it.`));
    });

    test('are none in a schema whose names have every other sign', () => {
        expect(namesMigqlCannotRead(model([table('{shelf, #1}', [ID, column('a, b: [c]', 'text')])]))).toEqual([]);
    });
});
