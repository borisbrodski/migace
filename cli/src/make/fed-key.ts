import type { SchemaModel, Table } from '@openbrod/migace-core';

/**
 * The key that a sequence feeds, by what a schema says. A column says it by its default, and a table by its name,
 * `<table>_seq`, the name that Hibernate gives the sequence of an entity, where its key is one column of numbers: a
 * key that is a text or a uuid takes no numbers from a sequence, whatever a sequence beside the table is called.
 */
export function keyFedBy(sequence: string, model: SchemaModel): { table: string, column: string } | undefined {
    const byDefault = model.tables.flatMap(table => table.columns.filter(column => column.default?.includes(`'${sequence}'::regclass`)).map(column => ({ table: table.name, column: column.name })))[0];
    const numbers = (table: Table) => ['smallint', 'integer', 'bigint', 'numeric'].includes(table.columns.find(column => column.name === table.primaryKey!.columns[0])?.type ?? '');
    const named = model.tables.find(table => sequence === `${table.name}_seq` && table.primaryKey?.columns.length === 1 && numbers(table));
    return byDefault ?? (named ? { table: named.name, column: named.primaryKey!.columns[0] } : undefined);
}
