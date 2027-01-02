import type { Column, SchemaModel } from './model.js';

/** A table with what matters for the order of its rows: the tables that its foreign keys point to. */
export interface Referring {
    name: string;
    references: Reference[];
}

/** A foreign key. It `waits` when a row can be inserted before the row it points to: empty, or checked at the end of a transaction. */
export interface Reference {
    name: string;
    target: string;
    waits: boolean;
}

/** Tables that refer to each other, or one that refers to itself, with the foreign keys that close the ring. */
export interface Ring {
    tables: string[];
    foreignKeys: string[];
}

/** A column in which a row can have no value: it may be empty, the database does not compute it, and its domain does not refuse empty values. */
export function canBeEmpty(column: Column, model: SchemaModel): boolean {
    return column.nullable && column.generated === undefined && !model.domains.some(domain => domain.name === column.type && !domain.nullable);
}

export function referringTables(model: SchemaModel): Referring[] {
    return model.tables.map(table => ({
        name: table.name,
        // An empty value in one column is enough: PostgreSQL then does not check the key.
        references: table.foreignKeys.map(key => ({
            name: key.name, target: key.target,
            waits: key.deferrable !== undefined || table.columns.some(column => key.columns.includes(column.name) && canBeEmpty(column, model)),
        })),
    }));
}

/**
 * The places of things in groups: things that need each other, directly or through others, are one group. `needs` has
 * for every thing the places that it needs. The groups stand in the order of their first member.
 */
export function connected(needs: Array<ReadonlySet<number>>): number[][] {
    const reaches = reached(needs);
    const groups: number[][] = [];
    needs.forEach((_, index) => {
        const group = groups.find(([first]) => reaches[first].has(index) && reaches[index].has(first));
        if (group) {
            group.push(index);
        } else {
            groups.push([index]);
        }
    });
    return groups;
}

/** For every thing, everything that it needs, directly or through others. */
function reached(needs: Array<ReadonlySet<number>>): Array<Set<number>> {
    return needs.map(direct => {
        const all = new Set(direct);
        // A set that grows while it is read gives the new members too.
        for (const each of all) {
            needs[each].forEach(further => all.add(further));
        }
        return all;
    });
}

function needsOf(tables: Referring[], counts: (reference: Reference) => boolean = () => true): Array<Set<number>> {
    return tables.map(table => new Set(table.references.filter(counts).map(reference => tables.findIndex(each => each.name === reference.target)).filter(place => place >= 0)));
}

/** The rings among the tables: every set of tables that reach each other over foreign keys, also one table that points to itself. */
export function ringsOf(tables: Referring[]): string[][] {
    const needs = needsOf(tables);
    return connected(needs).filter(([first, ...more]) => more.length > 0 || needs[first].has(first)).map(group => group.map(place => tables[place].name));
}

/**
 * The tables in an order in which every table comes after the tables that its foreign keys point to; where the keys
 * leave the choice, the given order stays. Inside a ring, foreign keys that can wait point to later tables. A ring in which none can wait
 * has no order: it is returned instead.
 */
export function insertOrder(tables: Referring[]): { tables: string[] } | { ring: Ring } {
    // A foreign key of a table to itself that cannot wait closes no ring: the first row refers to itself, as the root of a tree does that is its own parent.
    const mandatory = tables.map(table => ({ ...table, references: table.references.filter(reference => !reference.waits && reference.target !== table.name) }));
    const [closed] = ringsOf(mandatory);
    if (closed) {
        return { ring: {
            tables: closed,
            foreignKeys: mandatory.filter(table => closed.includes(table.name)).flatMap(table => table.references.filter(reference => closed.includes(reference.target)).map(reference => reference.name)),
        } };
    }
    const needs = needsOf(tables);
    const groups = connected(needs);
    const first = needsOf(mandatory);
    const placed: number[] = [];
    const isPlaced = (needed: ReadonlySet<number>, allowed: number[]) => [...needed].every(place => placed.includes(place) || allowed.includes(place));
    while (groups.length > 0) {
        const [group] = groups.splice(groups.findIndex(members => members.every(member => isPlaced(needs[member], members))), 1);
        const waiting = [...group];
        while (waiting.length > 0) {
            placed.push(...waiting.splice(waiting.findIndex(member => isPlaced(first[member], [])), 1));
        }
    }
    return { tables: placed.map(place => tables[place].name) };
}

/** A ring without a first row, for a message: which tables, which foreign keys, and what the author can do. No full stop at the end. */
export function ringText({ tables, foreignKeys }: Ring): string {
    const one = tables.length === 1;
    return `${one ? `the table ${tables[0]} refers to itself` : `the tables ${tables.join(', ')} refer to each other`} with the foreign key${foreignKeys.length === 1 ? '' : 's'} ${foreignKeys.join(', ')}, ` +
        `which can neither be empty nor be checked at the end of a transaction. No row can be the first. Let a column of ${one ? 'it' : 'one of them'} be empty, or make ${one ? 'it' : 'one'} deferrable`;
}
