/**
 * The types that MigQL knows: the names of standard SQL, and the short names as aliases. Their names are not
 * case-sensitive: `VARCHAR(20)` and `varchar(20)` are the same type. A type name that is not in this list is the
 * exact name of a type of the schema, such as an enumeration.
 *
 * The same list is kept for people in `MIG-Ace-vault/migql/types.md`.
 */
export interface KnownType {
    meaning: string;
    /** Other names of the same type. */
    aliases: string[];
    /** How the generated SQL writes it. */
    postgresql: string;
}

export const TYPES: Record<string, KnownType> = {
    'bigint': { meaning: 'a whole number of 64 bits', aliases: ['int8'], postgresql: 'bigint' },
    'integer': { meaning: 'a whole number of 32 bits', aliases: ['int', 'int4'], postgresql: 'integer' },
    'numeric': { meaning: 'a number with a fixed precision and scale: numeric(12, 2)', aliases: ['decimal'], postgresql: 'numeric' },
    'double precision': { meaning: 'a floating-point number of 64 bits', aliases: ['float8'], postgresql: 'double precision' },
    'character varying': { meaning: 'a text up to a length: character varying(200)', aliases: ['varchar'], postgresql: 'varchar' },
    'character': { meaning: 'a text of a fixed length: character(3)', aliases: ['char'], postgresql: 'char' },
    'text': { meaning: 'a text of any length', aliases: [], postgresql: 'text' },
    'boolean': { meaning: 'true or false', aliases: ['bool'], postgresql: 'boolean' },
    'date': { meaning: 'a day', aliases: [], postgresql: 'date' },
    'time without time zone': { meaning: 'a time of day', aliases: ['time'], postgresql: 'time' },
    'time with time zone': { meaning: 'a time of day with its time zone', aliases: ['timetz'], postgresql: 'timetz' },
    'timestamp without time zone': { meaning: 'a day and a time, without a time zone', aliases: ['timestamp'], postgresql: 'timestamp' },
    'timestamp with time zone': { meaning: 'a moment: a day and a time, stored in UTC', aliases: ['timestamptz'], postgresql: 'timestamptz' },
};

const BY_NAME = new Map(Object.entries(TYPES).flatMap(([name, type]) => [name, ...type.aliases].map(written => [written, type.postgresql])));

/** The form of PostgreSQL of a type of the list, found by its name or an alias whatever its case; nothing for any other name. */
export function knownType(written: string): string | undefined {
    return BY_NAME.get(written.toLowerCase().replace(/\s+/g, ' '));
}

const STANDARD_BY_NAME = new Map(Object.entries(TYPES).flatMap(([name, type]) => [name, ...type.aliases].map(written => [written, name])));

/** The name of standard SQL of a type of the list, as PostgreSQL's catalogue shows it; nothing for any other name. */
export function knownStandardName(written: string): string | undefined {
    return STANDARD_BY_NAME.get(written.toLowerCase().replace(/\s+/g, ' '));
}
