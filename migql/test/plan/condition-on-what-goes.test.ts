import { describe, expect, test } from 'vitest';
import type { PlanPart, PlanSnippet, PlanStep } from '@openbrod/migace-core';
import { conditionOnWhatGoesText, conditionsOnWhatGoes } from '../../generators/postgresql/condition-on-what-goes.js';

const step = (sql: string, more: Partial<PlanStep> = {}): PlanStep => ({ sql, outsideTransaction: false, ...more });
const part = (name: string, steps: PlanStep[], when?: string): PlanPart =>
    ({ name, checksum: `v1:${name}`, verifyBefore: [], verifyAfter: [], steps, ...(when !== undefined ? { when: { sql: when, text: when } } : {}) });
const snippet = (name: string, parts: PlanPart[]): PlanSnippet => ({ uid: `uid-${name}`, name, slug: name.slice(14), parts, writes: { tables: [], all: false } });

const REPAIR = snippet('20260302-0900-repair', [part('repair', [step('update book set stock = 0 where stock < 0')], 'exists (select 1 from book where stock < 0)')]);
const DROP = snippet('20260309-0900-stock-goes', [part('drop', [step('alter table "public"."book" drop column "stock"', { columns: ['book.stock'] })])]);
const all = () => true;

// M7.35-AC-06
describe('A condition of a released part that asks for something which a later part takes away', () => {
    test('is found with the column and with the snippet and the part that drop it', () => {
        expect(conditionsOnWhatGoes([REPAIR, DROP], all)).toEqual([
            { uid: 'uid-20260302-0900-repair', part: 'repair', what: 'the column book.stock', by: '20260309-0900-stock-goes, part drop' },
        ]);
    });

    test('is found for a table that goes, and for a later part of the same snippet', () => {
        const tidy = part('tidy', [step('delete from complaint')], 'exists (select 1 from "complaint")');
        const gone = part('gone', [step('drop table complaint', { tables: ['complaint'] })]);

        expect(conditionsOnWhatGoes([snippet('20260302-0900-complaint', [tidy, gone])], all)).toEqual([
            { uid: 'uid-20260302-0900-complaint', part: 'tidy', what: 'the table complaint', by: '20260302-0900-complaint, part gone' },
        ]);
    });

    test('is none for a part before the one with the condition, for a column that only gets another type, for another table or column, and for a snippet that no release has', () => {
        const retyped = snippet('20260309-0900-stock-wider', [part('wider', [step('alter table book alter column stock type bigint', { columns: ['book.stock'] })])]);
        const other = snippet('20260309-0900-other', [part('drop', [step('alter table customer drop column stock', { columns: ['customer.stock'] }), step('alter table book drop column note', { columns: ['book.note'] })])]);

        expect(conditionsOnWhatGoes([DROP, REPAIR], all)).toEqual([]);
        expect(conditionsOnWhatGoes([REPAIR, retyped, other], all)).toEqual([]);
        expect(conditionsOnWhatGoes([REPAIR, DROP], uid => uid !== REPAIR.uid)).toEqual([]);
    });

    test('is none for a condition that names the column in a text only, as a question about the schema does', () => {
        const asked = snippet('20260302-0900-asked', [part('copy', [step('update book set note = stock')], "pg_temp.migace_column_exists('book', 'stock')")]);

        expect(conditionsOnWhatGoes([asked, DROP], all)).toEqual([]);
    });

    test('is said at the build with what goes, by which part, and what a script does then', () => {
        expect(conditionOnWhatGoesText(conditionsOnWhatGoes([REPAIR, DROP], all)[0])).toBe('the condition of this part asks for the column book.stock, which 20260309-0900-stock-goes, part drop takes away. '
            + 'Where that part has run, the condition cannot be asked again: a script leaves the part out there if an earlier script left it out, and says so in one line. '
            + 'A database that has never decided this part and lacks the column book.stock gets the error of PostgreSQL.');
    });

    test('is found for a name that needs quotes, by the name as it is', () => {
        const noted = part('tidy', [step('delete from "Order Note"')], 'exists (select 1 from "Order Note" where "Is Old" = 1)');
        const gone = snippet('20260309-0900-goes', [part('gone', [step('alter table "Order Note" drop column "Is Old"', { columns: ['Order Note.Is Old'] })])]);

        expect(conditionsOnWhatGoes([snippet('20260302-0900-note', [noted]), gone], all).map(each => each.what)).toEqual(['the column Order Note.Is Old']);
    });

    test('names the first part that takes it away, once', () => {
        const again = snippet('20260316-0900-again', [part('drop-table', [step('drop table book', { tables: ['book'] })])]);

        expect(conditionsOnWhatGoes([REPAIR, DROP, again], all).map(each => each.by)).toEqual(['20260309-0900-stock-goes, part drop']);
    });
});
