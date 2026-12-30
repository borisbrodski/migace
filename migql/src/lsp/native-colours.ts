import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import type { Language, Node, Parser, Query } from 'web-tree-sitter';

/**
 * The colours of native SQL. MigQL sends such a text to the database as it is and reads nothing of it, so an editor
 * would show it in one colour. Here a grammar of tree-sitter reads the text, and its words get their kinds: keyword,
 * name, text, number, comment. That is all it is for. Nothing is reported from this reading: what PostgreSQL takes is
 * decided by the parser of PostgreSQL itself.
 *
 * The key of the native part picks the grammar. PostgreSQL has two: one for SQL, generated from PostgreSQL's own
 * grammar, and one for PL/pgSQL, which reads the body of a `do` block and of a function in that language; the SQL
 * inside such a body is read by the first again. Both are files of WebAssembly in `migql/grammars/`, compressed. They
 * are loaded when the first native text is coloured, and a computer needs nothing but Node for them.
 */
export interface NativeColour {
    /** The place in the text: its line and the character in that line, both from 0. */
    line: number;
    character: number;
    length: number;
    /** A kind of the protocol of language servers: `keyword`, `variable`, `string`, … */
    type: string;
}

/** What a capture of the queries of the grammars is called, as a kind that an editor has a colour for. A bracket and a comma get none. */
const KINDS: Record<string, string> = {
    'keyword': 'keyword', 'keyword.operator': 'keyword', 'boolean': 'keyword', 'constant.builtin': 'keyword',
    'string': 'string', 'number': 'number', 'number.float': 'number', 'comment': 'comment',
    'type': 'type', 'type.builtin': 'type', 'function.call': 'function', 'function': 'function',
    'variable': 'variable', 'variable.parameter': 'parameter', 'operator': 'operator', 'label': 'variable', 'property': 'property',
};

interface Grammar { parser: Parser, query: Query }
export interface Grammars { sql: Grammar, plpgsql: Grammar }

/**
 * The folder of the grammars: beside the code of MigQL in the repository, seen from the sources and from the build of
 * the workspace, which is one folder deeper, and beside the bundled code in the npm package.
 */
function folder(): URL | undefined {
    return [new URL('../../grammars/', import.meta.url), new URL('../grammars/', import.meta.url), new URL('./grammars/', import.meta.url), new URL('../../../grammars/', import.meta.url)]
        .find(place => fs.existsSync(new URL('postgres.wasm.gz', place)));
}

/** JavaScript has no `(?i)` inside a pattern: every letter of such a pattern is written as a class of its two forms. */
const withoutInlineFlag = (query: string) => query.replace(/"\(\?i\)([^"]*)"/g, (_, pattern: string) =>
    `"${pattern.replace(/\\.|[A-Za-z]/g, letter => (letter.length === 2 ? letter : `[${letter.toLowerCase()}${letter.toUpperCase()}]`))}"`);

let loading: Promise<Grammars | undefined> | undefined;

/** The two grammars of PostgreSQL, loaded once. */
export function postgresqlGrammars(): Promise<Grammars | undefined> {
    loading ??= loadGrammars(folder());
    return loading;
}

/** The two grammars of a folder. Nothing where they are not there or cannot be loaded: then native SQL has no colours, and nothing else changes. */
export async function loadGrammars(place: URL | undefined): Promise<Grammars | undefined> {
    if (!place) {
        return undefined;
    }
    try {
        const treeSitter = await import('web-tree-sitter');
        // The runtime is WebAssembly too, and lies beside its JavaScript.
        const runtime = createRequire(import.meta.url).resolve('web-tree-sitter/web-tree-sitter.wasm');
        await treeSitter.Parser.init({ locateFile: () => runtime });
        const grammar = async (name: string): Promise<Grammar> => {
            const language: Language = await treeSitter.Language.load(gunzipSync(fs.readFileSync(new URL(`${name}.wasm.gz`, place))));
            const parser = new treeSitter.Parser();
            parser.setLanguage(language);
            return { parser, query: new treeSitter.Query(language, withoutInlineFlag(fs.readFileSync(new URL(`${name}-highlights.scm`, place), 'utf8'))) };
        };
        return { sql: await grammar('postgres'), plpgsql: await grammar('plpgsql') };
    } catch {
        return undefined;
    }
}

/** A piece of the text that a grammar reads: where it starts in the whole text, as an offset and as a place. */
interface Piece { text: string, offset: number }

interface Found { from: number, to: number, type: string }

/** The colours of a native text in the dialect of a database. None for a database without a grammar. */
export async function nativeColours(dialect: string, sql: string): Promise<NativeColour[]> {
    const loaded = dialect === 'postgresql' ? await postgresqlGrammars() : undefined;
    if (!loaded) {
        return [];
    }
    const found: Found[] = [];
    readSql(loaded, { text: sql, offset: 0 }, found);
    return inLines(sql, withoutOverlap(found));
}

/** Reads a piece as SQL. The body of a `do` block and of a function is read by the grammar of its language. */
function readSql(grammars: Grammars, piece: Piece, found: Found[]): void {
    // A parser gives no tree only when it is stopped from outside, which nobody does here.
    const tree = grammars.sql.parser.parse(piece.text)!;
    const bodies = tree.rootNode.descendantsOfType('dollar_quoted_string').filter((node): node is Node => node !== null).map(node => ({ node, language: languageOf(node) }));
    // The query of this grammar gives a text in dollar quotes no colour: its dollar signs and its words get theirs below.
    for (const capture of grammars.sql.query.captures(tree.rootNode)) {
        const type = KINDS[capture.name];
        if (type !== undefined) {
            found.push({ from: piece.offset + capture.node.startIndex, to: piece.offset + capture.node.endIndex, type });
        }
    }
    for (const { node, language } of bodies) {
        const tag = /^\$[^$]*\$/.exec(node.text)?.[0];
        if (language === undefined || tag === undefined || !node.text.endsWith(tag) || node.text.length < 2 * tag.length) {
            // A text in dollar quotes that is no body, or a body in a language without a grammar here: one text.
            found.push({ from: piece.offset + node.startIndex, to: piece.offset + node.endIndex, type: 'string' });
            continue;
        }
        const start = piece.offset + node.startIndex;
        found.push({ from: start, to: start + tag.length, type: 'string' }, { from: piece.offset + node.endIndex - tag.length, to: piece.offset + node.endIndex, type: 'string' });
        const body = { text: node.text.slice(tag.length, -tag.length), offset: start + tag.length };
        if (language === 'sql') {
            readSql(grammars, body, found);
        } else {
            readPlpgsql(grammars, body, found);
        }
    }
    tree.delete();
}

/** The language of a body in dollar quotes: of a `do` block PL/pgSQL unless it names another, of a function the one that it names. Nothing for a text that is no body, and for a language without a grammar. */
function languageOf(body: Node): 'plpgsql' | 'sql' | undefined {
    let statement: Node | null = body;
    while (statement && statement.type !== 'DoStmt' && statement.type !== 'CreateFunctionStmt') {
        statement = statement.parent;
    }
    if (!statement) {
        return undefined;
    }
    const around = statement.text.slice(0, body.startIndex - statement.startIndex) + statement.text.slice(body.endIndex - statement.startIndex);
    const named = /\blanguage\s+'?([A-Za-z_][A-Za-z0-9_]*)/i.exec(around)?.[1].toLowerCase();
    const language = named ?? (statement.type === 'DoStmt' ? 'plpgsql' : undefined);
    return language === 'plpgsql' || language === 'sql' ? language : undefined;
}

/** Reads a body as PL/pgSQL. An expression or a statement of SQL inside it is one node for that grammar, and is read as SQL. */
function readPlpgsql(grammars: Grammars, piece: Piece, found: Found[]): void {
    const tree = grammars.plpgsql.parser.parse(piece.text)!;
    const inner = tree.rootNode.descendantsOfType('sql_expression').filter((node): node is Node => node !== null);
    const inSql = (node: Node) => inner.some(each => node.startIndex >= each.startIndex && node.endIndex <= each.endIndex);
    for (const capture of grammars.plpgsql.query.captures(tree.rootNode)) {
        const type = KINDS[capture.name];
        if (type !== undefined && !inSql(capture.node)) {
            found.push({ from: piece.offset + capture.node.startIndex, to: piece.offset + capture.node.endIndex, type });
        }
    }
    for (const node of inner) {
        readSql(grammars, { text: node.text, offset: piece.offset + node.startIndex }, found);
    }
    tree.delete();
}

/** One colour for every place: of two that overlap, the one that starts first stays. */
function withoutOverlap(found: Found[]): Found[] {
    const sorted = [...found].filter(each => each.to > each.from).sort((one, other) => one.from - other.from);
    const kept: Found[] = [];
    for (const each of sorted) {
        if (kept.length === 0 || each.from >= kept[kept.length - 1].to) {
            kept.push(each);
        }
    }
    return kept;
}

/** The colours by line and character. A colour over several lines, such as a comment in a block, is one for each of its lines. */
function inLines(text: string, found: Found[]): NativeColour[] {
    const starts = [0];
    for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) {
        starts.push(at + 1);
    }
    const result: NativeColour[] = [];
    let line = 0;
    for (const each of found) {
        while (line + 1 < starts.length && starts[line + 1] <= each.from) {
            line++;
        }
        for (let at = line, from = each.from; from < each.to; at++) {
            const end = at + 1 < starts.length ? starts[at + 1] : text.length + 1;
            const to = Math.min(each.to, end);
            // The break of a line, and the white space before it and behind it, has no colour.
            const piece = text.substring(from, to).replace(/\r?\n$/, '');
            const lead = piece.length - piece.trimStart().length;
            const length = piece.trimEnd().length - lead;
            if (length > 0) {
                result.push({ line: at, character: from - starts[at] + lead, length, type: each.type });
            }
            from = end;
        }
    }
    return result;
}
