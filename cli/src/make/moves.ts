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
}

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
    return changes.map(change => {
        if (change.kind !== 'drop-column' && change.kind !== 'drop-table') {
            return change;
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
    if (move.created) {
        return toFrom ? of(from, toFrom.targetColumns) : [];
    }
    return toFrom && !fromTo ? [...of(from, toFrom.targetColumns), ...of(move.to, toFrom.columns)]
        : fromTo && !toFrom ? [...of(from, fromTo.columns), ...of(move.to, fromTo.targetColumns)] : [];
}

/**
 * A statement that copies the values of a move, as a proposal for the author. Into a new table it inserts the rows of
 * the old one; into a table that exists it sets the columns from the row of the old table that belongs to each row.
 * Which rows belong together says a foreign key between the two tables, where there is exactly one, in `after`, the
 * schema of `schema/`, or in `before`, the schema that the snippets reach. Otherwise the place is left open with `?`.
 */
export function copyProposal(from: string, move: Move, after: SchemaModel, before: SchemaModel): string {
    const names = (columns: string[]) => columns.map(name).join(', ');
    const { toFrom, fromTo } = joinOf(from, move, after, before);
    if (move.created) {
        const [into, select] = toFrom ? [[...toFrom.columns, ...move.columns], [...toFrom.targetColumns, ...move.columns]] : [move.columns, move.columns];
        return `insert into ${name(move.to)} (${names(into)}) select ${names(select)} from ${name(from)}`;
    }
    const joined = toFrom && !fromTo ? toFrom.columns.map((column, index) => `o.${name(toFrom.targetColumns[index])} = ${name(move.to)}.${name(column)}`).join(' and ')
        : fromTo && !toFrom ? fromTo.columns.map((column, index) => `o.${name(column)} = ${name(move.to)}.${name(fromTo.targetColumns[index])}`).join(' and ')
            : `o.? = ${name(move.to)}.?`;
    return `update ${name(move.to)} set ${move.columns.map(column => `${name(column)} = (select o.${name(column)} from ${name(from)} o where ${joined})`).join(', ')}`;
}
