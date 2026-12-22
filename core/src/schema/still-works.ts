import type { Column, SchemaModel, Table } from './model.js';

/** Why an application that was written for an older schema does not work on a later one. */
export interface Incompatibility {
    /** The rule that is broken: `table-gone`, `column-gone`, `type-changed`, … */
    rule: string;
    /** The kind and the name of the object, for example `column orders.status`. */
    object: string;
    /** What is wrong, in a sentence or two. */
    message: string;
}

/**
 * `old <= now`: what an application that was written for the schema `old` would miss on the schema `now`. An empty
 * list says that it still reads and writes as before. This is the comparison of a rolling upgrade: instances of the
 * release before run while the next release has started its upgrade.
 *
 * It looks at the structure that statements of an application name: tables, columns, constraints, enums and
 * sequences. A new table and a new index are allowed, and a constraint may be gone. Views, functions and triggers
 * have a rule of their own and are not compared here. The findings stand in the order of the old schema.
 */
export function stillWorks(old: SchemaModel, now: SchemaModel): Incompatibility[] {
    const tables = new Map(now.tables.map(table => [table.name, table]));
    const enums = new Map(now.enums.map(each => [each.name, each]));
    const sequences = new Set(now.sequences.map(each => each.name));
    return [
        ...old.tables.flatMap(table => {
            const other = tables.get(table.name);
            return other ? ofTable(table, other) : [{ rule: 'table-gone', object: `table ${table.name}`, message: `The table ${table.name} is gone.` }];
        }),
        ...old.enums.flatMap(each => {
            const other = enums.get(each.name);
            return other
                ? each.labels.filter(label => !other.labels.includes(label))
                    .map(label => ({ rule: 'enum-value-gone', object: `enum ${each.name}`, message: `The value '${label}' of the enum ${each.name} is gone.` }))
                : [{ rule: 'enum-gone', object: `enum ${each.name}`, message: `The enum ${each.name} is gone.` }];
        }),
        ...old.sequences.filter(each => !sequences.has(each.name))
            .map(each => ({ rule: 'sequence-gone', object: `sequence ${each.name}`, message: `The sequence ${each.name} is gone.` })),
    ];
}

function ofTable(old: Table, now: Table): Incompatibility[] {
    const columns = new Map(now.columns.map(column => [column.name, column]));
    const known = new Set(old.columns.map(column => column.name));
    const finding = (rule: string, column: Column, message: string) => ({ rule, object: `column ${old.name}.${column.name}`, message });
    return [
        ...old.columns.flatMap(column => {
            const name = `${old.name}.${column.name}`;
            const other = columns.get(column.name);
            if (!other) {
                return [finding('column-gone', column, `The column ${name} is gone.`)];
            }
            return [
                ...(typeOf(other) === typeOf(column) ? [] : [finding('type-changed', column, `The column ${name} has the type ${typeOf(other)}. It had the type ${typeOf(column)}.`)]),
                ...(column.nullable && !other.nullable ? [finding('no-longer-empty', column, `The column ${name} no longer takes an empty value. The application may write one.`)] : []),
                ...(!column.nullable && hasValue(column) && needsValue(other)
                    ? [finding('default-gone', column, `The column ${name} has no default any more and takes no empty value. An insert of the application may rely on the default.`)] : []),
            ];
        }),
        ...now.columns.filter(column => !known.has(column.name) && needsValue(column))
            .map(column => finding('new-mandatory-column', column,
                `The new column ${old.name}.${column.name} takes no empty value and has no default. An insert of the application does not know the column.`)),
        ...newConstraints(old, now).map(([kind, name]) => ({
            rule: 'new-constraint', object: `constraint ${old.name}.${name}`,
            message: `The table ${old.name} has the new ${kind} ${name}. A write of the application may break it.`,
        })),
    ];
}

const typeOf = (column: Column) => `${column.type}${column.typeDetails === undefined ? '' : `(${column.typeDetails})`}`;

/** Whether the database gives the column a value when an insert leaves it out. */
const hasValue = (column: Column) => column.default !== undefined || column.identity !== undefined || column.generated !== undefined;

/** Whether an insert must give the column a value. */
const needsValue = (column: Column) => !column.nullable && !hasValue(column);

/**
 * The constraints of a table that the older table did not have, each with its kind and its name. The name of a
 * constraint is a label: what counts is what it demands. A unique index demands what a unique constraint does.
 */
function newConstraints(old: Table, now: Table): Array<[kind: string, name: string]> {
    const key = (columns: string[], condition?: string) => JSON.stringify([columns, condition ?? '']);
    const unique = new Set([
        ...(old.primaryKey ? [key(old.primaryKey.columns)] : []),
        ...old.uniques.map(each => key(each.columns)),
        ...old.indexes.filter(index => index.unique).map(index => key(index.columns, index.condition)),
    ]);
    const primary = old.primaryKey && key(old.primaryKey.columns);
    const foreign = new Set(old.foreignKeys.map(each => JSON.stringify([each.columns, each.target, each.targetColumns])));
    const checks = new Set(old.checks.map(each => each.expression));
    return [
        ...(now.primaryKey && key(now.primaryKey.columns) !== primary ? [['primary key', now.primaryKey.name] as [string, string]] : []),
        ...now.uniques.filter(each => !unique.has(key(each.columns))).map((each): [string, string] => ['unique constraint', each.name]),
        ...now.foreignKeys.filter(each => !foreign.has(JSON.stringify([each.columns, each.target, each.targetColumns]))).map((each): [string, string] => ['foreign key', each.name]),
        ...now.checks.filter(each => !checks.has(each.expression)).map((each): [string, string] => ['check constraint', each.name]),
        ...now.indexes.filter(index => index.unique && !unique.has(key(index.columns, index.condition))).map((index): [string, string] => ['unique index', index.name]),
    ];
}
