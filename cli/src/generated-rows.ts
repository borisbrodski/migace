import { type ForeignKey, insertOrder, referringTables, type Ring, type SchemaModel, type Table } from '@openbrod/migace-core';
import type { RowRequest } from '@openbrod/migace-postgresql';

/**
 * The foreign keys of a table through which two generated rows would get the same key. A row that names no row to
 * point to takes the first row of the referenced table, every time. Where all columns of a primary key, of a unique
 * constraint or of a unique index are mandatory columns of foreign keys, the second row repeats the key of the first.
 * One foreign key of each such key is enough: with another row to point to, the rows differ.
 */
export function keysThatRepeat(table: Table): ForeignKey[] {
    const mandatory = new Set([...table.columns.filter(column => !column.nullable).map(column => column.name), ...(table.primaryKey?.columns ?? [])]);
    const keyOf = (column: string) => table.foreignKeys.find(key => key.columns.includes(column) && key.target !== table.name);
    const unique = [
        ...(table.primaryKey ? [table.primaryKey.columns] : []),
        ...table.uniques.map(each => each.columns),
        ...table.indexes.filter(index => index.unique && index.condition === undefined).map(index => index.columns),
    ];
    return [...new Set(unique.filter(columns => columns.every(column => mandatory.has(column) && keyOf(column) !== undefined)).map(columns => keyOf(columns[0])!))];
}

/** A name for a row of a table, as `as` takes one: plain letters, digits and underscores. */
export const rowName = (table: string, number: number) => `${table.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^(?=[^a-z_])/, 'row_')}_${number}`;

/** A row with the rows that have to stand before it, each with a name: the parents that it points to, and theirs. */
export interface WithParents<Row> {
    before: Row[];
    /** The columns of the row that point to a parent: the column, the name of the row of the parent, and its column. */
    refers: Array<[column: string, row: string, from: string]>;
}

/** Makes the row of a parent, with its name and what it points to itself. */
export type ParentRow<Row> = (table: string, name: string, refers: WithParents<Row>['refers']) => Row;

/**
 * Gives a row of a table whose key is a foreign key a row of the parent of its own, and that parent one of its own
 * where it is such a table too. The names count on from call to call, so that every row of a parent has its own.
 */
export function ownParents<Row>(model: SchemaModel): (table: string, parent: ParentRow<Row>) => WithParents<Row> {
    const rows = new Map<string, number>();
    const of = (tableName: string, below: string[], parent: ParentRow<Row>): WithParents<Row> => {
        const table = model.tables.find(each => each.name === tableName);
        const keys = (table ? keysThatRepeat(table) : []).filter(key => !below.includes(key.target));
        const before: Row[] = [];
        const refers: WithParents<Row>['refers'] = [];
        for (const key of keys) {
            rows.set(key.target, (rows.get(key.target) ?? 0) + 1);
            const name = rowName(key.target, rows.get(key.target)!);
            const above = of(key.target, [...below, tableName], parent);
            before.push(...above.before, parent(key.target, name, above.refers));
            refers.push(...key.columns.map((column, index): [string, string, string] => [column, name, key.targetColumns[index]]));
        }
        return { before, refers };
    };
    return (tableName, parent) => of(tableName, [], parent);
}

/**
 * The rows that every table of a baseline gets, in the order in which they can be inserted: one with a value in every
 * column, and one with only the mandatory columns when a column may be empty. The second row of a table whose key is a
 * foreign key points to a row of the parent of its own, which stands before it. A ring of foreign keys in which no row
 * can be the first is returned instead. Call `complete()` of the row writer after the last row.
 */
export function generatedRows(model: SchemaModel): { tables: Table[], rows: RowRequest[] } | { ring: Ring } {
    const order = insertOrder(referringTables(model));
    if ('ring' in order) {
        return order;
    }
    const tables = order.tables.map(name => model.tables.find(table => table.name === name)!);
    const valuesOf = (refers: WithParents<RowRequest>['refers']) => Object.fromEntries(refers.map(([column, row, from]) => [column, { row, column: from }]));
    const parentsOf = ownParents<RowRequest>(model);
    const fills = (table: Table): Array<'all' | 'required'> => (table.columns.some(column => column.nullable) ? ['all', 'required'] : ['all']);
    return {
        tables,
        rows: tables.flatMap(table => fills(table).flatMap((fill, index): RowRequest[] => {
            // The first row of a table takes the first row of its parent. Every row behind it would take the same one.
            const parents = index === 0 ? { before: [], refers: [] } : parentsOf(table.name, (parent, name, refers) => ({ table: parent, fill, name, values: valuesOf(refers) }));
            return [...parents.before, { table: table.name, fill, values: valuesOf(parents.refers) }];
        })),
    };
}
