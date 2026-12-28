/**
 * In a project with rolling upgrades, a part of the phase `start` runs while the application writes. A statement of
 * MigQL that builds an index there is generated in the form that lets it write. Native SQL is sent as it is written,
 * so an editor looks at its words: does it build an index, or a constraint with an index, in the way that holds every
 * write to the table up until the index is there?
 *
 * The words are read without a parser of SQL, which an editor does not have at hand for every key: comments and texts
 * go first, and then the first words say what the statement is. That is enough for a warning.
 */

/** The statement without what could hold its words by chance: comments, texts in quotes and in dollar quotes, names in double quotes. */
function wordsOf(sql: string): string {
    return sql
        .replace(/--[^\n]*/g, ' ')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/\$([A-Za-z_]\w*)?\$[\s\S]*?\$\1\$/g, " '' ")
        .replace(/'(?:[^']|'')*'/g, " '' ")
        .replace(/"(?:[^"]|"")*"/g, ' name ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

/** What a statement of native SQL builds under a lock that holds writes up: `an index`, `a unique constraint` or `a primary key`. Nothing for every other statement. */
export function indexThatHoldsWritesUp(sql: string): 'an index' | 'a unique constraint' | 'a primary key' | undefined {
    const words = wordsOf(sql);
    if (/^create (unique )?index (?!concurrently\b)/.test(words)) {
        return 'an index';
    }
    // A constraint that takes an index which is there needs the table for a moment only. Only a change of a table
    // adds something: a new table, which has the same words without "add", has no rows and nobody who writes to it.
    if (/ using index /.test(`${words} `)) {
        return undefined;
    }
    if (/ add (constraint \S+ )?primary key\b/.test(words) || / add (column )?(?!constraint\b)\S+ [^,]*\bprimary key\b/.test(words)) {
        return 'a primary key';
    }
    if (/ add (constraint \S+ )?unique\b/.test(words) || / add (column )?(?!constraint\b)\S+ [^,]*\bunique\b/.test(words)) {
        return 'a unique constraint';
    }
    return undefined;
}
