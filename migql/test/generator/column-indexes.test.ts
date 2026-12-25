import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { indexesOfColumn } from '../../generators/postgresql/column-indexes.js';
import { readSchemaText, type SchemaFolder } from '../../generators/postgresql/schema-folder.js';

beforeAll(() => loadModule());

/** What `schema/` says about the indexes and unique constraints of a column, without the places. */
function found(sql: string, table = 'shop_book', column = 'name') {
    const schema: SchemaFolder = { install: [], objects: [], extensions: [], problems: [] };
    readSchemaText(schema, '100-tables.sql', sql);
    expect(schema.problems).toEqual([]);
    return indexesOfColumn(schema.install, table, column);
}

// M7.17-AC-15
describe('The indexes of a column in schema/', () => {
    test('are the statements that create an index on the table with the column among its columns, each with its name and its text from "on"', () => {
        expect(found(`
            create table shop_book (id bigint primary key, name text, note text);
            create index ix_shop_book_name on shop_book (name);
            create unique index "Ix Both" on public.shop_book using btree (note desc, name) include (id) where note is not null;
            create index ix_shop_book_note on shop_book (note);
            create index ix_other_name on shop_other (name);
        `).indexes).toEqual([
            { name: 'ix_shop_book_name', unique: false, definition: 'on shop_book (name)' },
            { name: 'Ix Both', unique: true, definition: 'on public.shop_book using btree (note desc, name) include (id) where note is not null' },
        ]);
    });

    test('include an index that only carries the column along', () => {
        expect(found('create index ix_shop_book_note on shop_book (note) include (name)').indexes.map(each => each.name)).toEqual(['ix_shop_book_note']);
    });

    test('leave out an index that uses the column in an expression or in its condition: the author writes it', () => {
        const all = found(`
            create index ix_lower on shop_book (lower(name));
            create index ix_part on shop_book (note) where name <> 'x';
            create index ix_both on shop_book (name, (note || name));
            create index ix_expression_of_another on shop_book (name, lower(note));
        `);

        expect(all.indexes.map(each => each.name)).toEqual(['ix_expression_of_another']);
        expect(all.byHand).toEqual(['ix_lower', 'ix_part', 'ix_both']);
    });

    test('have the name that PostgreSQL chooses where the statement gives none', () => {
        expect(found('create index on shop_book (note, name) include (id); create unique index on shop_book (name)').indexes.map(each => each.name))
            .toEqual(['shop_book_note_name_id_idx', 'shop_book_name_idx']);
    });

    test('are built without "nulls not distinct", which a column that is still empty cannot have, and say so', () => {
        expect(found('create unique index ux on shop_book (name) nulls not distinct where note is null').indexes)
            .toEqual([{ name: 'ux', unique: true, definition: 'on shop_book (name) where note is null', lost: ['nulls not distinct'] }]);
    });

    test('are built without the words of a statement that asks for the same already', () => {
        expect(found('-- The search by name.\ncreate index concurrently if not exists ix_name on shop_book (name)').indexes)
            .toEqual([{ name: 'ix_name', unique: false, definition: 'on shop_book (name)' }]);
    });
});

// M7.17-AC-12, M7.17-AC-15
describe('The unique constraints of a column in schema/', () => {
    test('are those of the column and of the table in "create table", and those that "alter table" adds', () => {
        expect(found(`
            create table shop_book (id bigint primary key, name text constraint uq_name unique, note text unique, constraint uq_both unique (note, name), unique (id, note));
            alter table only shop_book add constraint uq_later unique (name, id);
            alter table shop_other add constraint uq_other unique (name);
            create table shop_other (id bigint primary key, name text constraint uq_other_name unique, constraint uq_other_both unique (id, name));
        `).uniques).toEqual([
            { name: 'uq_name', columns: ['name'], lost: [] },
            { name: 'uq_both', columns: ['note', 'name'], lost: [] },
            { name: 'uq_later', columns: ['name', 'id'], lost: [] },
        ]);
    });

    test('have the name that PostgreSQL chooses where the statement gives none', () => {
        expect(found('create table shop_book (id bigint, name text unique, unique (name, id))').uniques.map(each => each.name)).toEqual(['shop_book_name_key', 'shop_book_name_id_key']);
    });

    test('name the options that a constraint on a column that is still empty cannot keep', () => {
        expect(found(`
            create table shop_book (id bigint, name text unique nulls not distinct, constraint uq_late unique (name, id) deferrable initially deferred);
            alter table shop_book add constraint uq_both unique nulls not distinct (name) deferrable;
        `).uniques).toEqual([
            { name: 'shop_book_name_key', columns: ['name'], lost: ['nulls not distinct'] },
            { name: 'uq_late', columns: ['name', 'id'], lost: ['deferrable'] },
            { name: 'uq_both', columns: ['name'], lost: ['deferrable', 'nulls not distinct'] },
        ]);
    });
});

describe('The name that PostgreSQL chooses for an index', () => {
    test('is shortened to 63 characters as PostgreSQL shortens it: the longer of the two names loses first', () => {
        const table = 'shop_book_with_a_name_of_forty_characters';
        const column = 'a_column_with_thirty_two_letters';

        expect(found(`create index on ${table} (${column})`, table, column).indexes[0].name).toBe('shop_book_with_a_name_of_fort_a_column_with_thirty_two_lett_idx');
        expect(found(`create index on ${table} (note, ${column}, "größe")`, table, column).indexes[0].name).toBe('shop_book_with_a_name_of_fort_note_a_column_with_thirty_two_idx');
    });

    test('has the name of a function in the place of a column that the function computes', () => {
        expect(found('create index on shop_book (name, lower(note), (id + 1))').indexes[0].name).toBe('shop_book_name_lower_expr_idx');
    });
});
