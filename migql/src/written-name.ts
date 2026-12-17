import { AstUtils, GrammarAST } from 'langium';
import { name as postgresqlName } from '../generators/postgresql/names.js';
import { MigqlGrammar } from './generated/grammar.js';
import { nameKeywords } from './parser/name-keywords.js';

let reserved: Set<string> | undefined;

/** The key words of the grammar that are no name without quotes. */
function reservedWords(): Set<string> {
    if (!reserved) {
        const grammar = MigqlGrammar();
        const names = nameKeywords(grammar);
        reserved = new Set(AstUtils.streamAllContents(grammar).filter(GrammarAST.isKeyword).map(keyword => keyword.value).filter(word => !names.has(word)));
    }
    return reserved;
}

/**
 * A name of the schema as a generated snippet writes it, in a statement of MigQL, in a parameter of an action, and in
 * native SQL: in double quotes wherever MigQL or PostgreSQL would read it as a key word or as another name.
 */
export function writtenName(exact: string): string {
    const written = postgresqlName(exact);
    return written === exact && reservedWords().has(exact) ? `"${exact}"` : written;
}
