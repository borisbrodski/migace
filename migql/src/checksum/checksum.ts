import { createHash } from 'node:crypto';
import type { IToken } from 'chevrotain';
import { MigqlGrammar } from '../generated/grammar.js';
import { ALIASES } from '../functions.js';
import { nameKeywords } from '../parser/name-keywords.js';

/**
 * The checksum of a part. The ledger and the release files store it, to know which version of a part ran.
 *
 * A checksum names the version of its rule: `v1:9f3e…`. A rule never changes. Another rule gets another
 * number, and every earlier rule stays in this file, so that a checksum written years ago can still be compared.
 *
 * No rule uses the syntax tree or the generated SQL: a newer parser or a better generator must not change
 * the checksum of a part that nobody edited. The rules work on the tokens of the lexer.
 */
export type Checksum = string;

/** The checksums of all parts of a snippet, by the name of the part, in the order of the file. */
export function partChecksums(tokens: IToken[]): Map<string, Checksum> {
    return new Map([...partTokens(tokens)].map(([name, body]) => [name, checksumV1(body)]));
}

/**
 * Rule v1: the tokens of the part as the author wrote it. White space and comments are no tokens and do not
 * count. The case of a keyword does not count, except for a keyword that can be a name: such a word counts
 * with its characters wherever it stands, as every name does. Quotes around a name do not count. Everything
 * else counts, also the choice between two spellings of the same thing. Free text and native SQL count as
 * written, without the indentation of their block and without white space at the ends of their lines.
 * A function that is called by an alias counts as called by its main name: see `aliasCalled`.
 */
export function checksumV1(body: IToken[]): Checksum {
    const hash = createHash('sha256');
    body.forEach((token, index) => {
        hash.update(`${typeV1(token)}\u0000${aliasCalled(body, index) ?? textV1(token)}\u0001`);
    });
    return `v1:${hash.digest('hex')}`;
}

/** The words after which a name with a parenthesis behind it is a table, not a function. */
const BEFORE_A_TABLE = new Set(['into', 'table', 'on', 'references']);

/**
 * The main name of a function that is called by an alias, or nothing. Since M7.5 a function has aliases, and a call
 * by an alias counts as the call by the main name, written in lower case. No checksum that existed changes by this:
 * until then an alias was no function, and a part that called one was an error. A table with the name of an alias
 * keeps its characters. The one case that does change is a data type with the name of an alias and a length.
 */
function aliasCalled(body: IToken[], index: number): string | undefined {
    const token = body[index];
    if (!isName(token) || body[index + 1]?.tokenType.name !== '(' || BEFORE_A_TABLE.has(body[index - 1]?.tokenType.name.toLowerCase())) {
        return undefined;
    }
    const name = textV1(token).toLowerCase();
    return Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined;
}

/** The keywords that can be names. Rule v1 takes them from the grammar of the first release; the list only grows. */
const NAME_KEYWORDS = nameKeywords(MigqlGrammar());

/** A name is a name, whether it is written plain, in quotes, or is a keyword that can be a name. */
function isName(token: IToken): boolean {
    const type = token.tokenType.name;
    return type === 'ID' || type === 'QUOTED_ID' || NAME_KEYWORDS.has(type);
}

function typeV1(token: IToken): string {
    return isName(token) ? 'ID' : token.tokenType.name;
}

function textV1(token: IToken): string {
    const type = token.tokenType.name;
    if (type === 'QUOTED_ID') {
        return token.image.slice(1, -1).replace(/""/g, '"');
    }
    if (isName(token)) {
        return token.image;
    }
    if (type === 'TEXT') {
        const indentation = (token.startColumn ?? 1) - 1;
        const [first, ...rest] = token.image.split(/\r?\n/);
        const unindented = rest.map(line => line.substring(Math.min(indentation, line.length - line.trimStart().length)));
        return [first, ...unindented].map(line => line.trimEnd()).join('\n');
    }
    // A terminal keeps its text. Every other token is a keyword or a sign, known by its type whatever its case.
    return /^[A-Z_]+$/.test(type) ? token.image : type;
}

/**
 * The keys of a part that are no part of its checksum, with what stands below them. Former names and the reason of
 * a retired part say how to find or treat the part; batch, expect-rows and the checks say how it runs and when it
 * stops, not what it changes. The doc says it in words for a person.
 */
const NOT_CONTENT = new Set(['former-names:', 'retired:', 'batch:', 'expect-rows:', 'verify-before:', 'verify-after:', 'doc:']);

/**
 * The tokens of every part, without the name of the part: what stands between `- name:` and the next part.
 * The parts are found in the token stream, where the list below `parts:` is one level of indentation deep.
 */
function partTokens(tokens: IToken[]): Map<string, IToken[]> {
    const parts = new Map<string, IToken[]>();
    const start = tokens.findIndex(token => token.tokenType.name === 'parts:');
    let depth = 0;
    let current: IToken[] | undefined;
    for (let index = start + 1; start >= 0 && index < tokens.length; index++) {
        const type = tokens[index].tokenType.name;
        depth += type === 'INDENT' ? 1 : type === 'DEDENT' ? -1 : 0;
        if (depth === 0) {
            break;
        }
        if (type === 'DASH' && depth === 1) {
            current = [];
            parts.set(tokens[index + 1]?.image ?? '', current);
            // The name and its colon are the identity of the part, not its content.
            index += 2;
        } else if (depth === 2 && NOT_CONTENT.has(type)) {
            index = endOfEntry(tokens, index);
        } else if (!(type === 'INDENT' && depth === 1)) {
            current?.push(tokens[index]);
        }
    }
    return parts;
}

/** The last token of the entry whose key is at `index`: its end of line, or the end of the block below it. */
function endOfEntry(tokens: IToken[], index: number): number {
    let end = index;
    while (end + 1 < tokens.length && tokens[end].tokenType.name !== 'EOL' && tokens[end + 1].tokenType.name !== 'INDENT') {
        end++;
    }
    if (tokens[end].tokenType.name === 'EOL' || end + 1 >= tokens.length) {
        return end;
    }
    let depth = 0;
    do {
        end++;
        const type = tokens[end].tokenType.name;
        depth += type === 'INDENT' ? 1 : type === 'DEDENT' ? -1 : 0;
    } while (depth > 0 && end + 1 < tokens.length);
    return end;
}
