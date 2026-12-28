import { scanSync } from 'libpg-query';

/** The page of the guide about a backslash in a text of native SQL. */
export const BACKSLASH_PAGE = 'https://migace.openbrod.org/docs/native-sql#a-backslash-in-a-text';

/**
 * The ordinary texts of a statement that have a backslash, as they are written and each once: a text in single quotes
 * without a letter before it. PostgreSQL reads a backslash in such a text as itself or as an escape, by the setting
 * `standard_conforming_strings`. A text with `E` before it, a text in dollar quotes and a text with `U&` are read the
 * same with both values. The texts are found by PostgreSQL's own reader; a statement that it cannot read has none.
 */
export function ordinaryTextsWithBackslash(sql: string): string[] {
    let tokens: Array<{ text: string, tokenName: string }>;
    try {
        tokens = scanSync(sql).tokens;
    } catch {
        return [];
    }
    return [...new Set(tokens.filter(token => token.tokenName === 'SCONST' && token.text.startsWith("'") && token.text.includes('\\')).map(token => token.text))];
}
