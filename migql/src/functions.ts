/**
 * The functions a snippet may call, with what they do. Every supported database has all of them,
 * under this name or under another one that the generator knows.
 *
 * The same list is kept for people in `MIG-Ace-vault/migql/functions.md`.
 */
export const FUNCTIONS: Record<string, string> = {
    upper: 'upper(text): the text in upper case.',
    lower: 'lower(text): the text in lower case.',
    trim: 'trim(text): the text without spaces at its start and its end.',
    substring: 'substring(text, start, length): a piece of the text. The first character has the position 1.',
    length: 'length(text): the number of characters.',
    coalesce: 'coalesce(value, …): the first value that is not null.',
    days: 'days(number): a number of days, to add to a date or to subtract from it.',
    count: 'count(*): the number of rows of a subquery.',
    max: 'max(value): the largest value of a subquery.',
    min: 'min(value): the smallest value of a subquery.',
    sum: 'sum(value): the sum of the values of a subquery.',
};

/**
 * Other names of a function, for an author who knows them from another database. A call by an alias is the call
 * of the main function: the same generated SQL and the same checksum.
 *
 * An alias is never a function of the list, a key word, or a word of the part API.
 */
export const ALIASES: Record<string, string> = {
    len: 'length',
    char_length: 'length',
    substr: 'substring',
    nvl: 'coalesce',
    ifnull: 'coalesce',
    ucase: 'upper',
    lcase: 'lower',
};

/** The function that a written name calls, by its main name, or nothing for a name that is no function of MigQL. */
export function mainFunction(written: string): string | undefined {
    const name = written.toLowerCase();
    return Object.hasOwn(FUNCTIONS, name) ? name : Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined;
}

/** The aliases of a function, in the order of the list. */
export function aliasesOf(main: string): string[] {
    return Object.keys(ALIASES).filter(alias => ALIASES[alias] === main);
}
