import { postgresqlGrammars } from './native-colours.js';

/**
 * The keywords that may follow a piece of native SQL, for completion. They come from the grammar of the database
 * alone, with no case for a statement: the tables of a parser say which words can follow the place where the reading
 * stands. That is useful at the start of a statement and behind a complete piece, such as `alter table orders `.
 *
 * Inside a piece that is not finished the reading has lost its place, or has put in a word that is not there to go
 * on: there the grammar knows nothing, and no word is offered. Nothing is reported from this reading either; what
 * PostgreSQL takes is decided by the parser of PostgreSQL itself.
 */

/** The state in which a parser of tree-sitter starts a text. The state 0 is the one of a reading that is lost. */
const START = 1;
const LOST = 0;
/** How the grammar of PostgreSQL calls the symbol of a keyword: `kw_select`. */
const KEYWORD = /^kw_([a-z_]+)$/;

/** The keywords that may follow `before`, the SQL of a database up to the place, sorted. None where the grammar cannot say. */
export async function nativeKeywords(dialect: string, before: string): Promise<string[]> {
    const grammars = dialect === 'postgresql' ? await postgresqlGrammars() : undefined;
    if (!grammars) {
        return [];
    }
    const { parser } = grammars.sql;
    const language = parser.language;
    if (!language) {
        return [];
    }
    let state = START;
    if (before.trim() !== '') {
        const tree = parser.parse(before);
        let last = tree?.rootNode;
        while (last && last.childCount > 0) {
            last = last.lastChild ?? undefined;
        }
        // A word that the reading put in itself is no place to go on from.
        state = !last || last.isMissing ? LOST : last.nextParseState;
        tree?.delete();
    }
    if (state === LOST) {
        return [];
    }
    const following = language.lookaheadIterator(state);
    const words = following ? [...following].flatMap(symbol => KEYWORD.exec(symbol)?.[1] ?? []) : [];
    following?.delete();
    return [...new Set(words)].sort();
}
