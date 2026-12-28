import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { readSchemaText, type SchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { uniqueOfColumn } from '../../generators/postgresql/unique-of-schema.js';

beforeAll(() => loadModule());

function found(sql: string, column: string, table = 'shop_book') {
    const schema: SchemaFolder = { install: [], objects: [], extensions: [], problems: [] };
    readSchemaText(schema, '100-tables.sql', sql);
    expect(schema.problems).toEqual([]);
    return uniqueOfColumn(schema.install, table, column);
}

// M7.21-AC-17
describe('The name that schema/ gives the unique constraint of one column', () => {
    const TABLES = `
        create table shop_book (id bigint primary key, name text constraint uq_name unique, note text unique, code text, constraint uq_both unique (note, name), constraint uq_code unique (code));
        alter table only shop_book add constraint uq_later unique (id);
        alter table shop_other add constraint uq_other unique (title);
        create table shop_other (id bigint primary key, title text constraint uq_other_title unique);
    `;

    test('is the one of the column in "create table", of the table there, or of an "alter table" that adds it', () => {
        expect(found(TABLES, 'name')).toBe('uq_name');
        expect(found(TABLES, 'code')).toBe('uq_code');
        expect(found(TABLES, 'id')).toBe('uq_later');
    });

    test('is none where the constraint has no name, where it has more columns, and where it is the one of another table', () => {
        expect(found(TABLES, 'note')).toBeUndefined();
        expect(found(TABLES, 'title')).toBeUndefined();
        expect(found(TABLES, 'title', 'shop_other')).toBe('uq_other');
    });
});
