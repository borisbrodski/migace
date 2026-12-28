import { describe, expect, test } from 'vitest';
import { createMigql, error, lines } from '../support.js';

const { parseMarked, clear } = createMigql();

const NAME = 'migration: 20260302-0900-x';
const RENAME = 'column-rename: { table: customer, from: mail, to: email }';
const ADD = '  - alter table customer add column email varchar(255) not null default \'\' check (email <> \'-\')';

function part(...body: string[]): string {
    return lines(NAME, 'parts:', '  - p:', ...body.map(line => '      ' + line));
}

const FIRST = 'The first statement under "new-column" adds the new column of the rename: "alter table customer add column email <type>", with its mandatory rule, its default and its check where it has them.';
const OTHER = 'Under "new-column", every statement after the first is an index or a constraint of the table customer that names the column email: '
    + '"create index", "create unique index", "alter table customer add constraint … unique (…)" or "… check (…)". This one is not.';

// M7.21-AC-09
describe('Validation: new-column, the description of the new column of a rename', () => {
    test('the column with its rules, and every kind of index and constraint that MigQL writes, is accepted', async () => {
        const parsed = await parseMarked(part(RENAME, 'new-column:', ADD,
            '  - create index ix_customer_email on customer (email)',
            '  - create unique index ux_customer_email_name on customer (name, email)',
            '  - alter table customer add constraint uq_customer_email unique (email)',
            '  - alter table customer add constraint ck_customer_email check (email like \'%@%\')',
            '  - postgresql: create index ix_customer_email_lower on customer (lower(email)) where email is not null'));

        expect(parsed).toHaveNoIssues();
    });

    test('a part without column-rename has no new column to describe', async () => {
        const parsed = await parseMarked(part('do: alter table customer add column email varchar(255)', '<<{|new-column:|}>>', ADD));

        expect(parsed).toHaveDocumentIssues([error('"new-column" says what the new column of a "column-rename" has. The part "p" has no "column-rename".', 0)]);
    });

    test.each([
        ['create index ix_customer_email on customer (email)'],
        ['alter table customer add column mail varchar(255)'],
        ['alter table book add column email varchar(255)'],
        ['alter table customer add constraint uq_customer_email unique (email)'],
    ])('the first statement adds the new column of the rename, and "%s" does not', async first => {
        const parsed = await parseMarked(part(RENAME, 'new-column:', `  - <<{|${first}|}>>`));

        expect(parsed).toHaveDocumentIssues([error(FIRST, 0)]);
    });

    test('SQL of a database in the first place is an error too: the column is written in MigQL', async () => {
        const parsed = await parseMarked(part(RENAME, 'new-column:', '  - <<{|postgresql: alter table customer add column email citext|}>>'));

        expect(parsed).toHaveDocumentIssues([error(FIRST, 0)]);
    });

    test.each([
        ['alter table customer add column phone varchar(40)'],
        ['create index ix_customer_name on customer (name)'],
        ['create index ix_book_email on book (email)'],
        ['alter table customer add constraint uq_customer_name unique (name)'],
        ['alter table book add constraint uq_book_email unique (email)'],
        ['alter table customer add constraint ck_customer_name check (name <> \'\')'],
        ['alter table customer drop column note'],
        ['update customer set email = mail'],
        ['drop index ix_customer_mail'],
    ])('a statement after the first is an index or a constraint of the table that names the new column, and "%s" is none', async other => {
        const parsed = await parseMarked(part(RENAME, 'new-column:', ADD, `  - <<{|${other}|}>>`));

        expect(parsed).toHaveDocumentIssues([error(OTHER, 0)]);
    });

    test('a foreign key is not described: the rename gives the new column the foreign keys of the old one', async () => {
        const text = 'A foreign key is not written under "new-column": the rename gives the new column the foreign keys of the old one itself. Remove it.';

        expect(await parseMarked(part(RENAME, 'new-column:', '  - <<{|alter table customer add column email varchar(255) references account (mail)|}>>')))
            .toHaveDocumentIssues([error(text, 0)]);
        await clear();
        expect(await parseMarked(part(RENAME, 'new-column:', ADD, '  - <<{|alter table customer add constraint fk_customer_email foreign key (email) references account (mail)|}>>')))
            .toHaveDocumentIssues([error(text, 0)]);
    });

    test('a primary key is not described: a rolling upgrade does not rename a column of the primary key', async () => {
        const text = 'A primary key is not written under "new-column": a rolling upgrade cannot rename a column of the primary key by way of a second column.';

        expect(await parseMarked(part(RENAME, 'new-column:', '  - <<{|alter table customer add column email varchar(255) primary key|}>>')))
            .toHaveDocumentIssues([error(text, 0)]);
        await clear();
        expect(await parseMarked(part(RENAME, 'new-column:', ADD, '  - <<{|alter table customer add constraint pk_customer primary key (email)|}>>')))
            .toHaveDocumentIssues([error(text, 0)]);
    });

    test('a check constraint of the list has a name: the names between the two phases follow from it', async () => {
        const parsed = await parseMarked(part(RENAME, 'new-column:', ADD, "  - <<{|alter table customer add check (email like '%@%')|}>>"));

        expect(parsed).toHaveDocumentIssues([error('A check constraint under "new-column" has a name: "alter table customer add constraint <name> check (…)".', 0)]);
    });

    test('new-column appears once in a part', async () => {
        const parsed = await parseMarked(part(RENAME, 'new-column:', ADD, '<<{|new-column|}>>:', ADD));

        expect(parsed).toHaveDocumentIssues([error('The key "new-column" appears twice. Keep one of them.', 0)]);
    });
});
