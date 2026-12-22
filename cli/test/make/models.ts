import type { Column, SchemaModel, Table } from '@openbrod/migace-core';

/** A model with only the given tables, for the tests of mig make. */
export function model(tables: Table[], more: Partial<SchemaModel> = {}): SchemaModel {
    return { tables, sequences: [], views: [], materializedViews: [], routines: [], enums: [], domains: [], extensions: [], ...more };
}

/** A table with the given columns and nothing else unless given. */
export function table(name: string, columns: Column[], more: Partial<Table> = {}): Table {
    return { name, columns, uniques: [], foreignKeys: [], checks: [], indexes: [], triggers: [], ...more };
}

/** A column: `column('name', 'character varying', '100')`, optional unless `{ nullable: false }`. */
export function column(name: string, type: string, typeDetails?: string, more: Partial<Column> = {}): Column {
    return { name, type, ...(typeDetails ? { typeDetails } : {}), nullable: true, ...more };
}

export const ID = column('id', 'bigint', undefined, { nullable: false });
export const CUSTOMER = table('customer', [ID, column('name', 'character varying', '100', { nullable: false }), column('mail', 'character varying', '255')],
    { primaryKey: { name: 'customer_pkey', columns: ['id'] } });
