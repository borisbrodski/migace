import { describe, expect, test } from 'vitest';
import { writeScript } from '@openbrod/migace-postgresql';
import { compilePlan } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from './project-folder.js';

const planOf = async (snippets: Record<string, string[]>) => compilePlan(await loadProject(projectWith(snippets)));

const PART = ['parts:', '  - p:', '      do: alter table review add column stars integer'];

describe('The test rows of a snippet in the plan', () => {
    test('have their moment, table, fill, name, values and place', async () => {
        const plan = await planOf({
            '20260309-1400-review-table': [...PART,
                'testdata-before:', '  - table: customer', '    as: maria', '    fill: all', "    row: { name: 'Maria' }",
                'testdata:',
                '  - table: "Review"', '    fill: all', '    row:', '      stars: 2 + 3', "      review_text: 'it''s good'", '      book_id: any', '      customer_id: maria.id',
                '  - table: review', '    fill: required'],
        });

        expect(plan.snippets[0].testData).toEqual([
            { moment: 'before', table: 'customer', fill: 'all', name: 'maria', values: { name: { sql: "'Maria'" } }, file: '20260309-1400-review-table.migql.yaml', line: 7 },
            {
                moment: 'after', table: 'Review', fill: 'all',
                values: { stars: { sql: '2 + 3' }, review_text: { sql: "'it''s good'" }, book_id: { any: true }, customer_id: { row: 'maria', column: 'id' } },
                file: '20260309-1400-review-table.migql.yaml', line: 12,
            },
            { moment: 'after', table: 'review', fill: 'required', values: {}, file: '20260309-1400-review-table.migql.yaml', line: 19 },
        ]);
    });

    // M5.3-AC-05
    test('change neither the script nor a checksum', async () => {
        const without = await planOf({ '20260309-1400-review-table': PART });
        const withRows = await planOf({ '20260309-1400-review-table': [...PART, 'testdata:', '  - table: review', '    fill: all', '    row: { stars: 5 }'] });

        expect(withRows.snippets[0].parts.map(part => part.checksum)).toEqual(without.snippets[0].parts.map(part => part.checksum));
        expect(writeScript(withRows)).toBe(writeScript(without));
    });
});

// M5.3-AC-25
describe('The tables that a snippet writes', () => {
    test('are the tables of its data statements of MigQL and of its actions; a native data part may write any', async () => {
        const plan = await planOf({
            '20260302-0900-a': ['parts:',
                '  - a:', "      do: update orders set status = 'X'", '  - b:', '      do: delete from cart where id = 1',
                '  - c:', '      do: insert into book (id) values (1)', '  - d:', '      insert:', '        into: review', '        values:', '          id: 1',
                '  - e:', '      upsert:', '        into: order_status', '        key: id', '        rows:', '          - { id: 1 }',
                '  - f:', '      column-set-not-null: { table: customer, column: mail }',
                '  - g:', '      do: alter table customer add column note text'],
            '20260303-0900-b': ['parts:', '  - n:', '      native:', '        postgresql: update orders set status = trim(status)'],
            '20260304-0900-c': ['parts:', '  - n:', '      native:', '        postgresql: create index ix on orders (status)'],
        });

        expect(plan.snippets.map(snippet => snippet.writes)).toEqual([
            { tables: ['book', 'cart', 'customer', 'order_status', 'orders', 'review'], all: false },
            { tables: [], all: true },
            { tables: [], all: false },
        ]);
    });
});
