import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { newColumnOf } from '../../generators/postgresql/new-column.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql, lines } from '../support.js';

beforeAll(() => loadModule());

const { parse } = createMigql();

/** What the generator reads from the description of a rename of shop_book.title to name. */
async function described(...items: string[]) {
    const parsed = await parse(lines('migration: 20260302-0900-x', 'parts:', '  - p:', '      column-rename: { table: shop_book, from: title, to: name }',
        ...(items.length > 0 ? ['      new-column:', ...items.map(item => `        - ${item}`)] : [])));
    return newColumnOf(partsOf(parsed.parseResult.value)[0], 'shop_book', 'name');
}
const objectsOf = async (...items: string[]) => (await described('alter table shop_book add column name text', ...items))!.objects;

// M7.21-AC-09, M7.21-AC-11
describe('The description of the new column of a rename, as the generator reads it', () => {
    test('is nothing for a rename without "new-column"', async () => {
        expect(await described()).toBeUndefined();
    });

    test('has the type, the mandatory rule and the default of the line that adds the column', async () => {
        expect(await described("alter table shop_book add column name varchar(200) not null default 'none'")).toEqual({ type: 'varchar(200)', notNull: true, default: "'none'", objects: [] });
        expect(await described('alter table shop_book add column name numeric(10, 2)')).toEqual({ type: 'numeric(10, 2)', notNull: false, objects: [] });
    });

    test('has the check and the word unique of that line as constraints with the names that PostgreSQL would choose', async () => {
        expect((await described("alter table shop_book add column name text check (name <> '') unique"))!.objects).toEqual([
            { kind: 'check', name: 'shop_book_name_check', condition: "name <> ''" },
            { kind: 'unique', name: 'shop_book_name_key', columns: ['name'] },
        ]);
    });

    test('has every index and constraint of the list, in its order, each with its name', async () => {
        expect(await objectsOf(
            'create index ix_shop_book_name on shop_book (name, note)',
            'create unique index "Ix Both" on shop_book (note, name)',
            'alter table shop_book add constraint uq_name unique (name, id)',
            'alter table shop_book add unique (name)',
            "alter table shop_book add constraint ck_name check (name like 'A%')",
        )).toEqual([
            { kind: 'index', name: 'ix_shop_book_name', unique: false, definition: 'on shop_book (name, note)' },
            { kind: 'index', name: 'Ix Both', unique: true, definition: 'on shop_book (note, name)' },
            { kind: 'unique', name: 'uq_name', columns: ['name', 'id'] },
            { kind: 'unique', name: 'shop_book_name_key', columns: ['name'] },
            { kind: 'check', name: 'ck_name', condition: "name like 'A%'" },
        ]);
    });
});

// M7.21-AC-09
describe('An index of the description in the SQL of the database', () => {
    test('has its name and its text from "on", as PostgreSQL reads the statement', async () => {
        expect(await objectsOf('postgresql: create unique index "Ix Lower" on public.shop_book using btree (lower(name) desc, note) include (id) where note is not null')).toEqual([
            { kind: 'index', name: 'Ix Lower', unique: true, definition: 'on public.shop_book using btree (lower(name) desc, note) include (id) where note is not null' },
        ]);
    });

    test('has the name that PostgreSQL chooses where the statement gives none: the name of a function in the place of a column that the function computes', async () => {
        expect((await objectsOf('postgresql: create index on shop_book (name, lower(note), (id + 1)) include (code)')).map(each => each.name)).toEqual(['shop_book_name_lower_expr_code_idx']);
    });

    test('is built without the words of a statement that asks for the same already, and without the semicolon at its end', async () => {
        expect(await objectsOf('postgresql: create index concurrently if not exists ix_name on shop_book (lower(name));')).toEqual([
            { kind: 'index', name: 'ix_name', unique: false, definition: 'on shop_book (lower(name))' },
        ]);
    });

    test('is built without "nulls not distinct", which a column that is still empty cannot have, and says so', async () => {
        expect(await objectsOf('postgresql: create unique index ux on shop_book (name) nulls not distinct where note is null')).toEqual([
            { kind: 'index', name: 'ux', unique: true, definition: 'on shop_book (name) where note is null', lost: ['nulls not distinct'] },
        ]);
    });

    test('of another database is not for this generator', async () => {
        expect(await objectsOf('oracle: create index ix_name on shop_book (lower(name))')).toEqual([]);
    });
});

// M7.21-AC-10: mig make writes a check constraint that MigQL cannot write in the SQL of the database.
describe('A check constraint of the description in the SQL of the database', () => {
    test('has its name and its condition, as PostgreSQL reads the statement', async () => {
        expect(await objectsOf("postgresql: alter table shop_book add constraint ck_name check ((name)::text ~ '^[A-Z]'::text)", "postgresql: ALTER TABLE ONLY public.shop_book ADD CONSTRAINT ck_len CHECK (length(name) > (1 + 1));")).toEqual([
            { kind: 'check', name: 'ck_name', condition: "(name)::text ~ '^[A-Z]'::text" },
            { kind: 'check', name: 'ck_len', condition: 'length(name) > (1 + 1)' },
        ]);
    });

    test('is refused without a name, and so is every other constraint and every other change of the table', async () => {
        const WHAT = 'Under "new-column", SQL of the database is one "create index" on the table shop_book, such as one with an expression or a condition, '
            + 'or one "alter table shop_book add constraint <name> check (…)", which MigQL cannot write.';

        await expect(objectsOf("postgresql: alter table shop_book add check (name <> '')")).rejects.toThrow(`${WHAT} This check constraint has no name.`);
        await expect(objectsOf('postgresql: alter table shop_book add constraint x exclude (name with =)')).rejects.toThrow(`${WHAT} This one is another statement.`);
        await expect(objectsOf("postgresql: alter table shop_book add constraint a check (name <> ''), add constraint b check (name <> '-')")).rejects.toThrow(`${WHAT} This one is another statement.`);
        await expect(objectsOf("postgresql: alter table shop_other add constraint ck check (name <> '')")).rejects.toThrow(`${WHAT} This one is on the table shop_other.`);
    });
});
