/**
 * The families of types by which a column that goes and a column that comes may be one column under another name:
 * within a family PostgreSQL converts a value, so a rename that also changes the type keeps the values.
 * The names are those of the schema model.
 */
const FAMILIES: string[][] = [
    ['character varying', 'character', 'text', 'citext'],
    ['smallint', 'integer', 'bigint'],
    ['numeric', 'real', 'double precision'],
    ['date', 'timestamp without time zone', 'timestamp with time zone', 'time without time zone', 'time with time zone'],
];

/** Whether two types are the same type or of one family. */
export function ofOneFamily(one: string, other: string): boolean {
    return one === other || FAMILIES.some(family => family.includes(one) && family.includes(other));
}
