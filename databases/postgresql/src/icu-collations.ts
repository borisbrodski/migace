/**
 * The collations of languages. A server that is built with ICU has one for every language that ICU knows, made by
 * `initdb`: `"de-x-icu"`, `"sv-x-icu"`, `"en-US-x-icu"`. The PostgreSQL in memory has the rules of ICU and not those
 * rows of its catalog, so a column that is sorted in German could not be built there. A database of MIG-Ace makes
 * such a collation when a statement names it, as `initdb` would have: in the catalog schema, from the tag in its name.
 */
const OF_A_LANGUAGE = /"([A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*)-x-icu"/g;

/** The statements that make the collations of languages which a text of SQL names; none where it names none. */
export function collationsOfLanguages(sql: string): string[] {
    const tags = new Set([...sql.matchAll(OF_A_LANGUAGE)].map(found => found[1]));
    return [...tags].sort().map(tag => `create collation if not exists pg_catalog."${tag}-x-icu" (provider = icu, locale = '${tag}')`);
}
