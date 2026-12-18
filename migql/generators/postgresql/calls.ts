import { parsePlPgSQLSync, parseSync } from 'libpg-query';
import { BUILT_IN_FUNCTIONS } from './built-in-functions.js';
import { statementProblems } from './native-statements.js';

/**
 * A part calls the functions that come with PostgreSQL, and nothing else. The calls are found with PostgreSQL's
 * own parsers: the one for SQL, and the one for PL/pgSQL for the code of a do block. A function that runs without
 * being named, such as a trigger, a default or a check constraint, is no call of the part.
 */

export interface Call {
    kind: 'function' | 'procedure';
    name: string;
    /** The schema, when the call names one. */
    schema?: string;
}

type Node = unknown;
type Fields = Record<string, unknown>;

/** The major version of PostgreSQL that a project runs on, when it does not say: the one of PGlite, in which MIG-Ace proves. */
export const DEFAULT_POSTGRESQL_VERSION = 18;

const DYNAMIC = 'executes a text that is built while the do block runs. No parser can check it; write the statement into the part itself.';

/**
 * The functions of a version of PostgreSQL: those of its list. A version above the highest list takes the highest
 * list, until MIG-Ace has one for it; a version below the lowest takes the lowest. `list` is the version of the list.
 */
export function builtInFunctions(version: number): { version: number, list: number, names: ReadonlySet<string> } {
    const versions = Object.keys(BUILT_IN_FUNCTIONS).map(Number).sort((a, b) => a - b);
    const list = versions.filter(each => each <= version).at(-1) ?? versions[0];
    return { version, list, names: new Set(BUILT_IN_FUNCTIONS[list]) };
}

/**
 * The calls of a statement in the order they are written, and the problems: what the build cannot check, and what a
 * part may not do. A text that is no SQL has none.
 */
export function callsIn(sql: string): { calls: Call[], problems: string[] } {
    const found = { calls: [] as Call[], problems: [] as string[] };
    let tree: Node;
    try {
        tree = parseSync(sql);
    } catch {
        return found;
    }
    walk(tree, found);
    return found;
}

function walk(node: Node, found: { calls: Call[], problems: string[] }): void {
    if (Array.isArray(node)) {
        node.forEach(each => walk(each, found));
        return;
    }
    if (node === null || typeof node !== 'object') {
        return;
    }
    const fields = node as Fields;
    if ('CallStmt' in fields) {
        const call = ((fields.CallStmt as Fields).funccall as Fields);
        found.calls.push({ ...callOf(call.funcname as Node[]), kind: 'procedure' });
        walk(call.args, found);
        return;
    }
    if (Array.isArray(fields.funcname) && 'funcformat' in fields) {
        found.calls.push({ ...callOf(fields.funcname as Node[]), kind: 'function' });
    }
    if ('DoStmt' in fields) {
        doBlock((fields.DoStmt as Fields).args as Node[], found);
        return;
    }
    for (const [key, value] of Object.entries(fields)) {
        if (key.endsWith('Stmt')) {
            found.problems.push(...statementProblems(key, value as Fields));
        }
    }
    Object.values(fields).forEach(value => walk(value, found));
}

function callOf(funcname: Node[]): Omit<Call, 'kind'> {
    const parts = funcname.map(part => String(((part as Fields).String as Fields | undefined)?.sval ?? ''));
    return parts.length > 1 ? { name: parts[parts.length - 1], schema: parts[parts.length - 2] } : { name: parts[0] };
}

/** The code of a do block, read with the PL/pgSQL parser: every SQL expression in it is checked like a statement. */
function doBlock(args: Node[], found: { calls: Call[], problems: string[] }): void {
    const option = (name: string) => (args.map(arg => (arg as Fields).DefElem as Fields).find(each => each.defname === name)?.arg as Fields | undefined);
    const language = String((option('language')?.String as Fields | undefined)?.sval ?? 'plpgsql');
    if (language !== 'plpgsql') {
        found.problems.push(`has a do block in the language ${language}, which the build cannot check. Write it in plpgsql.`);
        return;
    }
    const code = String((option('as')?.String as Fields).sval);
    let tag = '$migace$';
    while (code.includes(tag)) {
        tag = `${tag.slice(0, -1)}_$`;
    }
    let tree: Node;
    try {
        tree = parsePlPgSQLSync(`create function migace_do() returns void language plpgsql as ${tag}${code}${tag}`);
    } catch (error) {
        found.problems.push(`has a do block that PostgreSQL cannot read: ${error instanceof Error ? error.message : String(error)}`);
        return;
    }
    plpgsql(tree, found);
}

function plpgsql(node: Node, found: { calls: Call[], problems: string[] }): void {
    if (Array.isArray(node)) {
        node.forEach(each => plpgsql(each, found));
        return;
    }
    if (node === null || typeof node !== 'object') {
        return;
    }
    const fields = node as Fields;
    for (const [key, value] of Object.entries(fields)) {
        if (key === 'PLpgSQL_expr') {
            expression(value as Fields, found);
        } else if (key === 'PLpgSQL_stmt_dynexecute' || key === 'PLpgSQL_stmt_dynfors') {
            dynamic((value as Fields).query as Fields, found);
            plpgsql({ ...(value as Fields), query: undefined }, found);
        } else if (key === 'dynquery') {
            dynamic(value as Fields, found);
        } else {
            plpgsql(value, found);
        }
    }
}

/** An SQL expression of the code: a statement, an expression, or an assignment `target := expression`. */
function expression(expr: Fields, found: { calls: Call[], problems: string[] }): void {
    const query = String(expr.query);
    const mode = Number(expr.parseMode ?? 0);
    const sql = mode === 0 ? query : `select ${mode >= 3 ? query.replace(/^[^:=]*(:=|=)/, '') : query}`;
    const inner = callsIn(sql);
    found.calls.push(...inner.calls);
    found.problems.push(...inner.problems);
}

/** `execute` of a single string literal runs a statement that the build can read. Any other text is built at run time. */
function dynamic(query: Fields, found: { calls: Call[], problems: string[] }): void {
    // The PL/pgSQL parser has read the expression already, so PostgreSQL's parser reads it as well.
    const text = String((query.PLpgSQL_expr as Fields).query);
    const [target] = ((parseSync(`select ${text}`) as { stmts: Array<{ stmt: Fields }> }).stmts[0].stmt.SelectStmt as Fields).targetList as Fields[];
    const literal = ((((target.ResTarget as Fields).val as Fields).A_Const as Fields | undefined)?.sval as Fields | undefined)?.sval as string | undefined;
    if (literal === undefined) {
        found.problems.push(DYNAMIC);
        return;
    }
    const inner = callsIn(literal);
    found.calls.push(...inner.calls);
    found.problems.push(...inner.problems);
}

/**
 * What is wrong with the calls of a part: a function or procedure of `schema/`, of another schema, or one that
 * does not come with the version, and code that the build cannot check. One line each, without the place.
 */
export function callProblems(sqls: string[], schemaRoutines: ReadonlySet<string>, version: number): string[] {
    const builtIn = builtInFunctions(version);
    const allowed = `A part may call only the functions that come with PostgreSQL ${builtIn.version}.`;
    const problems: string[] = [];
    const add = (problem: string) => {
        if (!problems.includes(problem)) {
            problems.push(problem);
        }
    };
    for (const sql of sqls) {
        const { calls, problems: unchecked } = callsIn(sql);
        for (const call of calls) {
            const written = call.schema ? `${call.schema}.${call.name}` : call.name;
            if (call.schema === 'pg_temp' && call.name.startsWith('migace_')) {
                // A function of the script, which the generator writes into a condition about the history of the ledger.
                continue;
            }
            if (call.schema && call.schema !== 'pg_catalog') {
                add(`calls the ${call.kind} ${written} of the schema ${call.schema}. ${allowed}`);
            } else if (!call.schema && schemaRoutines.has(call.name)) {
                add(`calls the ${call.kind} ${written} of schema/. ${allowed}`);
            } else if (!builtIn.names.has(call.name)) {
                add(`calls the ${call.kind} ${written}, which PostgreSQL ${builtIn.version} does not have. ${allowed}`);
            }
        }
        unchecked.forEach(add);
    }
    return problems;
}
