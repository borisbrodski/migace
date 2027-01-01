import type { Column } from '@openbrod/migace-core';
import { writtenName } from '@openbrod/migace-migql';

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
    // The details stand after the first word of a time, and before the brackets of an array.
    const [, type, array] = /^(.*?)((?:\[\])*)$/.exec(column.type)!;
    const time = /^(time|timestamp) (with(?:out)? time zone)$/.exec(type);
    return `${time ? `${time[1]}(${column.typeDetails}) ${time[2]}` : `${type}(${column.typeDetails})`}${array}`;
}

/**
 * A default as PostgreSQL stores it, written in MigQL so that PostgreSQL stores the same text again; nothing when
 * MigQL cannot say it, as for `now()`, which PostgreSQL would not store again for `current_timestamp`.
 * `'BRONZE'::character varying` is `'BRONZE'`: PostgreSQL adds the type of the column itself.
 */
export function migqlDefault(stored: string): string | undefined {
    if (/^\d+(\.\d+)?$/.test(stored) || stored === 'true' || stored === 'false') {
        return stored;
    }
    if (stored === 'CURRENT_DATE' || stored === 'CURRENT_TIMESTAMP') {
        return stored.toLowerCase();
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
    return undefined;
}

/**
 * Whether an expression of PostgreSQL has a word that MigQL would read as the name of a column: `CURRENT_USER` and
 * its kind are values in SQL and names in MigQL. `CURRENT_DATE` and `CURRENT_TIMESTAMP` are values in both.
 */
export function hasSqlValueWord(expression: string): boolean {
    return /\b(CURRENT_(TIME|USER|ROLE|CATALOG|SCHEMA)|LOCALTIME|LOCALTIMESTAMP|SESSION_USER|SYSTEM_USER|USER)\b/.test(expression);
}

/** A name of the schema as SQL and MigQL write it: in quotes when either would read it differently without them. */
export const name = writtenName;

/** Whether a text is a slug, the name of a snippet or a part: lower-case letters and digits, words separated by single dashes. */
export function isSlug(text: string): boolean {
    return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text);
}

/** Whether a text can be the name of a part: a slug that begins with a letter, as MigQL reads the name of a part. */
export function isPartSlug(text: string): boolean {
    return isSlug(text) && /^[a-z]/.test(text);
}

/** A slug as the name of a part: one that begins with a digit, as the slug of a table "2fa_token" does, gets a word before it. */
export function partSlug(written: string): string {
    return /^[0-9]/.test(written) ? `the-${written}` : written;
}

/** A name as a slug: lower case, words separated by single dashes. */
export function slug(written: string): string {
    return written.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
