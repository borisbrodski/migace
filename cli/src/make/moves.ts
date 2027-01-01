import type { Column, ForeignKey, SchemaModel } from '@openbrod/migace-core';
import type { Change } from './changes.js';
import { name } from './sql.js';

/** Columns that a table loses while another table of the same `mig make` gets columns of the same names and types. */
export interface Move {
    /** The table that gets the columns. */
    to: string;
    columns: string[];
    /** The table is new: its rows would be inserted. A table that exists would get the values into its rows. */
    created: boolean;
    /** The project has rolling upgrades: between the two phases the older version still writes the columns, and a copy in the phase `start` alone loses that. */
    betweenThePhases?: true;
    /** Every table that gets columns of the table, where there are several: a copy of every row into each is hardly meant. */
    among?: string[];
    /** The columns that leave the table in parts of their own and move nowhere: they may tell which rows belong where. */
    alsoLost?: string[];
    /**
     * The column is a reference that goes while the new table refers to both tables: the links move, whatever the
     * columns are called. `own` is the column of the new table that refers to the table of the reference, `other`
     * the one that refers to where the reference pointed, `key` the column that `own` refers to.
     */
    link?: Link;
    /** The other direction: the table of the links goes and the column, a reference, comes. A row keeps one of its links, so a copy has to choose. */
    choice?: Link;
}

export interface Link { own: string, other: string, key: string }

const sameColumn = (one: Column, other: Column) => one.name === other.name && one.type === other.type && one.typeDetails === other.typeDetails;

/**
 * M7.28-AC-06: the removals with the tables to which their columns may move. A split takes columns out of a table
 * into another one; a join takes a table apart into another one. `mig make` cannot know whether the values move, so
 * it only says where they could go. A column of a primary key is not data that moves: nearly every table has an `id`.
 * `reached` is the schema that the snippets reach, in which the columns that go still are. `phases` says that the
 * project has rolling upgrades (M7.35-AC-02).
 */
export function withMoves(changes: Change[], reached: SchemaModel, phases = false): Change[] {
    const gains = new Map<string, { columns: Column[], created: boolean }>();
    const gain = (table: string, columns: Column[], created: boolean) => gains.set(table, { columns: [...gains.get(table)?.columns ?? [], ...columns], created: created || (gains.get(table)?.created ?? false) });
    for (const change of changes) {
        if (change.kind === 'create-table') {
            gain(change.table.name, change.table.columns, true);
        } else if (change.kind === 'add-column') {
            gain(change.table, [change.column], false);
        }
    }
    const tableOf = (table: string) => reached.tables.find(each => each.name === table);
    const lost = (table: string) => {
        const gone = new Set(changes.flatMap(change => (change.kind === 'drop-column' && change.table === table ? [change.column] : [])));
        const whole = changes.some(change => change.kind === 'drop-table' && change.table === table);
        const before = tableOf(table);
        return (before?.columns ?? []).filter(column => (whole || gone.has(column.name)) && !before!.primaryKey?.columns.includes(column.name));
    };
    const movesOf = (table: string): Move[] => [...gains].filter(([to]) => to !== table).flatMap(([to, { columns, created }]) => {
        const moved = lost(table).filter(column => columns.some(gained => sameColumn(gained, column))).map(column => column.name);
        return moved.length > 0 ? [{ to, columns: moved, created, ...(phases ? { betweenThePhases: true as const } : {}) }] : [];
    });
    const flags = phases ? { betweenThePhases: true as const } : {};
    const only = <T>(list: T[]) => (list.length === 1 ? list[0] : undefined);
    /** The columns of a table of links: the one that refers to `own`, and the one that refers to `other`, each by one key of one column. */
    const linkOf = (keys: ForeignKey[], own: string, other: string): Link | undefined => {
        const [toOwn, toOther] = [only(keys.filter(key => key.target === own)), only(keys.filter(key => key.target === other))];
        return own !== other && toOwn?.columns.length === 1 && toOther?.columns.length === 1 ? { own: toOwn.columns[0], other: toOther.columns[0], key: toOwn.targetColumns[0] } : undefined;
    };
    /** M7.40-AC-05: a reference that goes while a table comes that refers to its table and to the table that it pointed to. */
    const linksOf = (table: string, column: string): Move[] => {
        const reference = only((tableOf(table)?.foreignKeys ?? []).filter(key => key.columns.length === 1 && key.columns[0] === column));
        return reference === undefined ? [] : changes.flatMap(change => {
            const link = change.kind === 'create-table' ? linkOf(change.table.foreignKeys, table, reference.target) : undefined;
            return link && change.kind === 'create-table' ? [{ to: change.table.name, columns: [column], created: true, ...flags, link }] : [];
        });
    };
    /** The other direction: a table of links goes while a column comes that refers to one of its two tables from the other. */
    const choicesOf = (table: string): Move[] => changes.flatMap(change => {
        if (change.kind !== 'add-foreign-key' || change.foreignKey.columns.length !== 1) {
            return [];
        }
        const [column] = change.foreignKey.columns;
        const added = changes.some(other => other.kind === 'add-column' && other.table === change.table && other.column.name === column);
        const choice = added ? linkOf(tableOf(table)?.foreignKeys ?? [], change.table, change.foreignKey.target) : undefined;
        return choice ? [{ to: change.table, columns: [column], created: false, ...flags, choice }] : [];
    });
    return changes.map(change => {
        if (change.kind !== 'drop-column' && change.kind !== 'drop-table') {
            return change;
        }
        if (movesOf(change.table).every(move => change.kind === 'drop-column' && !move.columns.includes(change.column))) {
            const links = change.kind === 'drop-column' ? linksOf(change.table, change.column) : choicesOf(change.table);
            if (links.length === 1) {
                return { ...change, moved: links };
            }
        }
        const all = movesOf(change.table);
        const among = all.length > 1 ? { among: all.map(move => move.to) } : {};
        // Columns that go with their table go in the part of the copy itself: only the columns of parts of their own are named.
        const others = change.kind === 'drop-table' ? [] : lost(change.table).map(column => column.name).filter(column => all.every(move => !move.columns.includes(column)));
        const moved = all.filter(move => change.kind === 'drop-table' || move.columns.includes(change.column))
            .map(move => ({ ...move, ...among, ...(others.length > 0 ? { alsoLost: others } : {}) }));
        return moved.length > 0 ? { ...change, moved } : change;
    });
}

/** The foreign key by which the rows of a move belong together: the table that gets the columns points to the one that loses them, or the other way round. */
function joinOf(from: string, move: Move, after: SchemaModel, before: SchemaModel): { toFrom?: ForeignKey, fromTo?: ForeignKey } {
    const keysOf = (model: SchemaModel, table: string, target: string) => model.tables.find(each => each.name === table)?.foreignKeys.filter(key => key.target === target) ?? [];
    const only = (keys: ForeignKey[]) => (keys.length === 1 ? keys[0] : undefined);
    return {
        toFrom: only([...keysOf(after, move.to, from), ...keysOf(before, move.to, from).filter(key => keysOf(after, move.to, from).every(each => each.name !== key.name))]),
        fromTo: only(keysOf(before, from, move.to)),
    };
}

/**
 * The columns that the proposed copy reads to find the rows that belong together, as `<table>.<column>`: a part that
 * takes one of them away has to stand behind the copy. Nothing where the join is left to the author.
 */
export function readByCopy(from: string, move: Move, after: SchemaModel, before: SchemaModel): string[] {
    const { toFrom, fromTo } = joinOf(from, move, after, before);
    const of = (table: string, columns: string[]) => columns.map(column => `${table}.${column}`);
    if (move.link || move.choice) {
        return move.link ? of(from, [move.link.key]) : of(move.to, [move.choice!.key]);
    }
    if (move.created) {
        return toFrom ? of(from, toFrom.targetColumns) : [];
    }
    return toFrom && !fromTo ? [...of(from, toFrom.targetColumns), ...of(move.to, toFrom.columns)]
        : fromTo && !toFrom ? [...of(from, fromTo.columns), ...of(move.to, fromTo.targetColumns)] : [];
}

/**
 * The end of a copy whose new rows refer to the rows that it reads. The statement reads the rows as they were when it
 * began, and the foreign key is checked against the rows of now: a row that the application deleted meanwhile stopped
 * the copy with a message that reads like wrong data. With the lock such a delete waits for the copy.
 */
const HOLDS = ' for key share';

/** Whether a proposed copy holds the rows that it reads. MigQL has no such clause, so its part is a native one. */
export const holdsItsRows = (proposal: string) => proposal.endsWith(HOLDS);

/**
 * A statement that copies the values of a move, as a proposal for the author. Into a new table it inserts the rows of
 * the old one; into a table that exists it sets the columns from the row of the old table that belongs to each row.
 * Which rows belong together says a foreign key between the two tables, where there is exactly one, in `after`, the
 * schema of `schema/`, or in `before`, the schema that the snippets reach. Otherwise the place is left open with `?`.
 */
export function copyProposal(from: string, move: Move, after: SchemaModel, before: SchemaModel): string {
    const names = (columns: string[]) => columns.map(name).join(', ');
    if (move.link) {
        return `insert into ${name(move.to)} (${names([move.link.own, move.link.other])}) select ${names([move.link.key, move.columns[0]])} from ${name(from)} where ${name(move.columns[0])} is not null${HOLDS}`;
    }
    if (move.choice) {
        return `update ${name(move.to)} set ${name(move.columns[0])} = (select min(o.${name(move.choice.other)}) from ${name(from)} o where o.${name(move.choice.own)} = ${name(move.to)}.${name(move.choice.key)})`;
    }
    const { toFrom, fromTo } = joinOf(from, move, after, before);
    if (move.created) {
        const [into, select] = toFrom ? [[...toFrom.columns, ...move.columns], [...toFrom.targetColumns, ...move.columns]] : [move.columns, move.columns];
        return `insert into ${name(move.to)} (${names(into)}) select ${names(select)} from ${name(from)}${toFrom ? HOLDS : ''}`;
    }
    const joined = toFrom && !fromTo ? toFrom.columns.map((column, index) => `o.${name(toFrom.targetColumns[index])} = ${name(move.to)}.${name(column)}`).join(' and ')
        : fromTo && !toFrom ? fromTo.columns.map((column, index) => `o.${name(column)} = ${name(move.to)}.${name(fromTo.targetColumns[index])}`).join(' and ')
            : `o.? = ${name(move.to)}.?`;
    return `update ${name(move.to)} set ${move.columns.map(column => `${name(column)} = (select o.${name(column)} from ${name(from)} o where ${joined})`).join(', ')}`;
}
