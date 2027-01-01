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
 * Which version of the application a comparison is made for. Both run between the two phases of a rolling upgrade.
 * `older`: instances of a release before, on a database that the next release has started to upgrade. `newer`:
 * instances of the new release, written for `schema/`, on the same database before its phase `finish`. The rules are
 * the same; the words of a finding say from which side it is seen.
 */
export type Side = 'older' | 'newer';

/** The sentences of the findings, for one side. */
interface Words {
    gone(what: string): string;
    type(column: string, now: string, old: string): string;
    noLongerEmpty(column: string): string;
    defaultGone(column: string): string;
    mandatory(column: string): string;
    constraint(table: string, kind: string, name: string): string;
}

const WORDS: Record<Side, Words> = {
    older: {
        gone: what => `${what} is gone.`,
        type: (column, now, old) => `The column ${column} has the type ${now}. It had the type ${old}.`,
        noLongerEmpty: column => `The column ${column} no longer takes an empty value. The application may write one.`,
        defaultGone: column => `The column ${column} has no default any more and takes no empty value. An insert of the application may rely on the default.`,
        mandatory: column => `The new column ${column} takes no empty value and has no default. An insert of the application does not know the column.`,
        constraint: (table, kind, name) => `The table ${table} has the new ${kind} ${name}. A write of the application may break it.`,
    },
    newer: {
        gone: what => `${what} is not there yet.`,
        type: (column, now, old) => `The column ${column} has the type ${now}. In schema/ it has the type ${old}.`,
        noLongerEmpty: column => `The column ${column} takes no empty value yet. The new version may write one.`,
        defaultGone: column => `The column ${column} has no default yet and takes no empty value. An insert of the new version may rely on the default.`,
        mandatory: column => `The column ${column}, which schema/ does not have, takes no empty value and has no default. An insert of the new version does not know the column.`,
        constraint: (table, kind, name) => `The table ${table} still has the ${kind} ${name}, which schema/ does not have. A write of the new version may break it.`,
    },
};

/**
 * `old <= now`: what an application that was written for the schema `old` would miss on the schema `now`. An empty
 * list says that it still reads and writes as before. This is the comparison of a rolling upgrade: instances of the
 * release before run while the next release has started its upgrade. For the new release, `old` is `schema/` and
 * `now` is the database before the phase `finish`: the side `newer`.
 *
 * It looks at the structure that statements of an application name: tables, columns, constraints, enums and
 * sequences. A new table and a new index are allowed, and a constraint may be gone. Views, functions and triggers
 * have a rule of their own and are not compared here. The findings stand in the order of the old schema.
 */
export function stillWorks(old: SchemaModel, written: SchemaModel, side: Side = 'older', options: StillWorksOptions = {}): Incompatibility[] {
    const words = WORDS[side];
    const now = withOneOfEachPair(old, written);
    const tables = new Map(now.tables.map(table => [table.name, table]));
    const enums = new Map(now.enums.map(each => [each.name, each]));
    const sequences = new Set(now.sequences.map(each => each.name));
    return [
        ...old.tables.flatMap(table => {
            const other = tables.get(table.name);
            return other ? ofTable(table, other, words, side, options) : [{ rule: 'table-gone', object: `table ${table.name}`, message: words.gone(`The table ${table.name}`) }];
        }),
        ...old.enums.flatMap(each => {
            const other = enums.get(each.name);
            return other
                ? each.labels.filter(label => !other.labels.includes(label))
                    .map(label => ({ rule: 'enum-value-gone', object: `enum ${each.name}`, message: words.gone(`The value '${label}' of the enum ${each.name}`) }))
                : [{ rule: 'enum-gone', object: `enum ${each.name}`, message: words.gone(`The enum ${each.name}`) }];
        }),
        ...old.sequences.filter(each => !sequences.has(each.name))
            .map(each => ({ rule: 'sequence-gone', object: `sequence ${each.name}`, message: words.gone(`The sequence ${each.name}`) })),
    ];
}

/**
 * Between the two phases of a rename, a table has the column under both names, and a trigger of MIG-Ace gives both
 * the same value in every row. An application knows one of the two names. For it the other column is not there:
 * the trigger fills it. So the schema is compared as that application meets it: without the column it does not
 * know, with every constraint and index of that column named by the one it knows, and with a default of the other
 * column counting for its own, since a row that leaves its column out gets the value of the other.
 * A pair of which the application knows both names or none is left as it is.
 */
function withOneOfEachPair(old: SchemaModel, now: SchemaModel): SchemaModel {
    const knows = (table: string, column: string) => old.tables.find(each => each.name === table)?.columns.some(each => each.name === column) ?? false;
    let tables = now.tables;
    for (const pair of now.synced ?? []) {
        const [known, hidden] = knows(pair.table, pair.from) ? [pair.from, pair.to] : [pair.to, pair.from];
        if (knows(pair.table, known) && !knows(pair.table, hidden)) {
            tables = tables.map(table => (table.name === pair.table ? withoutColumn(table, hidden, known) : table));
        }
    }
    return tables === now.tables ? now : { ...now, tables };
}

/** A table without one column of a pair: what names that column names the other one. */
function withoutColumn(table: Table, hidden: string, known: string): Table {
    const other = table.columns.find(column => column.name === hidden);
    const renamed = (name: string) => (name === hidden ? known : name);
    const pattern = new RegExp(`(?<![\\w"$])${identifier(hidden).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w"$])`, 'g');
    const inText = (text: string) => text.replace(pattern, identifier(known));
    return {
        ...table,
        columns: table.columns.filter(column => column.name !== hidden)
            .map(column => (column.name === known && column.default === undefined && other?.default !== undefined ? { ...column, default: other.default } : column)),
        uniques: table.uniques.map(each => ({ ...each, columns: each.columns.map(renamed) })),
        foreignKeys: table.foreignKeys.map(each => ({ ...each, columns: each.columns.map(renamed) })),
        checks: table.checks.map(each => ({ ...each, expression: inText(each.expression), ...(each.columns ? { columns: each.columns.map(renamed) } : {}) })),
        indexes: table.indexes.map(each => ({ ...each, columns: each.columns.map(inText), ...(each.condition === undefined ? {} : { condition: inText(each.condition) }) })),
    };
}

/** A name as the database writes it in an expression: plain, or in quotes where it needs them. */
const identifier = (name: string) => (/^[a-z_][a-z0-9_$]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);

function ofTable(old: Table, now: Table, words: Words, side: Side, options: StillWorksOptions): Incompatibility[] {
    const columns = new Map(now.columns.map(column => [column.name, column]));
    const known = new Set(old.columns.map(column => column.name));
    const finding = (rule: string, column: Column, message: string) => ({ rule, object: `column ${old.name}.${column.name}`, message });
    return [
        ...old.columns.flatMap(column => {
            const name = `${old.name}.${column.name}`;
            const other = columns.get(column.name);
            if (!other) {
                return [finding('column-gone', column, words.gone(`The column ${name}`))];
            }
            return [
                ...(typeOf(other) === typeOf(column) ? [] : [finding('type-changed', column, words.type(name, typeOf(other), typeOf(column)))]),
                ...(column.nullable && !other.nullable ? [finding('no-longer-empty', column, words.noLongerEmpty(name))] : []),
                ...(!column.nullable && hasValue(column) && needsValue(other) ? [finding('default-gone', column, words.defaultGone(name))] : []),
            ];
        }),
        ...now.columns.filter(column => !known.has(column.name) && needsValue(column))
            .map(column => finding('new-mandatory-column', column, words.mandatory(`${old.name}.${column.name}`))),
        ...newConstraints(old, now).flatMap(([kind, name]): Incompatibility[] => {
            // The older release writes none of the columns of such a constraint, so its rows have them empty.
            const breaks = side === 'older' ? breaksIt(old, now, kind, name, options) : '';
            return breaks === undefined ? [] : [{
                rule: 'new-constraint', object: `constraint ${old.name}.${name}`,
                message: `${words.constraint(old.name, kind, name)}${breaks === '' ? '' : `${breaks}`}`.replace(/\.(: )/, '$1'),
            }];
        }),
    ];
}

/** What the caller of the comparison found out by asking its database. */
export interface StillWorksOptions {
    /**
     * The check constraints, as `table.name`, that hold for a row in which the columns of the constraint are empty.
     * Only the database knows the value of an expression. Without the set no check is taken as one that holds.
     */
    holdWhenEmpty?: ReadonlySet<string>;
}

/** A check constraint about which the comparison needs the answer of the database: whether it holds for a row in which its columns are empty. */
export interface CheckToAsk {
    table: string;
    check: string;
    expression: string;
}

/** The new check constraints whose columns the older release does not have and cannot write: each may be empty and has no default. */
export function checksToAsk(old: SchemaModel, written: SchemaModel): CheckToAsk[] {
    const now = withOneOfEachPair(old, written);
    return old.tables.flatMap(table => {
        const other = now.tables.find(each => each.name === table.name);
        return other === undefined ? [] : newConstraints(table, other).filter(([kind]) => kind === 'check constraint')
            .map(([, name]) => other.checks.find(each => each.name === name)!)
            .filter(check => check.columns !== undefined && check.columns.length > 0 && neverWritten(table, other, check.columns))
            .map(check => ({ table: table.name, check: check.name, expression: check.expression }));
    });
}

/** Whether the older release writes none of these columns: it does not have them, and each may be empty and gets no value from the database. */
function neverWritten(old: Table, now: Table, columns: string[]): boolean {
    const known = new Set(old.columns.map(column => column.name));
    return columns.length > 0 && columns.every(name => {
        const column = now.columns.find(each => each.name === name);
        return column !== undefined && !known.has(name) && column.nullable && !hasValue(column);
    });
}

/**
 * Whether a write of the older release can break a new constraint: nothing where it cannot, an empty text where it
 * may, and the reason where the comparison knows one.
 */
function breaksIt(old: Table, now: Table, kind: string, name: string, options: StillWorksOptions): string | undefined {
    const list = (columns: string[]) => columns.join(', ');
    if (kind === 'foreign key') {
        return neverWritten(old, now, now.foreignKeys.find(each => each.name === name)!.columns) ? undefined : '';
    }
    if (kind === 'unique constraint' || kind === 'unique index') {
        const unique = kind === 'unique constraint' ? now.uniques.find(each => each.name === name)! : now.indexes.find(each => each.name === name)!;
        // A column of an index can be an expression, of which only the database knows what it computes from.
        if (!neverWritten(old, now, unique.columns) || ('condition' in unique && unique.condition !== undefined)) {
            return '';
        }
        return unique.nullsNotDistinct ? `: it treats empty values as equal, and every row of the application has ${list(unique.columns)} empty.` : undefined;
    }
    if (kind === 'check constraint') {
        const check = now.checks.find(each => each.name === name)!;
        if (check.columns === undefined || !neverWritten(old, now, check.columns) || options.holdWhenEmpty === undefined) {
            return '';
        }
        return options.holdWhenEmpty.has(`${old.name}.${name}`) ? undefined
            : `: it does not hold for a row in which ${list(check.columns)} ${check.columns.length === 1 ? 'is' : 'are'} empty, and every row of the application has it so.`;
    }
    return '';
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

/** A foreign key that stops an older version of the application from deleting a row, in a table that the version knows. */
export interface DeleteStopped {
    /** The table that has the foreign key. */
    table: string;
    foreignKey: string;
    /** The table of the older release whose rows can no longer be deleted while a row refers to them. */
    target: string;
    /** `no action` or `restrict`. */
    onDelete: string;
    /** The older release does not have the table of the key at all: its application cannot delete there first. */
    newTable: boolean;
}

/**
 * Beside inserting and updating, an older version deletes. A foreign key that the older release does not have, and
 * that points to one of its tables without saying what a delete does, stops the delete of a row that is referred
 * to: the older version does not know the key, and of a new table not even the table. `cascade`, `set null` and
 * `set default` let the database take care of it. A key that is there under another name is the same key.
 */
export function deletesStopped(old: SchemaModel, written: SchemaModel): DeleteStopped[] {
    const same = (a: { columns: string[], target: string, targetColumns: string[] }, b: typeof a) =>
        a.target === b.target && a.columns.join(',') === b.columns.join(',') && a.targetColumns.join(',') === b.targetColumns.join(',');
    return written.tables.flatMap(table => {
        const before = old.tables.find(each => each.name === table.name);
        return table.foreignKeys
            .filter(key => ['no action', 'restrict'].includes(key.onDelete.toLowerCase()) && old.tables.some(each => each.name === key.target))
            .filter(key => !before?.foreignKeys.some(each => same(each, key)))
            .map(key => ({ table: table.name, foreignKey: key.name, target: key.target, onDelete: key.onDelete.toLowerCase(), newTable: before === undefined }));
    });
}
