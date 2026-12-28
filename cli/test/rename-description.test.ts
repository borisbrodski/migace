import { describe, expect, test } from 'vitest';
import { descriptionFor } from '../src/rename-description.js';
import { column, ID, table } from './make/models.js';

const RENAME = { table: 'customer', from: 'mail', to: 'email' };
const CUSTOMER = table('customer', [ID, column('name', 'character varying', '100'), column('mail', 'character varying', '255', { nullable: false })], {
    primaryKey: { name: 'customer_pkey', columns: ['id'] },
    uniques: [{ name: 'uq_customer_mail', columns: ['mail'] }, { name: 'uq_customer_name', columns: ['name'] }],
    checks: [{ name: 'ck_customer_mail', expression: '(mail IS NOT NULL)' }],
    indexes: [{ name: 'ix_customer_mail', unique: false, method: 'btree', columns: ['mail', 'name'] }, { name: 'ix_customer_name', unique: false, method: 'btree', columns: ['name'] }],
});

// M7.21-AC-12
describe('What a rename without a description would lose of its column, by the model of the table before the part', () => {
    test('is nothing for a column that has only its type and its rules: the rename builds those from the database', async () => {
        expect(await descriptionFor({ ...CUSTOMER, uniques: [], checks: [], indexes: [CUSTOMER.indexes[1]] }, RENAME)).toBeUndefined();
        expect(await descriptionFor(CUSTOMER, { ...RENAME, from: 'post' })).toBeUndefined();
    });

    test('names every index and constraint that has the column, in a message that says what to write', async () => {
        const found = await descriptionFor(CUSTOMER, RENAME);

        expect(found!.message).toBe('column-rename customer.mail to email: the column has the index ix_customer_mail, the unique constraint uq_customer_mail and the check constraint ck_customer_mail, '
            + 'and the part does not say what the new column has. In a rolling upgrade the rename builds the column a second time, with what the part says under "new-column" and nothing else: '
            + 'these would be gone after the phase finish. Add "new-column" to the part, with a statement for the column and for each of them.');
        expect((await descriptionFor({ ...CUSTOMER, uniques: [], checks: [] }, RENAME))!.message).toContain('the column has the index ix_customer_mail, and the part does not say');
    });

    test('has the list that the part lacks: what the column has, with its new name, as mig make writes it', async () => {
        expect((await descriptionFor(CUSTOMER, RENAME))!.newColumn).toEqual([
            'alter table customer add column email varchar(255) not null',
            'create index ix_customer_mail on customer (email, name)',
            'alter table customer add constraint uq_customer_mail unique (email)',
            'alter table customer add constraint ck_customer_mail check (email IS NOT NULL)',
        ]);
    });
});
