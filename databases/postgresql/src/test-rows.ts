import { type Database, type DatabaseRow, insertOrder, type PlanTestRow, referringTables, ringsOf, ringText, type SchemaModel } from '@openbrod/migace-core';
import { PostgresqlSchemaReader } from './schema-reader.js';

/**
 * Test rows on PostgreSQL: one entry of `testdata` becomes one `insert`. A column that the entry does not give is filled
 * by the rules of M5.3: left to the database, empty, a row of the referenced table, or a generated value. A generated
 * value is plain and always the same, so that two proofs of a project give the same rows.
 *
 * In a ring of foreign keys the row to point to may not be there yet. Then the reference waits: the row is inserted with
 * the reference empty, or, when it is mandatory and deferrable, with a value that points nowhere, in a transaction that
 * checks the key at its end. `complete()` sets it.
 */

/** PostgreSQL refused a test row. `hint` says what the author can do, where MIG-Ace knows it. */
export class RowRefused extends Error {
    /** `row` is set when the row was inserted and only its references were refused. */
    constructor(message: string, readonly statement?: string, readonly hint?: string, readonly row?: RowRequest) {
        super(message);
    }
}

/**
 * A row to insert: an entry of a snippet, or a row that `mig baseline` asks for. `any` with `nth` takes the referenced
 * rows in turn, in the order of their keys, so that the rows of an LLM spread over them.
 */
export type RowRequest = Pick<PlanTestRow, 'table' | 'fill'> & Partial<Pick<PlanTestRow, 'name' | 'moment'>> & {
    values: Record<string, PlanTestRow['values'][string] | { any: true, nth: number }>;
};

export interface RowWriter {
    /** Inserts the row and returns it as the database stored it. */
    insert(row: RowRequest): Promise<DatabaseRow>;
    /** Sets the references that wait, after the last row of a group. Until then a transaction may be open. */
    complete(): Promise<void>;
    /** The columns of a row that this writer inserted whose values no entry gave: MIG-Ace made them, or chose the row that they refer to. */
    generatedIn(inserted: DatabaseRow): string[];
}

/** A row with references that wait. */
interface Waiting {
    row: RowRequest;
    table: TableFacts;
    inserted: DatabaseRow;
    references: Array<{ key: ForeignKeyFacts, nth: number }>;
}

interface ColumnFacts {
    name: string;
    /** The type as format_type writes it. */
    type: string;
    /** The kind of type: b base, e enum, d domain; and the category of PostgreSQL: S string, N numeric, A array, … */
    kind: string;
    category: string;
    /** The category of the element of an array. */
    elementCategory?: string;
    /** The name of the base type: varchar, int4, …; for an array, of its element. */
    base: string;
    mandatory: boolean;
    defaulted: boolean;
    computed: boolean;
    length?: number;
    precision?: number;
    scale?: number;
    /** The first label of an enumeration. */
    label?: string;
}

interface ForeignKeyFacts {
    name: string;
    columns: string[];
    target: string;
    targetColumns: string[];
}

/** A condition on a row, with its parameters. */
interface Condition {
    sql: string;
    parameters: unknown[];
}

interface TableFacts {
    columns: ColumnFacts[];
    foreignKeys: ForeignKeyFacts[];
    /** Keys and unique constraints, each with its columns. */
    keys: string[][];
    /** The columns that a check constraint of the table names. */
    checked: Set<string>;
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Whether an entry gives the value itself, and does not leave it to a row of the referenced table. */
const isValue = (given: RowRequest['values'][string] | undefined) => given !== undefined && !('any' in given);

const LARGEST: Record<string, bigint> = { int2: 32767n, int4: 2147483647n, int8: 9223372036854775807n };

/**
 * `wanted` is `schema/`, for a row that a walk of the proof writes between the two phases of a rolling upgrade. Such a
 * row keeps the rules of `schema/`, also those that the database does not have yet: a foreign key that a part of the
 * phase `finish` adds counts from the start, and a table that a generated value refers to gets a row first where it
 * has none. Without it a row is one of the author's own snippet, and a table without a row to refer to is refused,
 * with the way out.
 */
export function rowWriter(database: Database, schema: string, knows: (table: string, column: string) => boolean = () => true, wanted?: SchemaModel): RowWriter {
    const named = new Map<string, DatabaseRow>();
    const made = new WeakMap<DatabaseRow, string[]>();
    /** The tables for which a row is being made because another row refers to them: a ring of such tables has an end. */
    const making = new Set<string>();
    const taken = new Map<string, number>();
    const waiting: Waiting[] = [];
    let transaction = false;
    let rows = 0;

    const facts = async (table: string, moment: string): Promise<TableFacts> => {
        const [found] = await database.query('select to_regclass(quote_ident($1) || \'.\' || quote_ident($2))::oid as oid', [schema, table]);
        if (found.oid === null) {
            throw new RowRefused(`The table ${table} does not exist ${moment}.`);
        }
        const columns = await database.query(COLUMNS, [found.oid]);
        const constraints = await database.query(CONSTRAINTS, [found.oid]);
        return {
            columns: columns.map(column => ({
                name: String(column.name), type: String(column.type), kind: String(column.kind), category: String(column.category), base: String(column.base),
                mandatory: column.mandatory === true, defaulted: column.defaulted === true, computed: column.computed === true,
                ...(column.length !== null ? { length: Number(column.length) } : {}),
                ...(column.precision !== null ? { precision: Number(column.precision), scale: Number(column.scale) } : {}),
                ...(column.label !== null ? { label: String(column.label) } : {}),
                ...(column.element_category !== null ? { elementCategory: String(column.element_category) } : {}),
            })),
            foreignKeys: withThoseOfSchema(table, constraints.filter(each => each.kind === 'f')
                .map(each => ({ name: String(each.name), columns: each.columns as string[], target: String(each.target), targetColumns: each.target_columns as string[] })),
            await tablesNow()),
            keys: constraints.filter(each => each.kind === 'p' || each.kind === 'u').map(each => each.columns as string[]),
            checked: new Set(constraints.filter(each => each.kind === 'c').flatMap(each => each.columns as string[])),
        };
    };

    const tablesNow = async (): Promise<Set<string>> => new Set(wanted === undefined ? []
        : (await database.query('select c.relname as name from pg_class c where c.relnamespace = to_regnamespace(quote_ident($1)) and c.relkind in (\'r\', \'p\')', [schema])).map(row => String(row.name)));

    /**
     * The foreign keys of a table as the database has them, and those that only `schema/` has yet, where the database has
     * the table that they refer to. A key whose column the table lacks is never asked for: a row has the columns of its table.
     */
    const withThoseOfSchema = (table: string, has: ForeignKeyFacts[], tables: Set<string>): ForeignKeyFacts[] => {
        const same = (a: ForeignKeyFacts, b: ForeignKeyFacts) => a.target === b.target && a.columns.join('\n') === b.columns.join('\n');
        const more = (wanted?.tables.find(each => each.name === table)?.foreignKeys ?? [])
            .map((key): ForeignKeyFacts => ({ name: key.name, columns: key.columns, target: key.target, targetColumns: key.targetColumns }))
            .filter(key => !has.some(each => same(each, key)) && tables.has(key.target));
        return [...has, ...more];
    };

    /**
     * The row of the referenced table with the smallest key, or the one at the place `nth` in turn, for every column of
     * the foreign key. `except` is a condition for a row that comes last, after all others.
     */
    const referenced = async (table: string, key: ForeignKeyFacts, column: string, nth = 0, except?: Condition): Promise<Record<string, unknown>> => {
        const columns = key.targetColumns.map(quoted).join(', ');
        const last = except ? `(${except.sql}), ` : '';
        const read = () => database.query(`select ${columns} from ${quoted(schema)}.${quoted(key.target)} order by ${last}${columns}`, except?.parameters);
        let rows = await read();
        if (rows.length === 0 && wanted !== undefined && key.target !== table && !making.has(key.target)) {
            // A row of a walk refers to a table without a row: the smallest row that the table takes is made first.
            making.add(key.target);
            try {
                await insert({ table: key.target, fill: 'required', values: {} });
            } finally {
                making.delete(key.target);
            }
            rows = await read();
        }
        const first = rows[nth % Math.max(rows.length, 1)];
        if (!first) {
            throw new RowRefused(`The table ${key.target} has no row for the column ${column} of ${table}. Add a row for it first.`);
        }
        return Object.fromEntries(key.columns.map((each, index) => [each, first[key.targetColumns[index]]]));
    };

    /** A value of the column that no row of the table has: it counts down from the largest value of the type, or ends with a number. */
    const unique = async (table: string, column: ColumnFacts, value: (count: number) => string): Promise<string> => {
        const counter = `${table}.${column.name}`;
        let before: string | undefined;
        for (let count = taken.get(counter) ?? 0; ; count++) {
            const candidate = value(count);
            // A type with one made-up value, such as an enum or a boolean: the next value is the one that the table has.
            if (candidate === before) {
                throw new RowRefused(`The table ${table} has a row with the one value that MIG-Ace makes up for the column ${column.name} (${column.type}), `
                    + `and a key or a unique rule of the table takes each value once. Give ${column.name} a value in the entry, under "row:".`);
            }
            before = candidate;
            const [{ found }] = await database.query(`select exists (select 1 from ${quoted(schema)}.${quoted(table)} where ${quoted(column.name)} = ${candidate}) as found`);
            if (found !== true) {
                taken.set(counter, count + 1);
                return candidate;
            }
        }
    };

    const hasNoRow = async (table: string): Promise<boolean> =>
        (await database.query(`select exists (select 1 from ${quoted(schema)}.${quoted(table)}) as found`))[0].found !== true;

    /**
     * Whether the foreign key of a new row waits for a row to point to: its target has no row, and both are tables of a
     * ring that is closed by this key. A key that may be empty or is deferrable can wait.
     */
    const waits = async (table: string, key: ForeignKeyFacts): Promise<boolean> => {
        const [{ found }] = await database.query(`select exists (select 1 from ${quoted(schema)}.${quoted(key.target)}) as found`);
        if (found === true) {
            return false;
        }
        const tables = referringTables(await new PostgresqlSchemaReader((sql, parameters) => database.query(sql, parameters), { schema }).read());
        const ring = ringsOf(tables).find(each => each.includes(table) && each.includes(key.target));
        if (!ring) {
            return false;
        }
        const order = insertOrder(tables.filter(each => ring.includes(each.name)));
        if ('ring' in order && order.ring.foreignKeys.includes(key.name)) {
            throw new RowRefused(`No row of ${table} can be inserted: ${ringText(order.ring)}.`);
        }
        return tables.find(each => each.name === table)!.references.find(each => each.name === key.name)!.waits;
    };

    /** Sends a statement that PostgreSQL may refuse. In an open transaction, the statements before it stay. */
    const tried = async (sql: string, parameters: unknown[]): Promise<DatabaseRow[]> => {
        if (!transaction) {
            return database.query(sql, parameters);
        }
        await database.send('savepoint migace_row');
        try {
            return await database.query(sql, parameters);
        } catch (error) {
            await database.send('rollback to savepoint migace_row');
            throw error;
        }
    };

    /** Sets the references of a row that waited. */
    const setReferences = async ({ row, table, inserted, references }: Waiting): Promise<void> => {
        const identity = table.keys.find(key => key.every(column => inserted[column] !== null));
        if (!identity) {
            throw new RowRefused(`A row of ${row.table} refers to a row that comes later, and it has no key by which it can be found again.`);
        }
        const typeOf = (name: string) => table.columns.find(column => column.name === name)!.type;
        const itself = (parameters: unknown[]): Condition =>
            ({ sql: identity.map(column => `${quoted(column)} = $${parameters.push(inserted[column])}::${typeOf(column)}`).join(' and '), parameters });
        const values: Record<string, unknown> = {};
        for (const { key, nth } of references) {
            Object.assign(values, await referenced(row.table, key, key.columns[0], nth, key.target === row.table ? itself([]) : undefined));
        }
        const parameters: unknown[] = [];
        const assignments = Object.entries(values).map(([column, value]) => `${quoted(column)} = $${parameters.push(value)}::${typeOf(column)}`);
        const sql = `update ${quoted(schema)}.${quoted(row.table)} set ${assignments.join(', ')} where ${itself(parameters).sql} returning *`;
        try {
            const [updated] = await database.query(sql, parameters);
            if (row.name) {
                named.set(row.name, updated);
            }
        } catch (error) {
            throw new RowRefused((error as Error).message, sql);
        }
    };

    const insert = async (row: RowRequest): Promise<DatabaseRow> => inserted(row);

    return {
        generatedIn: row => made.get(row) ?? [],
        async complete() {
            const all = waiting.splice(0);
            let current = all[0];
            try {
                for (const each of all) {
                    current = each;
                    await setReferences(each);
                }
                if (transaction) {
                    // Checks the deferred keys.
                    await database.send('commit');
                }
            } catch (error) {
                if (transaction) {
                    await database.send('rollback');
                }
                throw new RowRefused((error as Error).message, (error as RowRefused).statement, undefined, current?.row);
            } finally {
                transaction = false;
            }
        },
        insert,
    };

    async function inserted(row: RowRequest): Promise<DatabaseRow> {
        {
            const moment = row.moment === 'before' ? 'before the snippet runs' : 'after the snippet ran';
            const table = await facts(row.table, moment);
            const number = ++rows;
            // The number of the row in its table, whoever wrote the rows before: a generated value carries it, so that the row of
            // a baseline and the row of a later snippet are not equal in every column, and a later unique rule does not meet them.
            const [{ there }] = await database.query(`select count(*)::integer as there from ${quoted(schema)}.${quoted(row.table)}`);
            const nth = Number(there) + 1;
            const missing = Object.keys(row.values).find(name => !table.columns.some(column => column.name === name));
            if (missing) {
                throw new RowRefused(`The table ${row.table} has no column ${missing} ${moment}.`);
            }
            // The column that makes a key another one in each row: its first column that refers to nothing, because a
            // column of a foreign key takes the row that is there. A key of foreign keys alone has none.
            const refers = new Set(table.foreignKeys.flatMap(key => key.columns));
            const keyColumns = new Set(table.keys.flatMap(key => key.filter(column => !refers.has(column)).slice(0, 1)));
            const parameters: unknown[] = [];
            const values = new Map<string, string>();
            const generated = new Set<string>();
            /** The columns of a foreign key for which MIG-Ace chose the row to refer to. */
            const chosen = new Set<string>();
            const parameter = (value: unknown) => `$${parameters.push(value)}`;
            const plainOf = async (column: ColumnFacts) => {
                // A column that a check names keeps one value for every row: which values the check allows is not known here, and
                // the value without a number is the one that the rows of a project have passed their checks with.
                const plain = (count: number) => plainValue(column, row.table, row.fill, number, count, table.checked.has(column.name) ? undefined : nth);
                return keyColumns.has(column.name) ? unique(row.table, column, plain) : plain(-1);
            };
            const late = new Map<ForeignKeyFacts, { nth: number, optional: boolean }>();
            /** The columns of a foreign key of the table to itself, each with the column of the same row that it refers to. */
            const own = new Map<string, string>();
            const reference = async (key: ForeignKeyFacts, column: ColumnFacts, nth = 0): Promise<string> => {
                const open = key.columns.map(name => table.columns.find(each => each.name === name)!).filter(each => !each.mandatory);
                if (late.has(key) || (key.columns.every(name => !isValue(row.values[name])) && await waits(row.table, key))) {
                    late.set(key, { nth, optional: open.length > 0 });
                    return open.includes(column) ? 'null' : plainOf(column);
                }
                // The first row of a table whose foreign key to itself cannot wait refers to itself, as the root of a tree does
                // that is its own parent: its column takes the value of the column that it refers to, which is set below.
                if (key.target === row.table && key.columns.every(name => !isValue(row.values[name])) && await hasNoRow(row.table)) {
                    own.set(column.name, key.targetColumns[key.columns.indexOf(column.name)]);
                    return 'null';
                }
                return `${parameter((await referenced(row.table, key, column.name, nth))[column.name])}::${column.type}`;
            };
            for (const column of table.columns) {
                const given = row.values[column.name];
                const key = table.foreignKeys.find(each => each.columns.includes(column.name));
                if (given && 'sql' in given) {
                    values.set(column.name, given.sql);
                } else if (given && 'row' in given) {
                    const source = named.get(given.row);
                    values.set(column.name, `${parameter(source?.[given.column])}::${column.type}`);
                } else if (given) {
                    if (!key) {
                        throw new RowRefused(`"any" stands for a row of the referenced table, and the column ${column.name} of ${row.table} has no foreign key.`);
                    }
                    values.set(column.name, await reference(key, column, 'nth' in given ? given.nth : 0));
                } else if (!knows(row.table, column.name) || column.computed || (column.defaulted && (row.fill === 'all' || column.mandatory))) {
                    // A column that the writer of the row does not know is left to the database, like one that the database fills.
                    continue;
                } else if (row.fill === 'required' && !column.mandatory) {
                    values.set(column.name, 'null');
                } else if (key) {
                    chosen.add(column.name);
                    values.set(column.name, await reference(key, column));
                } else {
                    generated.add(column.name);
                    values.set(column.name, await plainOf(column));
                }
            }
            for (const [column, referredTo] of own) {
                const value = values.get(referredTo);
                if (value === undefined) {
                    throw new RowRefused(`The first row of ${row.table} has to refer to itself, and the database gives the value of ${referredTo} only when the row is there. Give ${referredTo} a value in the entry, under "row:".`);
                }
                values.set(column, value);
            }
            const names = [...values.keys()];
            const sql = names.length === 0
                ? `insert into ${quoted(schema)}.${quoted(row.table)} default values returning *`
                : `insert into ${quoted(schema)}.${quoted(row.table)} (${names.map(quoted).join(', ')}) values (${names.map(name => values.get(name)).join(', ')}) returning *`;
            if (!transaction && [...late.values()].some(each => !each.optional)) {
                await database.send('begin');
                await database.send('set constraints all deferred');
                transaction = true;
            }
            try {
                const [inserted] = await tried(sql, parameters);
                made.set(inserted, table.columns.map(column => column.name).filter(name => generated.has(name) || chosen.has(name)));
                if (row.name) {
                    named.set(row.name, inserted);
                }
                // A minimal row keeps what may be empty empty, unless the entry asks for a row.
                const references = [...late].filter(([key, { optional }]) => !optional || row.fill === 'all' || key.columns.some(column => row.values[column] !== undefined)).map(([key, { nth }]) => ({ key, nth }));
                if (references.length > 0) {
                    waiting.push({ row, table, inserted, references });
                }
                return inserted;
            } catch (error) {
                throw new RowRefused((error as Error).message, sql, await checkHint(database, schema, row.table, error, generated));
            }
        }
    }
}

/** The value of a column that the entry leaves to MIG-Ace. `count` is the place among the values of a key, or -1. */
function plainValue(column: ColumnFacts, table: string, fill: 'all' | 'required', row: number, count: number, nth: number | undefined): string {
    const typed = (value: string) => `${literal(value)}::${column.type}`;
    const unique = count >= 0;
    if (column.category === 'A') {
        const element = { ...column, category: column.elementCategory!, kind: column.elementCategory === 'E' ? 'e' : column.kind, type: column.type.replace(/\[\]$/, '') };
        return fill === 'all' ? `array[${plainValue(element, table, fill, row, -1, nth)}]::${column.type}` : `'{}'::${column.type}`;
    }
    if (column.kind === 'e') {
        return typed(column.label!);
    }
    if (column.category === 'S') {
        // The place among the values of a key, or the number of the row: the text ends with it, within the length of the column.
        const number = unique ? String(count + 1) : nth === undefined ? '' : String(nth);
        const length = fill === 'all' ? column.length ?? 30 : Math.min(column.length ?? number.length + 1, number.length + 1);
        const room = Math.max(length - number.length, unique || nth === undefined ? 1 : 0);
        return typed((column.name.repeat(Math.ceil(room / column.name.length)).slice(0, room) + number).slice(-Math.max(length, 1)));
    }
    if (column.base in LARGEST) {
        return typed(String(unique ? LARGEST[column.base] - BigInt(count) : BigInt(nth ?? 1) % LARGEST[column.base]));
    }
    switch (column.base) {
        case 'numeric': return typed(String(unique ? 10 ** Math.min((column.precision ?? 18) - (column.scale ?? 0), 15) - 1 - count
            : (((nth ?? 1) - 1) % Math.max(10 ** Math.min((column.precision ?? 18) - (column.scale ?? 0), 15) - 1, 1)) + 1));
        case 'float4':
        case 'float8': return typed(String(unique ? 1_000_000_000 - count : nth ?? 1));
        case 'bool': return typed(fill === 'all' ? 'true' : 'false');
        case 'date': return `${typed('2000-01-01')} + ${unique ? count : (nth ?? 1) - 1}`;
        case 'timestamp': return `${typed('2000-01-01 00:00:00')} + interval '${unique ? count : (nth ?? 1) - 1} seconds'`;
        case 'timestamptz': return `${typed('2000-01-01 00:00:00+00')} + interval '${unique ? count : (nth ?? 1) - 1} seconds'`;
        case 'time':
        case 'timetz': return `${typed('00:00:00')} + interval '${((nth ?? 1) - 1) % 86400} seconds'`;
        case 'uuid': return typed(`00000000-0000-4000-8000-${String(unique ? count + 1 : nth ?? row).padStart(12, '0')}`);
        case 'json':
        case 'jsonb': return typed(unique ? `{"n": ${count + 1}}` : '{}');
        case 'bytea': return typed(unique ? `\\x${(count + 1).toString(16).padStart(8, '0')}` : '\\x00');
        // The type of one byte of PostgreSQL's catalogs, which is written "char": a letter.
        case 'char': return typed(String.fromCharCode(97 + (unique ? count % 26 : 0)));
        // A real large object, as Hibernate writes one for a @Lob: a number that names none is proven by a cast that keeps the
        // number and loses the content, and stops the conversion that reads it. Each call makes an object of its own.
        case 'oid': return `lo_from_bytea(0, convert_to(${literal(column.name)}, 'UTF8'))`;
        default:
            throw new RowRefused(`The column ${column.name} of ${table} has the type ${column.type}, for which no value is generated. Give a value in the entry.`);
    }
}

/** For a check constraint that refused a generated value: which column, and what the author can do. */
async function checkHint(database: Database, schema: string, table: string, error: unknown, generated: ReadonlySet<string>): Promise<string | undefined> {
    const { code, constraint } = error as { code?: string, constraint?: string };
    if (code !== '23514' || !constraint) {
        return undefined;
    }
    const columns = (await database.query(`select a.attname as name from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
        where c.conname = $1 and c.conrelid = (quote_ident($2) || '.' || quote_ident($3))::regclass`, [constraint, schema, table])).map(row => String(row.name)).filter(name => generated.has(name));
    return columns.length === 0 ? undefined
        : `The check constraint ${constraint} refused the generated value of ${columns.join(', ')}: give ${columns.length === 1 ? 'this column' : 'these columns'} a value in the entry.`;
}

const COLUMNS = `
    select a.attname as name, format_type(a.atttypid, a.atttypmod) as type, t.typtype as kind, coalesce(b.typcategory, t.typcategory) as category,
        coalesce(e.typname, b.typname, t.typname) as base, e.typcategory as element_category, a.attnotnull or (t.typtype = 'd' and t.typnotnull) as mandatory, (a.atthasdef and a.attgenerated = '') or a.attidentity <> '' as defaulted, a.attgenerated <> '' as computed,
        case when coalesce(e.typname, b.typname, t.typname) in ('varchar', 'bpchar') and a.atttypmod > 4 then a.atttypmod - 4 end as length,
        case when coalesce(b.typname, t.typname) = 'numeric' and a.atttypmod > 4 then ((a.atttypmod - 4) >> 16) & 65535 end as precision,
        case when coalesce(b.typname, t.typname) = 'numeric' and a.atttypmod > 4 then (a.atttypmod - 4) & 65535 end as scale,
        (select l.enumlabel from pg_enum l where l.enumtypid = coalesce(e.oid, t.oid) order by l.enumsortorder limit 1) as label
    from pg_attribute a
    join pg_type t on t.oid = a.atttypid
    left join pg_type b on b.oid = t.typbasetype and t.typtype = 'd'
    left join pg_type e on e.oid = t.typelem and t.typcategory = 'A'
    where a.attrelid = $1 and a.attnum > 0 and not a.attisdropped
    order by a.attnum`;

const CONSTRAINTS = `
    select c.conname as name, c.contype as kind, (select r.relname::text from pg_class r where r.oid = c.confrelid) as target,
        array(select a.attname::text from unnest(c.conkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.i) as columns,
        array(select a.attname::text from unnest(c.confkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.i) as target_columns
    from pg_constraint c
    where c.conrelid = $1 and c.contype in ('p', 'u', 'f', 'c')
    order by c.conname`;

/** The columns that the database computes, as `table.column`. */
export async function computedColumns(database: Database, schema: string): Promise<Set<string>> {
    const rows = await database.query(`select c.relname as table_name, a.attname as column_name from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = quote_ident($1)::regnamespace and a.attgenerated <> '' and a.attnum > 0 and not a.attisdropped`, [schema]);
    return new Set(rows.map(row => `${String(row.table_name)}.${String(row.column_name)}`));
}
