import type { Database } from '@openbrod/migace-core';
import { rowWriter } from './test-rows.js';

/**
 * Values that a proof writes and looks for afterwards (M7.35-AC-01). A rolling upgrade drops a column in its phase
 * `finish`, and between the two phases the older version of the application still writes it. Where a part carries the
 * values of the column somewhere, by a copy in the phase `start`, the values that are written afterwards do not arrive,
 * and no comparison of schemas shows it. So a walk writes a value into the column that occurs nowhere else in the
 * database, three times: in a row that is there before the phase `start`, in a row that the older version adds after
 * it, and by a change of a row after it. After the phase `finish` it looks for the three in every column of every table.
 *
 * The search follows a value through these conversions: a text inside a longer text; a whole number in any type of
 * number or as a text of digits; a day in a time stamp, a time stamp in a day, and both as a text that begins with the
 * day. It does not follow a value that was computed with (a sum, a price in another unit), a text that was cut, changed
 * in case or encoded, a number inside a longer text, or a time stamp that was moved to another day by a time zone.
 * No value is written for a column of a type without room for a value of its own (a truth value, an enumeration, a
 * text of fewer than seven characters, a small number of fewer than three digits, an array, JSON, bytes), and for one
 * whose row the database refuses with the value: a column of a foreign key, a computed column, a check that the value
 * does not pass.
 */

export interface ProbedColumn {
    table: string;
    column: string;
}

/** What the proof needs of the type of a column to make a value for it. */
export interface ProbedType {
    /** The name of the base type: varchar, int4, date, … */
    base: string;
    /** The category of PostgreSQL: S string, N numeric, D date and time, U user-defined. */
    category: string;
    /** The longest text that the column takes. */
    length?: number;
    precision?: number;
    scale?: number;
}

/** A value of a proof: the expression that writes it, and how a text of another column shows that it arrived there. */
export type ProbeValue =
    | { kind: 'text', sql: string, token: string }
    | { kind: 'number', sql: string, number: number }
    | { kind: 'day', sql: string, day: string };

const TOKEN_LENGTH = 7;
const WHOLE_NUMBERS: Record<string, number> = { int2: 31000, int4: 7310000, int8: 7310000, float4: 7310000, float8: 7310000 };

/** The value with the number `count` for a column of this type; nothing for a type that has no room for a value of its own. */
export function probeValue(type: ProbedType, count: number): ProbeValue | undefined {
    if (type.category === 'S' && (type.length === undefined || type.length >= TOKEN_LENGTH)) {
        const token = `mgp${String(count).padStart(3, '0')}z`;
        return { kind: 'text', sql: `'${token}'`, token };
    }
    if (type.base === 'uuid') {
        const token = `7310${String(count).padStart(4, '0')}-0000-4000-8000-000000000000`;
        return { kind: 'text', sql: `'${token}'::uuid`, token };
    }
    if (type.base === 'numeric') {
        const digits = type.precision === undefined ? 7 : type.precision - (type.scale ?? 0);
        const start = digits >= 7 ? 7310000 : digits >= 5 ? 73000 : digits >= 3 ? 700 : undefined;
        return start === undefined || count >= 100 && digits < 7 ? undefined : { kind: 'number', sql: String(start + count), number: start + count };
    }
    if (type.base in WHOLE_NUMBERS && count < 1000) {
        const number = WHOLE_NUMBERS[type.base] + count;
        return { kind: 'number', sql: String(number), number };
    }
    if (type.base === 'date' || type.base === 'timestamp' || type.base === 'timestamptz') {
        const day = new Date(Date.UTC(2071, 0, 1 + count)).toISOString().slice(0, 10);
        return { kind: 'day', sql: type.base === 'date' ? `date '${day}'` : `timestamp '${day} 12:00:00'`, day };
    }
    return undefined;
}

/** Whether a value of some column, as a text, shows that the value of the proof arrived there. */
export function arrivedIn(value: ProbeValue, text: string): boolean {
    switch (value.kind) {
        case 'text': return text.includes(value.token);
        case 'number': return /^-?\d+(\.\d+)?$/.test(text) && Number(text) === value.number;
        case 'day': return text.startsWith(value.day);
    }
}

/** A column of whose values the older version loses some: what it writes between the phases does not arrive where the values go. */
export interface LostValues extends ProbedColumn {
    /** The part behind which the value of before the phase `start` was first found in another place; nothing where the last statements of a phase carried it. */
    part?: string;
    /** Where the value of before the phase `start` was found after the phase `finish`: `table.column`. */
    arrived: string[];
    /** What did not arrive of the two things written after the phase `start`. */
    missing: Array<'added' | 'changed'>;
}

export interface Probes {
    /** The tables into which a row of the proof was written. */
    tables: string[];
    /** After a part of a phase: notes the part behind which a value is first found in another place than its own. */
    afterPart(label: string): Promise<void>;
    /** After the phase `start`, as the older version: a new row with a value of its own, and a change of a row that was there. */
    writeBetween(): Promise<void>;
    /** After the phase `finish`: the columns whose value of before arrived somewhere while one that was written between the phases did not. */
    lost(): Promise<LostValues[]>;
}

interface Probe extends ProbedColumn {
    /** The value in a row that is there before the phase `start`. */
    before: ProbeValue;
    /** The value of a row that is there before the phase `start` and gets `changed` after it. */
    untouched: ProbeValue;
    added: ProbeValue;
    changed: ProbeValue;
    /** Whether the two writes after the phase `start` were made. */
    written: boolean;
    /**
     * Which of the two values the column held right after it was written. A trigger of the application can replace a
     * value as it is written, as one does that sets the time of the last change: the older version does not keep that
     * value either, so nobody can lose it.
     */
    kept: Array<'added' | 'changed'>;
    part?: string;
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;

const TYPES = `select a.attname as name, t.typname as base, t.typcategory as category,
    case when t.typname in ('varchar', 'bpchar') and a.atttypmod > 4 then a.atttypmod - 4 end as length,
    case when t.typname = 'numeric' and a.atttypmod > 4 then ((a.atttypmod - 4) >> 16) & 65535 end as precision,
    case when t.typname = 'numeric' and a.atttypmod > 4 then (a.atttypmod - 4) & 65535 end as scale
  from pg_attribute a join pg_type t on t.oid = a.atttypid
  where a.attrelid = to_regclass(quote_ident($1) || '.' || quote_ident($2)) and a.attnum > 0 and not a.attisdropped`;

/** How many values a column takes: before, untouched, added, changed. */
const VALUES_OF_A_COLUMN = 4;
/** How often other values are taken because the database has one of them already. */
const TRIES = 5;

/**
 * Writes the rows of before the phase `start` for the columns that the upgrade drops, with the columns that the
 * database has now, which are those of the older release. `knows` says which columns the older release has: after the
 * phase `start` a row is written with those alone.
 */
export async function probeValues(database: Database, schema: string, prefix: string, columns: ProbedColumn[], knows: (table: string, column: string) => boolean): Promise<Probes> {
    const tables = async () => (await database.query(
        'select c.relname as name from pg_class c where c.relnamespace = to_regnamespace(quote_ident($1)) and c.relkind in (\'r\', \'p\') and left(c.relname, length($2)) <> $2 order by c.relname',
        [schema, prefix])).map(row => String(row.name));
    /** Every text of every column of every table that could be one of the values: the place and the text. */
    const texts = async (values: ProbeValue[]): Promise<Array<{ place: string, text: string }>> => {
        const patterns = values.flatMap(value => (value.kind === 'text' ? [`%${value.token}%`] : value.kind === 'day' ? [`${value.day}%`] : []));
        const numbers = values.flatMap(value => (value.kind === 'number' ? [value.number] : []));
        const names = await tables();
        if (names.length === 0) {
            return [];
        }
        const condition = 'e.value like any($1::text[]) or case when e.value ~ \'^-?[0-9]+(\\.[0-9]+)?$\' then e.value::numeric = any($2::numeric[]) else false end';
        const found = await database.query(names.map(name =>
            `select ${`'${name.replace(/'/g, "''")}'`} as t, e.key as c, e.value as v from ${quoted(schema)}.${quoted(name)} migace_row, jsonb_each_text(to_jsonb(migace_row.*)) e where ${condition}`).join(' union all '),
        [patterns, numbers]);
        return found.map(row => ({ place: `${String(row.t)}.${String(row.c)}`, text: String(row.v) }));
    };
    const placesOf = (value: ProbeValue, found: Array<{ place: string, text: string }>) => [...new Set(found.filter(each => arrivedIn(value, each.text)).map(each => each.place))].sort();

    const typed: Array<ProbedColumn & { type: ProbedType }> = [];
    for (const { table, column } of columns) {
        const found = (await database.query(TYPES, [schema, table])).find(row => row.name === column);
        if (found) {
            typed.push({ table, column, type: {
                base: String(found.base), category: String(found.category),
                ...(found.length !== null ? { length: Number(found.length) } : {}),
                ...(found.precision !== null ? { precision: Number(found.precision), scale: Number(found.scale) } : {}),
            } });
        }
    }
    // Values that the database does not have yet: the search itself says so.
    let candidates: Probe[] = [];
    for (let attempt = 0; attempt < TRIES; attempt++) {
        let count = attempt * typed.length * VALUES_OF_A_COLUMN;
        candidates = typed.flatMap(({ table, column, type }) => {
            const [before, untouched, added, changed] = Array.from({ length: VALUES_OF_A_COLUMN }, () => probeValue(type, count++));
            return before && untouched && added && changed ? [{ table, column, before, untouched, added, changed, written: false, kept: [] }] : [];
        });
        const all = candidates.flatMap(each => [each.before, each.untouched, each.added, each.changed]);
        if (all.length === 0 || (await texts(all)).every(found => !all.some(value => arrivedIn(value, found.text)))) {
            break;
        }
        candidates = [];
    }

    const insert = async (probe: Probe, value: ProbeValue, limited: boolean): Promise<boolean> => {
        const writer = rowWriter(database, schema, limited ? knows : undefined);
        try {
            await writer.insert({ table: probe.table, fill: 'required', values: { [probe.column]: { sql: value.sql } } });
            await writer.complete();
            return true;
        } catch {
            // A row before the refused one may wait in a transaction: it ends here.
            await writer.complete().catch(() => undefined);
            return false;
        }
    };
    const probes: Probe[] = [];
    for (const probe of candidates) {
        // Both rows or none: a column that takes one value of a kind takes the next.
        if (await insert(probe, probe.before, false) && await insert(probe, probe.untouched, false)) {
            probes.push(probe);
        }
    }
    const own = (probe: Probe) => `${probe.table}.${probe.column}`;

    return {
        tables: [...new Set(probes.map(probe => probe.table))].sort(),
        async afterPart(label) {
            const open = probes.filter(probe => probe.part === undefined);
            if (open.length === 0) {
                return;
            }
            const found = await texts(open.map(probe => probe.before));
            for (const probe of open) {
                if (placesOf(probe.before, found).some(place => place !== own(probe))) {
                    probe.part = label;
                }
            }
        },
        async writeBetween() {
            for (const probe of probes) {
                if (!await insert(probe, probe.added, true)) {
                    continue;
                }
                try {
                    const column = quoted(probe.column);
                    const holds = async (value: ProbeValue) =>
                        (await database.query(`select exists (select 1 from ${quoted(schema)}.${quoted(probe.table)} where ${column} = ${value.sql}) as found`))[0].found === true;
                    if (await holds(probe.added)) {
                        probe.kept.push('added');
                    }
                    await database.query(`update ${quoted(schema)}.${quoted(probe.table)} set ${column} = ${probe.changed.sql} where ${column} = ${probe.untouched.sql}`);
                    if (await holds(probe.changed)) {
                        probe.kept.push('changed');
                    }
                    probe.written = true;
                } catch {
                    // The older version cannot change the row any more: the comparison of the schemas says what it lost.
                }
            }
        },
        async lost() {
            const written = probes.filter(probe => probe.written);
            if (written.length === 0) {
                return [];
            }
            const found = await texts(written.flatMap(probe => [probe.before, probe.added, probe.changed]));
            return written.flatMap((probe): LostValues[] => {
                const arrived = placesOf(probe.before, found).filter(place => place !== own(probe));
                const missing = probe.kept.filter(kind => placesOf(probe[kind], found).every(place => place === own(probe)));
                return arrived.length > 0 && missing.length > 0 ? [{ table: probe.table, column: probe.column, ...(probe.part !== undefined ? { part: probe.part } : {}), arrived, missing }] : [];
            });
        },
    };
}
