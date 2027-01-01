import { ADMINISTRATOR_TEXTS } from '@openbrod/migace-migql';
import { describe, expect, test } from 'vitest';
import type { Change } from '../../src/make/changes.js';
import { NAMING_SYSTEM, namedSnippets, namingQuestion } from '../../src/make/llm-names.js';
import { partsOf, type Questions } from '../../src/make/parts.js';
import { column, CUSTOMER, ID, model, table } from './models.js';

const ANSWERED: Questions = {
    valueForRows: async () => "'SECRET-VALUE'",
    isRename: async () => true,
    confirmRemoval: async () => true,
    conversion: async () => 'secret_conversion(mail)',
    valueForCheck: async () => undefined,
};
const NOBODY: Questions = { valueForRows: async () => undefined, isRename: async () => undefined, confirmRemoval: async () => undefined, conversion: async () => undefined, valueForCheck: async () => undefined };

const STATUS = table('order_status', [ID, column('code', 'character varying', '20', { nullable: false })], { primaryKey: { name: 'order_status_pkey', columns: ['id'] } });
const SCHEMA = model([STATUS, CUSTOMER]);
/** The changes of the bookshop without the snippet order-status. */
const ORDER_STATUS: Change[] = [
    { kind: 'create-table', table: STATUS },
    { kind: 'add-column', table: 'orders', column: column('status_id', 'bigint', undefined, { nullable: false }) },
    { kind: 'add-foreign-key', table: 'orders', foreignKey: { name: 'fk_orders_status', columns: ['status_id'], target: 'order_status', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' } },
];

const question = async (changes: Change[], questions = ANSWERED, options = {}) => namingQuestion(await partsOf(changes, questions, SCHEMA), { taken: ['customer-loyalty', 'review-table'], ...options });

// M6.2-AC-03
describe('The system text of the question', () => {
    test('says for whom the descriptions are and how they are written', () => {
        expect(NAMING_SYSTEM).toContain('administrators who run the migration script on a production database');
        expect(NAMING_SYSTEM).toContain('They did not write the change.');
        expect(NAMING_SYSTEM).toContain('what the part changes, which lock it takes and for how long, whether data is at risk, and what to look at when it fails');
        expect(NAMING_SYSTEM).toContain('Plain sentences, no marketing, nothing that the facts do not say, at most three sentences for a part.');
        expect(NAMING_SYSTEM).toContain('Name the tables, columns and constraints in every description.');
        expect(NAMING_SYSTEM).toContain('Parts that belong to one change of the application go into one snippet');
    });
});

// M6.2-AC-02, M6.2-AC-05
describe('The question', () => {
    test('has the facts of every part, in the order in which they run, and asks for one JSON object', async () => {
        expect(await question(ORDER_STATUS)).toBe([
            'The parts of a migration, in the order in which they run. Group them into snippets, name the snippets and the parts, and describe them.',
            '',
            'p1: create table',
            '  table: order_status',
            '  objects: order_status',
            '  comes after: none',
            `  what PostgreSQL does: ${ADMINISTRATOR_TEXTS['create-table']}`,
            'p2: add column',
            '  table: orders',
            '  objects: orders, status_id',
            '  comes after: none',
            `  what PostgreSQL does: ${ADMINISTRATOR_TEXTS['alter-table-add-column']}`,
            'p3: fill',
            '  table: orders',
            '  objects: orders, status_id',
            '  comes after: p2',
            `  what PostgreSQL does: ${ADMINISTRATOR_TEXTS.update}`,
            'p4: set not null',
            '  table: orders',
            '  objects: orders, status_id',
            '  comes after: p3',
            `  what PostgreSQL does: ${ADMINISTRATOR_TEXTS['column-set-not-null']}`,
            'p5: add foreign key',
            '  table: orders',
            '  objects: orders, fk_orders_status, order_status',
            '  comes after: p1, p2',
            `  what PostgreSQL does: ${ADMINISTRATOR_TEXTS['constraint-add-foreign-key']}`,
            '',
            'Names that snippets have already: customer-loyalty, review-table.',
            '',
            'Answer with one JSON object and nothing else:',
            '{"snippets": [{"name": "<snippet name>", "doc": "<one line on what the snippet changes>", "parts": [{"id": "p1", "name": "<part name>", "doc": "<the description of the part>"}]}]}',
            'Every part id appears exactly once. A name is a slug: lower-case letters and digits, words separated by single dashes. The name of a part begins with a letter. ' +
                'Two snippets, or two parts of one snippet, never have the same name.',
        ].join('\n'));
    });

    test('is the same for the same changes, byte for byte, and has a todo part like any other', async () => {
        expect(await question(ORDER_STATUS, NOBODY)).toBe(await question(ORDER_STATUS, NOBODY));
        expect(await question(ORDER_STATUS, NOBODY)).toBe(await question(ORDER_STATUS, ANSWERED));
    });

    // M6.3-AC-08
    test('starts with the context of the schema when there is one', async () => {
        const text = await question(ORDER_STATUS, NOBODY, { context: 'The schema of the database:\n\nTable orders' });

        expect(text.startsWith('The schema of the database:\n\nTable orders\n\nThe parts of a migration')).toBe(true);
    });
});

// M6.2-AC-04
describe('The question holds no value', () => {
    test('no value of the author, no expression, no default, no check, no type conversion', async () => {
        const changes: Change[] = [
            ...ORDER_STATUS,
            { kind: 'add-column', table: 'customer', column: column('level', 'character varying', '10', { default: "'SECRET-DEFAULT'::character varying" }) },
            { kind: 'set-default', table: 'customer', column: 'name', default: "'SECRET-DEFAULT-2'::character varying" },
            { kind: 'add-check', table: 'customer', check: { name: 'ck_secret', expression: '(length((name)::text) > 4711)' } },
            { kind: 'change-type', table: 'customer', column: 'mail', from: CUSTOMER.columns[2], to: column('mail', 'integer'), wider: false },
            { kind: 'set-comment', table: 'customer', column: 'mail', comment: 'SECRET-COMMENT' },
            { kind: 'create-enum', enum: { name: 'secret_state', labels: ['SECRET-LABEL'] } },
        ];
        const text = await question(changes);

        for (const secret of ['SECRET-VALUE', 'SECRET-DEFAULT', '4711', 'secret_conversion', 'SECRET-COMMENT', 'SECRET-LABEL', 'BRONZE', "'"]) {
            expect(text).not.toContain(secret);
        }
    });
});

// M6.2-AC-06
describe('The question for one snippet', () => {
    test('asks for one snippet, and says its name when the author gave one', async () => {
        expect(await question(ORDER_STATUS, ANSWERED, { single: true })).toContain('\nPut all parts into one snippet.\n');
        expect(await question(ORDER_STATUS, ANSWERED, { name: 'order-status' })).toContain('\nPut all parts into one snippet. Its name is order-status.\n');
    });
});

/** An answer that names the parts of ORDER_STATUS, with changes to it. */
function answer(change: (snippets: Array<{ name: string, doc: string, parts: Array<{ id: string, name: string, doc: string }> }>) => void = () => undefined): string {
    const snippets = [
        { name: 'order-status-table', doc: 'Adds the table of order states', parts: [{ id: 'p1', name: 'create-status-table', doc: 'Creates the empty table order_status.' }] },
        { name: 'orders-status', doc: 'Every order gets a state', parts: [
            { id: 'p2', name: 'add-status-id', doc: 'Adds status_id, empty.' },
            { id: 'p3', name: 'fill-status-id', doc: 'Fills status_id.' },
            { id: 'p4', name: 'status-mandatory', doc: 'Makes status_id mandatory.' },
            { id: 'p5', name: 'status-fk', doc: 'Links every order to its state.' },
        ] },
    ];
    change(snippets);
    return `Here you are:\n\`\`\`json\n${JSON.stringify({ snippets }, undefined, 2)}\n\`\`\`\n`;
}

const named = async (text: string, options = {}) => namedSnippets(text, await partsOf(ORDER_STATUS, ANSWERED, SCHEMA), { taken: ['customer-loyalty'], ...options });

// M6.2-AC-07, M6.2-AC-11, choice 2
describe('A right answer', () => {
    test('is read from a fenced block; the parts keep their statements and their order, and get the names and docs of the answer', async () => {
        const parts = await partsOf(ORDER_STATUS, ANSWERED, SCHEMA);
        const result = await named(answer());

        expect(result).toMatchObject({ warnings: [] });
        if (!('snippets' in result)) throw new Error(result.wrong);
        expect(result.snippets.map(snippet => [snippet.name, snippet.doc, snippet.parts.map(part => [part.name, part.doc])])).toEqual([
            ['order-status-table', 'Adds the table of order states', [['create-status-table', 'Creates the empty table order_status.']]],
            ['orders-status', 'Every order gets a state', [['add-status-id', 'Adds status_id, empty.'], ['fill-status-id', 'Fills status_id.'],
                ['status-mandatory', 'Makes status_id mandatory.'], ['status-fk', 'Links every order to its state.']]],
        ]);
        const withoutNames = (list: typeof parts) => list.map(part => Object.fromEntries(Object.entries(part).filter(([key]) => key !== 'name' && key !== 'doc')));
        expect(withoutNames(result.snippets.flatMap(snippet => snippet.parts))).toEqual(withoutNames(parts));
    });

    test('in another order of snippets and parts is ordered by what the parts need', async () => {
        const result = await named(answer(snippets => {
            snippets.reverse();
            snippets[0].parts.reverse();
        }));

        if (!('snippets' in result)) throw new Error(result.wrong);
        expect(result.snippets.map(snippet => [snippet.name, snippet.parts.map(part => part.name)])).toEqual([
            ['order-status-table', ['create-status-table']],
            ['orders-status', ['add-status-id', 'fill-status-id', 'status-mandatory', 'status-fk']],
        ]);
    });

    test('with a given name keeps that name', async () => {
        const result = await named(answer(snippets => {
            snippets[0].parts.push(...snippets[1].parts);
            snippets.pop();
        }), { name: 'order-status' });

        if (!('snippets' in result)) throw new Error(result.wrong);
        expect(result.snippets.map(snippet => snippet.name)).toEqual(['order-status']);
    });
});

// M6.2-AC-08
describe('The doc of a part', () => {
    test('that is empty or longer than 600 characters is replaced by the description of MIG-Ace, with a warning', async () => {
        const parts = await partsOf(ORDER_STATUS, ANSWERED, SCHEMA);
        const result = await named(answer(snippets => {
            snippets[0].parts[0].doc = ' ';
            snippets[1].parts[0].doc = 'x'.repeat(601);
        }));

        if (!('snippets' in result)) throw new Error(result.wrong);
        expect(result.snippets[0].parts[0].doc).toBe(parts[0].doc);
        expect(result.snippets[1].parts[0].doc).toBe(parts[1].doc);
        expect(result.warnings).toEqual([
            'the LLM gave part create-status-table an empty description; the one of MIG-Ace is used',
            'the LLM gave part add-status-id a description of 601 characters, more than 600; the one of MIG-Ace is used',
        ]);
    });
});

// M6.2-AC-09
describe('A wrong answer', () => {
    test.each([
        ['no JSON object', () => 'I cannot help with that.', 'the answer has no JSON object'],
        ['no list of snippets', () => '{"names": []}', 'the answer has no list of snippets'],
        ['a missing part', () => answer(snippets => { snippets[1].parts.pop(); }), 'the part p5 is in no snippet'],
        ['a part twice', () => answer(snippets => { snippets[0].parts.push({ ...snippets[1].parts[0], name: 'again' }); }), 'the part p2 is in more than one place'],
        ['an unknown part', () => answer(snippets => { snippets[0].parts.push({ id: 'p9', name: 'ghost', doc: 'x' }); }), 'there is no part p9'],
        ['a snippet name that is no slug', () => answer(snippets => { snippets[0].name = 'Order Status'; }), 'the snippet name "Order Status" is not a slug'],
        ['a part name that is no slug', () => answer(snippets => { snippets[0].parts[0].name = 'create_table'; }), 'the part name "create_table" is not a slug that begins with a letter'],
        ['a part name that begins with a digit', () => answer(snippets => { snippets[0].parts[0].name = '2fa-token'; }), 'the part name "2fa-token" is not a slug that begins with a letter'],
        ['two snippets of one name', () => answer(snippets => { snippets[1].name = 'order-status-table'; }), 'two snippets are named order-status-table'],
        ['two parts of one name in a snippet', () => answer(snippets => { snippets[1].parts[1].name = 'add-status-id'; }), 'two parts of the snippet orders-status are named add-status-id'],
        ['the name of a snippet that exists', () => answer(snippets => { snippets[0].name = 'customer-loyalty'; }), 'a snippet is named customer-loyalty already'],
        ['an empty doc of a snippet', () => answer(snippets => { snippets[1].doc = ''; }), 'the snippet orders-status has no doc'],
        ['snippets that need each other', () => answer(snippets => { snippets[0].parts.push(snippets[1].parts.splice(1, 1)[0]); }),
            'the snippets order-status-table and orders-status need each other'],
    ])('%s', async (_, text, wrong) => {
        expect(await named(text())).toEqual({ wrong });
    });

    test('three snippets that need each other in a circle', async () => {
        const circle = JSON.stringify({ snippets: [
            { name: 'a', doc: 'A', parts: [{ id: 'p1', name: 'p1', doc: 'x' }, { id: 'p4', name: 'p4', doc: 'x' }] },
            { name: 'b', doc: 'B', parts: [{ id: 'p2', name: 'p2', doc: 'x' }, { id: 'p5', name: 'p5', doc: 'x' }] },
            { name: 'c', doc: 'C', parts: [{ id: 'p3', name: 'p3', doc: 'x' }] },
        ] });

        expect(await named(circle)).toEqual({ wrong: 'the snippets a, b, c need each other' });
    });

    test('of another shape than asked: every missing piece is named by the first check that it fails', async () => {
        expect(await named('{"snippets": ["order-status"]}')).toEqual({ wrong: 'the part p1 is in no snippet' });
        expect(await named('{"snippets": [{"name": "a", "doc": "d", "parts": "p1"}]}')).toEqual({ wrong: 'the part p1 is in no snippet' });
        expect(await named('{"snippets": [{"name": "a", "doc": "d", "parts": ["p1", null, {"id": 7}]}]}')).toEqual({ wrong: 'there is no part ' });
        expect(await named(answer(snippets => { (snippets[0] as { name: unknown }).name = 7; }))).toEqual({ wrong: 'the snippet name "" is not a slug' });
        expect(await named(answer(snippets => { (snippets[0] as { doc: unknown }).doc = ['Adds']; }))).toEqual({ wrong: 'the snippet order-status-table has no doc' });
    });

    test('for one snippet: more than one', async () => {
        expect(await named(answer(), { single: true })).toEqual({ wrong: 'the answer has 2 snippets; one was asked for' });
    });

    test('for one snippet without a name of the author: the name of the answer is checked as any other', async () => {
        const one = (name: string) => answer(snippets => {
            snippets[0].parts.push(...snippets[1].parts);
            snippets.pop();
            snippets[0].name = name;
        });

        expect(await named(one('Order Status'), { single: true })).toEqual({ wrong: 'the snippet name "Order Status" is not a slug' });
        expect(await named(one('customer-loyalty'), { single: true })).toEqual({ wrong: 'a snippet is named customer-loyalty already' });
        expect(await named(one('order-status'), { single: true })).toMatchObject({ snippets: [{ name: 'order-status' }] });
    });
});
