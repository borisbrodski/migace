import { readText, withoutRestrict } from '@openbrod/migace-core';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseSync, scanSync } from 'libpg-query';

/**
 * The files of `schema/` for PostgreSQL: the schema that the application expects, as the author wrote it.
 * The files are split into statements by PostgreSQL's own parser. Views, functions, procedures and triggers
 * are replaceable objects, which every run brings up to date; every other statement belongs to an install.
 * `create extension` is neither: a database needs the extension before the first run.
 *
 * Call `loadModule()` of libpg-query before reading.
 */

/** A statement of a file, as written. `order` is its place among all statements of the folder. */
export interface SchemaStatement {
    file: string;
    line: number;
    order: number;
    sql: string;
    checksum: string;
    /**
     * Set for a statement with the comment line `-- @migace phase finish` above it. For a trigger it means: in a
     * rolling upgrade the trigger is replaced in the phase finish, when no older instance of the application writes any more.
     */
    phase?: 'finish';
}

/** The comment line that puts the statement below it into the phase finish. It is taken out of the text of the statement. */
const PHASE_FINISH = /^[ \t]*-- @migace phase finish[ \t]*\r?\n/m;

export type ObjectKind = 'view' | 'function' | 'procedure' | 'trigger';

/** A view, a function, a procedure or a trigger. Its identity is unique among the objects of its kind. */
export interface SchemaObject extends SchemaStatement {
    kind: ObjectKind;
    name: string;
    /** The name; for a function and a procedure with the types of its parameters; for a trigger with its table. */
    identity: string;
    /** The table of a trigger. */
    table?: string;
    /** `comment on` and `grant` for the object. They run whenever it is created. */
    extras: string[];
}

export interface SchemaFolder {
    install: SchemaStatement[];
    objects: SchemaObject[];
    extensions: string[];
    problems: string[];
}

type Node = Record<string, unknown>;
type Statement = { stmt: Node, stmt_location?: number, stmt_len?: number };

export function readSchemaFolder(folder: string): SchemaFolder {
    const result: SchemaFolder = { install: [], objects: [], extensions: [], problems: [] };
    const files = fs.readdirSync(folder).filter(file => file.endsWith('.sql')).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const file of files) {
        readSchemaText(result, file, readText(path.join(folder, file), `${path.basename(folder)}/${file}`));
    }
    return result;
}

/**
 * The statement with which every `pg_dump` empties the search path of its session. The files of `schema/` run in one
 * session, so it would hold for every file behind the dump, where a view is written without a schema and then finds
 * none to be created in. The dump names the schema of each of its own objects, so it reads the same without it.
 */
const EMPTIES_THE_PATH = /select\s+pg_catalog\.set_config\(\s*'search_path'\s*,\s*''\s*,\s*false\s*\)\s*;?\s*$/i;

/** Reads the statements of one text, as a file of `schema/` has them, and adds them to what was read before. `file` names the text in a message. */
export function readSchemaText(result: SchemaFolder, file: string, text: string): void {
    let order = result.install.length + result.objects.length + result.objects.reduce((sum, object) => sum + object.extras.length, 0) + result.extensions.length;
    let statements: Array<{ line: number, sql: string, stmt: Node }>;
    try {
        // A schema that pg_dump wrote is a schema file but for the two commands of psql around it.
        statements = parsed(withoutRestrict(text));
    } catch (error) {
        result.problems.push(`${file}:${(error as Error).message.replace(/^(\d+): /, '$1: PostgreSQL cannot read this file: ')}`);
        return;
    }
    for (const { line, sql: written, stmt } of statements) {
        if (EMPTIES_THE_PATH.test(written)) {
            continue;
        }
        const sql = written.replace(PHASE_FINISH, '');
        const statement: SchemaStatement = { file, line, order: order++, sql, checksum: objectChecksum(sql), ...(sql === written ? {} : { phase: 'finish' as const }) };
        const objects = result.objects.length;
        classify(statement, stmt, result);
        const object = result.objects.length > objects ? result.objects[objects] : undefined;
        if (statement.phase !== undefined && object?.kind !== 'trigger') {
            result.problems.push(`${file}:${line}: the comment "-- @migace phase finish" stands above ${object ? `the ${object.kind} ${object.identity}` : 'a statement that is no trigger'}. `
                + 'Only a trigger takes it: a rolling upgrade replaces the trigger in its phase finish.');
            delete object?.phase;
        }
    }
}

/**
 * The statements of a text of SQL, as PostgreSQL's parser splits them, each with its line and its text as written,
 * with the comment lines right above it. A text that the parser cannot read is an error that starts with the line.
 */
export function statementsOf(text: string): Array<{ line: number, sql: string }> {
    return parsed(text).map(({ line, sql }) => ({ line, sql }));
}

function parsed(written: string): Array<{ line: number, sql: string, stmt: Node }> {
    // A file checked out on Windows may have \r\n; the statements are the same with \n.
    const text = written.replace(/\r\n/g, '\n');
    let statements: Statement[];
    try {
        // The parser refuses an empty text; a text of white space and comments gives an empty list.
        statements = text === '' ? [] : (parseSync(text) as { stmts: Statement[] }).stmts;
    } catch (error) {
        const position = (error as { sqlDetails?: { cursorPosition?: number } }).sqlDetails?.cursorPosition ?? 0;
        throw new Error(`${lineAt(text, characterIndex(text)(position))}: ${(error as Error).message}`, { cause: error });
    }
    const at = characterIndex(text);
    let previousEnd = 0;
    return statements.map(each => {
        // The parser counts in bytes of UTF-8; the text is indexed by characters.
        const location = at(each.stmt_location ?? 0);
        const inCharacters = { ...each, stmt_location: location, ...(each.stmt_len ? { stmt_len: at((each.stmt_location ?? 0) + each.stmt_len) - location } : {}) };
        const { sql, start, end } = statementText(text, inCharacters, previousEnd);
        previousEnd = end;
        return { line: lineAt(text, start), sql, stmt: each.stmt };
    });
}

/**
 * The text of a statement as written, without its semicolon. The comment lines right above it belong to it;
 * what follows the statement before on the same line does not. `start` is where the text begins in the file.
 */
function statementText(text: string, statement: Statement, previousEnd: number): { sql: string, start: number, end: number } {
    const location = statement.stmt_location ?? 0;
    // The parser gives the length up to the semicolon; only a last statement without one has none and ends with the file.
    const end = statement.stmt_len ? location + statement.stmt_len : text.length;
    // The comments above a statement are in the lines between the end of the statement before it and the statement.
    // The first statement of a file has all lines above it; a statement on the line of the one before has none.
    const nextLine = text.indexOf('\n', previousEnd) + 1;
    const gapStart = previousEnd === 0 ? 0 : nextLine > 0 && nextLine <= location ? nextLine : location;
    const lines = text.substring(gapStart, location).split('\n');
    let first = lines.length - 1;
    while (first > 0 && /^\s*--/.test(lines[first - 1])) {
        first--;
    }
    const written = text.substring(gapStart + lines.slice(0, first).reduce((length, line) => length + line.length + 1, 0), end);
    return { sql: written.trim(), start: end - written.length, end };
}

/** Turns a place in bytes of UTF-8 into the index of the character there. */
function characterIndex(text: string): (byte: number) => number {
    if (Buffer.byteLength(text) === text.length) {
        return byte => byte;
    }
    const indexes: number[] = [];
    let index = 0;
    for (const character of text) {
        const bytes = Buffer.byteLength(character);
        for (let each = 0; each < bytes; each++) {
            indexes.push(index);
        }
        index += character.length;
    }
    return byte => (byte < indexes.length ? indexes[byte] : text.length);
}

function lineAt(text: string, offset: number): number {
    return text.substring(0, offset).split('\n').length;
}

function classify(statement: SchemaStatement, node: Node, result: SchemaFolder): void {
    const [type] = Object.keys(node);
    const body = node[type] as Node;
    const at = `${statement.file}:${statement.line}`;
    const add = (kind: ObjectKind, name: string, schema: string | undefined, identity: string, table?: string) => {
        if (schema) {
            result.problems.push(`${at}: the ${kind} ${schema}.${name} names a schema. A run puts its objects into the schema of the migration; write the name without it.`);
            return;
        }
        // A function and a procedure share one list in PostgreSQL: the same identity is the same object, whatever its kind.
        const first = result.objects.find(object => object.identity === identity);
        if (first) {
            result.problems.push(`${at}: the ${kind} ${identity} is defined a second time; the first is at ${first.file}:${first.line}.`);
            return;
        }
        result.objects.push({ ...statement, kind, name, identity, ...(table ? { table } : {}), extras: [] });
    };
    switch (type) {
        case 'ViewStmt': {
            const view = body.view as Node;
            add('view', String(view.relname), view.schemaname as string | undefined, String(view.relname));
            return;
        }
        case 'CreateFunctionStmt': {
            const names = (body.funcname as Node[]).map(stringOf);
            const name = names[names.length - 1];
            const kind = body.is_procedure ? 'procedure' : 'function';
            add(kind, name, names.length > 1 ? names[0] : undefined, `${name}(${parameterTypes(body.parameters as Node[] | undefined).join(', ')})`);
            return;
        }
        case 'CreateTrigStmt': {
            const relation = body.relation as Node;
            const schema = relation.schemaname as string | undefined;
            if (schema) {
                result.problems.push(`${at}: the trigger ${String(body.trigname)} names a schema. A run puts its objects into the schema of the migration; write the name without it.`);
                return;
            }
            add('trigger', String(body.trigname), undefined, `${String(body.trigname)} on ${String(relation.relname)}`, String(relation.relname));
            return;
        }
        case 'CreateExtensionStmt':
            result.extensions.push(String(body.extname));
            return;
        case 'CommentStmt':
        case 'GrantStmt': {
            const owner = ownerOf(type, body, result.objects);
            if (owner) {
                owner.extras.push(statement.sql);
                // The checksum decides whether a run replaces the object, and a run brings the comments and grants with it:
                // another comment is another object for that decision. An object without any keeps the checksum of its statement.
                owner.checksum = objectChecksum([owner.sql, ...owner.extras].join(';\n'));
                return;
            }
            result.install.push(statement);
            return;
        }
        default:
            result.install.push(statement);
    }
}

/** The object that a comment or a grant is about, if it is one of the replaceable objects read so far. */
function ownerOf(type: string, body: Node, objects: SchemaObject[]): SchemaObject | undefined {
    const find = (kind: ObjectKind | ObjectKind[], identity: string) => objects.find(object => [kind].flat().includes(object.kind) && object.identity === identity);
    if (type === 'CommentStmt') {
        const object = body.object as Node;
        switch (body.objtype) {
            case 'OBJECT_VIEW': return find('view', ((object.List as Node).items as Node[]).map(stringOf).join('.'));
            // The column of a view: its comment goes and comes with the view, which an install makes behind its tables.
            case 'OBJECT_COLUMN': return find('view', ((object.List as Node).items as Node[]).map(stringOf).at(-2) ?? '');
            case 'OBJECT_FUNCTION': return find('function', routineIdentity(object.ObjectWithArgs as Node));
            case 'OBJECT_PROCEDURE': return find('procedure', routineIdentity(object.ObjectWithArgs as Node));
            case 'OBJECT_TRIGGER': {
                const items = ((object.List as Node).items as Node[]).map(stringOf);
                return find('trigger', `${items[items.length - 1]} on ${items[items.length - 2]}`);
            }
            default: return undefined;
        }
    }
    const targets = body.objects as Node[];
    if (targets.length !== 1 || body.targtype !== 'ACL_TARGET_OBJECT') {
        return undefined;
    }
    const target = targets[0];
    switch (body.objtype) {
        case 'OBJECT_TABLE': return find('view', String((target.RangeVar as Node | undefined)?.relname));
        case 'OBJECT_FUNCTION': return find('function', routineIdentity(target.ObjectWithArgs as Node));
        case 'OBJECT_PROCEDURE': return find('procedure', routineIdentity(target.ObjectWithArgs as Node));
        case 'OBJECT_ROUTINE': return find(['function', 'procedure'], routineIdentity(target.ObjectWithArgs as Node));
        default: return undefined;
    }
}

function routineIdentity(routine: Node): string {
    const names = (routine.objname as Node[]).map(stringOf);
    const types = ((routine.objargs as Node[] | undefined) ?? []).map(type => typeName(type.TypeName as Node));
    return `${names[names.length - 1]}(${types.join(', ')})`;
}

/** The types of the parameters that identify a function: every parameter except those that only give a result. */
function parameterTypes(parameters: Node[] | undefined): string[] {
    return (parameters ?? []).map(each => each.FunctionParameter as Node)
        .filter(parameter => parameter.mode !== 'FUNC_PARAM_OUT' && parameter.mode !== 'FUNC_PARAM_TABLE')
        .map(parameter => typeName(parameter.argType as Node));
}

/** The name of a type as PostgreSQL knows it: `integer`, `bigint[]`. Details such as a length do not identify a function. */
function typeName(type: Node): string {
    const names = (type.names as Node[]).map(stringOf).filter(name => name !== 'pg_catalog');
    const name = names.join('.');
    return (BUILT_IN_NAMES[name] ?? name) + '[]'.repeat(((type.arrayBounds as Node[] | undefined) ?? []).length);
}

/** The names that PostgreSQL shows for its types, where the parser gives the internal one. */
const BUILT_IN_NAMES: Record<string, string> = {
    int2: 'smallint', int4: 'integer', int8: 'bigint', float4: 'real', float8: 'double precision', bool: 'boolean',
    varchar: 'character varying', bpchar: 'character', timestamp: 'timestamp without time zone', timestamptz: 'timestamp with time zone',
    time: 'time without time zone', timetz: 'time with time zone', numeric: 'numeric',
};

function stringOf(node: Node): string {
    return String((node.String as Node | undefined)?.sval ?? '');
}

/**
 * Rule v1 of the checksum of an object: the tokens of PostgreSQL's scanner. White space and comments are no tokens.
 * A keyword and a name without quotes count in lower case, as PostgreSQL reads them. The code in dollar quotes, such as
 * the body of a function, is scanned in the same way. Everything else counts as written.
 */
export function objectChecksum(sql: string): string {
    const hash = createHash('sha256');
    for (const token of tokensOf(sql)) {
        hash.update(`${token}\u0001`);
    }
    return `v1:${hash.digest('hex')}`;
}

function tokensOf(sql: string): string[] {
    let tokens;
    try {
        tokens = scanSync(sql).tokens;
    } catch {
        return [sql.replace(/\s+/g, ' ').trim()];
    }
    return tokens.filter(token => token.tokenName !== 'SQL_COMMENT' && token.tokenName !== 'C_COMMENT').flatMap(token => {
        const dollar = /^(\$[A-Za-z_0-9]*\$)([\s\S]*)\1$/.exec(token.text);
        if (dollar) {
            return ['$code', ...tokensOf(dollar[2]), '$end'];
        }
        const folded = token.keywordKind > 0 || token.tokenName === 'IDENT' ? token.text.toLowerCase() : token.text;
        return [`${token.tokenName}\u0000${folded}`];
    });
}
