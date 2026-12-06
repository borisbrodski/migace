import type { Column } from '@migace/core';

/** The types that MigQL knows, by the name of PostgreSQL's catalog, and how MigQL writes them. */
const MIGQL_TYPES: Record<string, string> = {
    'bigint': 'bigint',
    'integer': 'integer',
    'numeric': 'numeric',
    'double precision': 'double precision',
    'character varying': 'varchar',
    'character': 'char',
    'text': 'text',
    'boolean': 'boolean',
    'date': 'date',
    'time without time zone': 'time',
    'time with time zone': 'timetz',
    'timestamp without time zone': 'timestamp',
    'timestamp with time zone': 'timestamptz',
};

/** The type of a column as MigQL writes it, such as `varchar(100)` or `numeric(12, 2)`; nothing for a type that MigQL does not know. */
export function migqlType(column: Column): string | undefined {
    const type = MIGQL_TYPES[column.type];
    if (type === undefined) {
        return undefined;
    }
    return column.typeDetails ? `${type}(${column.typeDetails.split(',').join(', ')})` : type;
}

/** The type of a column as PostgreSQL writes it: the precision of a time stands after its first word. */
export function postgresqlType(column: Column): string {
    if (!column.typeDetails) {
        return column.type;
    }
    const time = /^(time|timestamp) (with(?:out)? time zone)$/.exec(column.type);
    return time ? `${time[1]}(${column.typeDetails}) ${time[2]}` : `${column.type}(${column.typeDetails})`;
}

/**
 * A default as PostgreSQL stores it, written in MigQL so that PostgreSQL stores the same text again; nothing when
 * MigQL cannot say it. `'BRONZE'::character varying` is `'BRONZE'`: PostgreSQL adds the type of the column itself.
 */
export function migqlDefault(stored: string): string | undefined {
    if (/^\d+(\.\d+)?$/.test(stored) || stored === 'true' || stored === 'false' || stored === 'now()') {
        return stored;
    }
    const negative = /^'(-\d+(?:\.\d+)?)'::(?:smallint|integer|bigint|numeric)$/.exec(stored);
    if (negative) {
        return negative[1];
    }
    const text = /^('(?:[^']|'')*')::(?:character varying|text|character|bpchar)$/.exec(stored);
    if (text) {
        return text[1];
    }
    const moment = /^('(?:[^']|'')*')::(date|timestamp without time zone|timestamp with time zone)$/.exec(stored);
    if (moment) {
        return `${moment[2] === 'date' ? 'date' : moment[2] === 'timestamp with time zone' ? 'timestamptz' : 'timestamp'} ${moment[1]}`;
    }
    return /^CURRENT_(TIMESTAMP|DATE)$/.test(stored) ? stored.toLowerCase() : undefined;
}

/** Words that PostgreSQL reserves: as a name they stand in quotes. */
const RESERVED = new Set(['all', 'and', 'any', 'array', 'as', 'asc', 'both', 'case', 'cast', 'check', 'collate', 'column', 'constraint', 'create',
    'current_date', 'current_time', 'current_timestamp', 'current_user', 'default', 'desc', 'distinct', 'do', 'else', 'end', 'except', 'false',
    'fetch', 'for', 'foreign', 'from', 'grant', 'group', 'having', 'in', 'into', 'leading', 'limit', 'not', 'null', 'offset', 'on', 'only', 'or',
    'order', 'primary', 'references', 'returning', 'select', 'session_user', 'some', 'table', 'then', 'to', 'trailing', 'true', 'union', 'unique',
    'user', 'using', 'when', 'where', 'window', 'with']);

/** A name of the schema as SQL and MigQL write it: in quotes when it is not all lower case, or when it is a reserved word. */
export function name(written: string): string {
    return /^[a-z_][a-z0-9_]*$/.test(written) && !RESERVED.has(written) ? written : `"${written.replace(/"/g, '""')}"`;
}

/** A name as a slug: lower case, words separated by single dashes. */
export function slug(written: string): string {
    return written.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
