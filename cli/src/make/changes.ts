import type { CheckConstraint, Column, Domain, EnumType, ForeignKey, Index, KeyConstraint, MaterializedView, SchemaModel, Sequence, Table } from '@migace/core';

/**
 * One difference between B, the database that the snippets of now reach, and A, the schema of `schema/`, with what
 * `mig make` needs to write the parts for it. The list says what is to change, not yet how.
 */
export type Change =
    | { kind: 'create-table', table: Table }
    /** `references` are the tables that its foreign keys point to: they can go only after it. */
    | { kind: 'drop-table', table: string, references: string[] }
    | { kind: 'rename-table', from: Table, to: Table }
    | { kind: 'add-column', table: string, column: Column }
    | { kind: 'drop-column', table: string, column: string }
    | { kind: 'rename-column', table: string, from: Column, to: Column }
    | { kind: 'change-type', table: string, column: string, from: Column, to: Column, wider: boolean }
    | { kind: 'set-not-null', table: string, column: Column }
    | { kind: 'drop-not-null', table: string, column: string }
    | { kind: 'set-default', table: string, column: string, default: string }
    | { kind: 'drop-default', table: string, column: string }
    | { kind: 'set-comment', on: string, comment?: string }
    | { kind: 'add-primary-key' | 'add-unique', table: string, constraint: KeyConstraint }
    | { kind: 'add-foreign-key', table: string, foreignKey: ForeignKey }
    | { kind: 'add-check', table: string, check: CheckConstraint }
    | { kind: 'drop-primary-key' | 'drop-unique' | 'drop-check', table: string, constraint: string }
    | { kind: 'drop-foreign-key', table: string, constraint: string, target: string }
    | { kind: 'rename-constraint' | 'rename-index', table: string, from: string, to: string }
    | { kind: 'add-index', table: string, index: Index }
    | { kind: 'drop-index', table: string, index: string }
    | { kind: 'create-sequence', sequence: Sequence }
    | { kind: 'change-sequence', from: Sequence, to: Sequence }
    | { kind: 'create-enum', enum: EnumType }
    | { kind: 'change-enum', from: EnumType, to: EnumType }
    | { kind: 'create-domain', domain: Domain }
    | { kind: 'change-domain', from: Domain, to: Domain }
    | { kind: 'create-materialized-view', view: MaterializedView }
    | { kind: 'change-materialized-view', from: MaterializedView, to: MaterializedView }
    | { kind: 'drop-sequence' | 'drop-enum' | 'drop-domain' | 'drop-materialized-view', name: string }
    | { kind: 'left-to-schema', what: string }
    | { kind: 'extension', name: string };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const byName = <T extends { name: string }>(list: T[], name: string) => list.find(each => each.name === name);
const missing = <T extends { name: string }>(from: T[], other: T[]) => from.filter(each => !byName(other, each.name));

/** The changes that bring B to A, in the order of the model: tables, then the objects of their own. */
export function changesBetween(a: SchemaModel, b: SchemaModel): Change[] {
    return [...tableChanges(a.tables, b.tables), ...objectChanges(a, b), ...leftToSchema(a, b)];
}

function tableChanges(a: Table[], b: Table[]): Change[] {
    const added = missing(a, b);
    const gone = missing(b, a);
    const renames = pairs(gone, added, (from, to) => same(columnsOf(from), columnsOf(to)));
    return [
        ...a.flatMap(table => {
            const before = byName(b, table.name);
            const rename = renames.find(pair => pair.to === table);
            if (rename) {
                return [{ kind: 'rename-table' as const, from: rename.from, to: table }];
            }
            return before ? changesOfTable(table, before) : [{ kind: 'create-table' as const, table }];
        }),
        ...gone.filter(table => !renames.some(pair => pair.from === table))
            .map(table => ({ kind: 'drop-table' as const, table: table.name, references: [...new Set(table.foreignKeys.map(foreignKey => foreignKey.target))] })),
    ];
}

/** Pairs of one gone and one added thing that fit, each used once. */
function pairs<T>(gone: T[], added: T[], fit: (from: T, to: T) => boolean): Array<{ from: T, to: T }> {
    const free = [...added];
    return gone.flatMap(from => {
        const index = free.findIndex(to => fit(from, to));
        return index < 0 ? [] : [{ from, to: free.splice(index, 1)[0] }];
    });
}

const columnsOf = (table: Table) => [...table.columns].sort((x, y) => (x.name < y.name ? -1 : 1));
const sameKind = (x: Column, y: Column) => x.type === y.type && x.typeDetails === y.typeDetails && x.nullable === y.nullable;

function changesOfTable(a: Table, b: Table): Change[] {
    const table = a.name;
    const added = missing(a.columns, b.columns);
    const gone = missing(b.columns, a.columns);
    const renames = pairs(gone, added, sameKind);
    return [
        ...(a.comment !== b.comment ? [{ kind: 'set-comment' as const, on: `table ${table}`, ...(a.comment !== undefined ? { comment: a.comment } : {}) }] : []),
        ...a.columns.flatMap((column): Change[] => {
            const before = byName(b.columns, column.name);
            const rename = renames.find(pair => pair.to === column);
            if (rename) {
                return [{ kind: 'rename-column', table, from: rename.from, to: column }];
            }
            return before ? changesOfColumn(table, column, before) : [{ kind: 'add-column', table, column }];
        }),
        ...gone.filter(column => !renames.some(pair => pair.from === column)).map(column => ({ kind: 'drop-column' as const, table, column: column.name })),
        ...keyChanges(table, a.primaryKey ? [a.primaryKey] : [], b.primaryKey ? [b.primaryKey] : [], 'primary-key'),
        ...keyChanges(table, a.uniques, b.uniques, 'unique'),
        ...namedChanges(a.foreignKeys, b.foreignKeys, {
            add: foreignKey => ({ kind: 'add-foreign-key', table, foreignKey }),
            drop: foreignKey => ({ kind: 'drop-foreign-key', table, constraint: foreignKey.name, target: foreignKey.target }),
            rename: (from, to) => ({ kind: 'rename-constraint', table, from: from.name, to: to.name }),
        }),
        ...namedChanges(a.checks, b.checks, {
            add: check => ({ kind: 'add-check', table, check }),
            drop: check => ({ kind: 'drop-check', table, constraint: check.name }),
            rename: (from, to) => ({ kind: 'rename-constraint', table, from: from.name, to: to.name }),
        }),
        ...namedChanges(a.indexes, b.indexes, {
            add: index => ({ kind: 'add-index', table, index }),
            drop: index => ({ kind: 'drop-index', table, index: index.name }),
            rename: (from, to) => ({ kind: 'rename-index', table, from: from.name, to: to.name }),
        }),
    ];
}

function keyChanges(table: string, a: KeyConstraint[], b: KeyConstraint[], kind: 'primary-key' | 'unique'): Change[] {
    return namedChanges(a, b, {
        add: constraint => ({ kind: `add-${kind}`, table, constraint }),
        drop: constraint => ({ kind: `drop-${kind}`, table, constraint: constraint.name }),
        rename: (from, to) => ({ kind: 'rename-constraint', table, from: from.name, to: to.name }),
    });
}

/**
 * Constraints or indexes: one that is missing is added, one that is unexpected is dropped, one that changed is dropped
 * and added again, and one with the same definition under another name is renamed, which loses nothing.
 */
function namedChanges<T extends { name: string }>(a: T[], b: T[], make: { add: (each: T) => Change, drop: (each: T) => Change, rename: (from: T, to: T) => Change }): Change[] {
    const definition = (each: T) => JSON.stringify({ ...each, name: undefined });
    const renames = pairs(missing(b, a), missing(a, b), (from, to) => definition(from) === definition(to));
    const renamed = (each: T) => renames.some(pair => pair.from === each || pair.to === each);
    return [
        ...renames.map(pair => make.rename(pair.from, pair.to)),
        ...b.filter(each => !renamed(each) && (!byName(a, each.name) || !same(each, byName(a, each.name)))).map(make.drop),
        ...a.filter(each => !renamed(each) && (!byName(b, each.name) || !same(each, byName(b, each.name)))).map(make.add),
    ];
}

function changesOfColumn(table: string, a: Column, b: Column): Change[] {
    const column = a.name;
    return [
        ...(a.type !== b.type || a.typeDetails !== b.typeDetails ? [{ kind: 'change-type' as const, table, column, from: b, to: a, wider: isWider(b, a) }] : []),
        ...(a.nullable !== b.nullable ? [a.nullable ? { kind: 'drop-not-null' as const, table, column } : { kind: 'set-not-null' as const, table, column: a }] : []),
        ...(a.default !== b.default ? [a.default === undefined ? { kind: 'drop-default' as const, table, column } : { kind: 'set-default' as const, table, column, default: a.default }] : []),
        ...(a.comment !== b.comment ? [{ kind: 'set-comment' as const, on: `column ${table}.${column}`, ...(a.comment !== undefined ? { comment: a.comment } : {}) }] : []),
    ];
}

const INTEGERS = ['smallint', 'integer', 'bigint'];

/** Whether every value of the old type fits into the new one as it is. */
export function isWider(from: Column, to: Column): boolean {
    if (INTEGERS.includes(from.type) && INTEGERS.includes(to.type)) {
        return INTEGERS.indexOf(to.type) > INTEGERS.indexOf(from.type);
    }
    if (from.type === 'character varying') {
        return to.type === 'text' || (to.type === 'character varying' && (to.typeDetails === undefined || Number(to.typeDetails) > Number(from.typeDetails)));
    }
    if (from.type === 'numeric' && to.type === 'numeric' && from.typeDetails && to.typeDetails) {
        const [precision, scale] = from.typeDetails.split(',').map(Number);
        const [newPrecision, newScale] = to.typeDetails.split(',').map(Number);
        return newScale >= scale && newPrecision - newScale >= precision - scale;
    }
    return false;
}

function objectChanges(a: SchemaModel, b: SchemaModel): Change[] {
    return [
        ...objectsOfKind(a.sequences, b.sequences, sequence => ({ kind: 'create-sequence', sequence }), (from, to) => ({ kind: 'change-sequence', from, to }), name => ({ kind: 'drop-sequence', name })),
        ...objectsOfKind(a.enums, b.enums, value => ({ kind: 'create-enum', enum: value }), (from, to) => ({ kind: 'change-enum', from, to }), name => ({ kind: 'drop-enum', name })),
        ...objectsOfKind(a.domains, b.domains, domain => ({ kind: 'create-domain', domain }), (from, to) => ({ kind: 'change-domain', from, to }), name => ({ kind: 'drop-domain', name })),
        ...objectsOfKind(a.materializedViews, b.materializedViews, view => ({ kind: 'create-materialized-view', view }),
            (from, to) => ({ kind: 'change-materialized-view', from, to }), name => ({ kind: 'drop-materialized-view', name })),
    ];
}

function objectsOfKind<T extends { name: string }>(a: T[], b: T[], create: (each: T) => Change, change: (from: T, to: T) => Change, drop: (name: string) => Change): Change[] {
    return [
        ...a.flatMap(each => {
            const before = byName(b, each.name);
            return !before ? [create(each)] : same(before, each) ? [] : [change(before, each)];
        }),
        ...missing(b, a).map(each => drop(each.name)),
    ];
}

/** What a run brings up to date from `schema/` after the snippets, and what an administrator creates. */
function leftToSchema(a: SchemaModel, b: SchemaModel): Change[] {
    const differs = <T>(list: T[], other: T[], key: (each: T) => string) => list.filter(each => !other.some(that => key(that) === key(each) && same(that, each))).map(key);
    const triggers = (model: SchemaModel) => model.tables.flatMap(table => table.triggers.map(trigger => ({ ...trigger, table: table.name })));
    const what = [
        ...differs(triggers(a), triggers(b), trigger => `trigger ${trigger.table}.${trigger.name}`),
        ...differs(triggers(b), triggers(a), trigger => `trigger ${trigger.table}.${trigger.name}`),
        ...differs(a.views, b.views, view => `view ${view.name}`),
        ...differs(b.views, a.views, view => `view ${view.name}`),
        ...differs(a.routines, b.routines, routine => `${routine.kind} ${routine.name}(${routine.arguments})`),
        ...differs(b.routines, a.routines, routine => `${routine.kind} ${routine.name}(${routine.arguments})`),
    ];
    return [
        ...[...new Set(what)].map(each => ({ kind: 'left-to-schema' as const, what: each })),
        ...missing(a.extensions, b.extensions).map(extension => ({ kind: 'extension' as const, name: extension.name })),
    ];
}
