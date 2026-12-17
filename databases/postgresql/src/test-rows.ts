import type { Database, DatabaseRow, PlanTestRow } from '@migace/core';

/**
 * Test rows on PostgreSQL: one entry of `testdata` becomes one `insert`. A column that the entry does not give is filled
 * by the rules of M5.3: left to the database, empty, a row of the referenced table, or a generated value. A generated
 * value is plain and always the same, so that two proofs of a project give the same rows.
 */

/** PostgreSQL refused a test row. `hint` says what the author can do, where MIG-Ace knows it. */
export class RowRefused extends Error {
    constructor(message: string, readonly statement?: string, readonly hint?: string) {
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
    columns: string[];
    target: string;
    targetColumns: string[];
}

interface TableFacts {
    columns: ColumnFacts[];
    foreignKeys: ForeignKeyFacts[];
    /** Keys and unique constraints, each with its columns. */
    keys: string[][];
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

const LARGEST: Record<string, bigint> = { int2: 32767n, int4: 2147483647n, int8: 9223372036854775807n };

export function rowWriter(database: Database, schema: string): RowWriter {
    const named = new Map<string, DatabaseRow>();
    const taken = new Map<string, number>();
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
            foreignKeys: constraints.filter(each => each.kind === 'f')
                .map(each => ({ columns: each.columns as string[], target: String(each.target), targetColumns: each.target_columns as string[] })),
            keys: constraints.filter(each => each.kind === 'p' || each.kind === 'u').map(each => each.columns as string[]),
        };
    };

    /** The row of the referenced table with the smallest key, or the one at the place `nth` in turn, for every column of the foreign key. */
    const referenced = async (table: string, key: ForeignKeyFacts, column: string, nth = 0): Promise<Record<string, unknown>> => {
        const columns = key.targetColumns.map(quoted).join(', ');
        const rows = await database.query(`select ${columns} from ${quoted(schema)}.${quoted(key.target)} order by ${columns}`);
        const first = rows[nth % Math.max(rows.length, 1)];
        if (!first) {
            throw new RowRefused(`The table ${key.target} has no row for the column ${column} of ${table}. Add a row for it first.`);
        }
        return Object.fromEntries(key.columns.map((each, index) => [each, first[key.targetColumns[index]]]));
    };

    /** A value of the column that no row of the table has: it counts down from the largest value of the type, or ends with a number. */
    const unique = async (table: string, column: ColumnFacts, value: (count: number) => string): Promise<string> => {
        const counter = `${table}.${column.name}`;
        for (let count = taken.get(counter) ?? 0; ; count++) {
            const candidate = value(count);
            const [{ found }] = await database.query(`select exists (select 1 from ${quoted(schema)}.${quoted(table)} where ${quoted(column.name)} = ${candidate}) as found`);
            if (found !== true) {
                taken.set(counter, count + 1);
                return candidate;
            }
        }
    };

    return {
        async insert(row: RowRequest): Promise<DatabaseRow> {
            const moment = row.moment === 'before' ? 'before the snippet runs' : 'after the snippet ran';
            const table = await facts(row.table, moment);
            const number = ++rows;
            const missing = Object.keys(row.values).find(name => !table.columns.some(column => column.name === name));
            if (missing) {
                throw new RowRefused(`The table ${row.table} has no column ${missing} ${moment}.`);
            }
            const keyColumns = new Set(table.keys.map(key => key[0]));
            const parameters: unknown[] = [];
            const values = new Map<string, string>();
            const generated = new Set<string>();
            const parameter = (value: unknown) => `$${parameters.push(value)}`;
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
                    values.set(column.name, `${parameter((await referenced(row.table, key, column.name, 'nth' in given ? given.nth : 0))[column.name])}::${column.type}`);
                } else if (column.computed || (column.defaulted && (row.fill === 'all' || column.mandatory))) {
                    continue;
                } else if (row.fill === 'required' && !column.mandatory) {
                    values.set(column.name, 'null');
                } else if (key) {
                    values.set(column.name, `${parameter((await referenced(row.table, key, column.name))[column.name])}::${column.type}`);
                } else {
                    generated.add(column.name);
                    const plain = (count: number) => plainValue(column, row.table, row.fill, number, count);
                    values.set(column.name, keyColumns.has(column.name) ? await unique(row.table, column, plain) : plain(-1));
                }
            }
            const names = [...values.keys()];
            const sql = names.length === 0
                ? `insert into ${quoted(schema)}.${quoted(row.table)} default values returning *`
                : `insert into ${quoted(schema)}.${quoted(row.table)} (${names.map(quoted).join(', ')}) values (${names.map(name => values.get(name)).join(', ')}) returning *`;
            try {
                const [inserted] = await database.query(sql, parameters);
                if (row.name) {
                    named.set(row.name, inserted);
                }
                return inserted;
            } catch (error) {
                throw new RowRefused((error as Error).message, sql, await checkHint(database, schema, row.table, error, generated));
            }
        },
    };
}

/** The value of a column that the entry leaves to MIG-Ace. `count` is the place among the values of a key, or -1. */
function plainValue(column: ColumnFacts, table: string, fill: 'all' | 'required', row: number, count: number): string {
    const typed = (value: string) => `${literal(value)}::${column.type}`;
    const unique = count >= 0;
    if (column.category === 'A') {
        const element = { ...column, category: column.elementCategory!, kind: column.elementCategory === 'E' ? 'e' : column.kind, type: column.type.replace(/\[\]$/, '') };
        return fill === 'all' ? `array[${plainValue(element, table, fill, row, -1)}]::${column.type}` : `'{}'::${column.type}`;
    }
    if (column.kind === 'e') {
        return typed(column.label!);
    }
    if (column.category === 'S') {
        const number = unique ? String(count + 1) : '';
        const length = fill === 'all' ? column.length ?? 30 : 1;
        const room = Math.max(length - number.length, 1);
        return typed(column.name.repeat(Math.ceil(room / column.name.length)).slice(0, room) + number);
    }
    if (column.base in LARGEST) {
        return typed(String(unique ? LARGEST[column.base] - BigInt(count) : 1n));
    }
    switch (column.base) {
        case 'numeric': return typed(unique ? String(10 ** Math.min((column.precision ?? 18) - (column.scale ?? 0), 15) - 1 - count) : '1');
        case 'float4':
        case 'float8': return typed(String(unique ? 1_000_000_000 - count : 1));
        case 'bool': return typed(fill === 'all' ? 'true' : 'false');
        case 'date': return `${typed('2000-01-01')} + ${Math.max(count, 0)}`;
        case 'timestamp': return `${typed('2000-01-01 00:00:00')} + interval '${Math.max(count, 0)} seconds'`;
        case 'timestamptz': return `${typed('2000-01-01 00:00:00+00')} + interval '${Math.max(count, 0)} seconds'`;
        case 'time':
        case 'timetz': return typed('00:00:00');
        case 'uuid': return typed(`00000000-0000-4000-8000-${String(unique ? count + 1 : row).padStart(12, '0')}`);
        case 'json':
        case 'jsonb': return typed('{}');
        case 'bytea': return typed('\\x00');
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
    select c.contype as kind, (select r.relname::text from pg_class r where r.oid = c.confrelid) as target,
        array(select a.attname::text from unnest(c.conkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.i) as columns,
        array(select a.attname::text from unnest(c.confkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.i) as target_columns
    from pg_constraint c
    where c.conrelid = $1 and c.contype in ('p', 'u', 'f')
    order by c.conname`;

/** The columns that the database computes, as `table.column`. */
export async function computedColumns(database: Database, schema: string): Promise<Set<string>> {
    const rows = await database.query(`select c.relname as table_name, a.attname as column_name from pg_attribute a join pg_class c on c.oid = a.attrelid
        where c.relnamespace = quote_ident($1)::regnamespace and a.attgenerated <> '' and a.attnum > 0 and not a.attisdropped`, [schema]);
    return new Set(rows.map(row => `${String(row.table_name)}.${String(row.column_name)}`));
}
