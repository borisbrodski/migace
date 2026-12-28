import { parseSync, scanSync } from 'libpg-query';
import type { SchemaStatement } from './schema-folder.js';

/**
 * What `schema/` says about the indexes and the unique constraints of one column. The rename of a column in a rolling
 * upgrade builds them on the new column while it is still empty, so it has to know them when the script is written:
 * a statement that builds an index without blocking writes cannot be put together by code that runs in the database.
 *
 * Call `loadModule()` of libpg-query before reading.
 */

/** An index of `schema/` that has the column among its columns. */
export interface ColumnIndex {
    /** The name that the statement gives it, or else the one that PostgreSQL chooses. */
    name: string;
    unique: boolean;
    /** The statement from `on` to its end, as written. */
    definition: string;
    /** What the statement asks for and an index on an empty column cannot have. */
    lost?: string[];
}

/** A unique constraint of `schema/` with the column among its columns. */
export interface ColumnUnique {
    name: string;
    columns: string[];
    /** The options of the constraint that a copy on an empty column does not keep. */
    lost: string[];
}

export interface ColumnIndexes {
    indexes: ColumnIndex[];
    uniques: ColumnUnique[];
    /** The indexes that use the column in an expression or in their condition. MIG-Ace builds none of them: the author does. */
    byHand: string[];
}

type Node = Record<string, unknown>;

/** The indexes and unique constraints that the statements of an install give the column of the table. */
export function indexesOfColumn(install: SchemaStatement[], table: string, column: string): ColumnIndexes {
    const result: ColumnIndexes = { indexes: [], uniques: [], byHand: [] };
    for (const statement of install) {
        const [{ stmt }] = (parseSync(statement.sql) as { stmts: Array<{ stmt: Node }> }).stmts;
        const index = stmt.IndexStmt as Node | undefined;
        if (index && relationOf(index) === table) {
            readIndex(index, statement.sql, table, column, result);
        }
        const create = stmt.CreateStmt as Node | undefined;
        if (create && relationOf(create) === table) {
            for (const element of list(create.tableElts)) {
                const definition = element.ColumnDef as Node | undefined;
                for (const each of definition ? list(definition.constraints) : [element]) {
                    readUnique(each.Constraint as Node | undefined, definition ? [definition.colname as string] : undefined, table, column, result);
                }
            }
        }
        const alter = stmt.AlterTableStmt as Node | undefined;
        if (alter && relationOf(alter) === table) {
            for (const command of list(alter.cmds).map(each => each.AlterTableCmd as Node)) {
                if (command.subtype === 'AT_AddConstraint') {
                    readUnique((command.def as Node).Constraint as Node | undefined, undefined, table, column, result);
                }
            }
        }
    }
    return result;
}

const list = (nodes: unknown): Node[] => (nodes as Node[] | undefined) ?? [];
const relationOf = (statement: Node) => (statement.relation as { relname: string }).relname;

function readIndex(index: Node, sql: string, table: string, column: string, result: ColumnIndexes): void {
    const keys = list(index.indexParams).map(each => each.IndexElem as Node);
    const carried = list(index.indexIncludingParams).map(each => (each.IndexElem as Node).name as string);
    const computed = [...keys.map(key => key.expr), index.whereClause].some(expression => mentions(expression, column));
    const columns = [...keys.map(key => key.name as string | undefined), ...carried];
    const name = (index.idxname as string | undefined) ?? chosenName(table, [...keys.map(nameInIndex), ...carried], 'idx');
    if (computed) {
        result.byHand.push(name);
    } else if (columns.includes(column)) {
        const lost = index.nulls_not_distinct ? ['nulls not distinct'] : [];
        result.indexes.push({ name, unique: index.unique === true, definition: definitionOf(sql), ...(lost.length > 0 ? { lost } : {}) });
    }
}

function readUnique(constraint: Node | undefined, ownColumn: string[] | undefined, table: string, column: string, result: ColumnIndexes): void {
    if (constraint?.contype !== 'CONSTR_UNIQUE') {
        return;
    }
    const columns = ownColumn ?? list(constraint.keys).map(key => (key.String as { sval: string }).sval);
    if (columns.includes(column)) {
        result.uniques.push({
            name: (constraint.conname as string | undefined) ?? chosenName(table, columns, 'key'),
            columns,
            lost: [...(constraint.deferrable ? ['deferrable'] : []), ...(constraint.nulls_not_distinct ? ['nulls not distinct'] : [])],
        });
    }
}

/** What PostgreSQL calls a column of an index in the name that it chooses: the column, the function that computes it, or `expr`. */
function nameInIndex(key: Node): string {
    const called = ((key.expr as Node | undefined)?.FuncCall as { funcname: Array<{ String: { sval: string } }> } | undefined)?.funcname.at(-1)?.String.sval;
    return (key.name as string | undefined) ?? called ?? 'expr';
}

/** Whether a tree of PostgreSQL's parser names the column anywhere. */
function mentions(tree: unknown, column: string): boolean {
    if (Array.isArray(tree)) {
        return tree.some(each => mentions(each, column));
    }
    if (tree === null || typeof tree !== 'object') {
        return false;
    }
    const reference = (tree as Node).ColumnRef as { fields: Array<{ String?: { sval: string } }> } | undefined;
    return reference?.fields.at(-1)?.String?.sval === column || Object.values(tree).some(each => mentions(each, column));
}

/** The statement from its first `on`, without the words that a column without values cannot have. PostgreSQL's scanner finds the words, in bytes. */
function definitionOf(sql: string): string {
    const bytes = Buffer.from(sql);
    const words = (scanSync(sql) as { tokens: Array<{ start: number, end: number, text: string, keywordName: string }> }).tokens
        .map(token => ({ ...token, word: token.keywordName === 'NO_KEYWORD' ? '' : token.text.toLowerCase() }));
    const on = words.findIndex(token => token.word === 'on');
    const nulls = words.findIndex((token, at) => token.word === 'nulls' && words[at + 1]?.word === 'not' && words[at + 2]?.word === 'distinct');
    const text = (from: number, to: number) => bytes.subarray(from, to).toString();
    return nulls < 0
        ? text(words[on].start, bytes.length)
        : `${text(words[on].start, words[nulls].start).trimEnd()}${text(words[nulls + 2].end, bytes.length)}`;
}

/** The longest name of PostgreSQL, in bytes. */
const LONGEST = 63;

/**
 * The name that PostgreSQL gives an index or a unique constraint without one: the table, its columns and a label,
 * shortened as PostgreSQL shortens them. A primary key has the table and its label, `pkey`, and no columns.
 * A second object with the same name would get a number, which is not known here.
 */
export function chosenName(table: string, columns: string[], label: 'idx' | 'key' | 'pkey'): string {
    if (label === 'pkey') {
        return `${clipped(table, LONGEST - label.length - 1)}_${label}`;
    }
    let joined = '';
    for (const column of columns) {
        joined = clipped(`${joined}${joined ? '_' : ''}${column}`, LONGEST);
        if (Buffer.byteLength(joined) >= LONGEST) {
            break;
        }
    }
    let [first, second] = [Buffer.byteLength(table), Buffer.byteLength(joined)];
    while (first + second > LONGEST - label.length - 2) {
        if (first > second) {
            first--;
        } else {
            second--;
        }
    }
    return `${clipped(table, first)}_${clipped(joined, second)}_${label}`;
}

/** The start of a text that fits into a number of bytes, without half a character at its end. */
function clipped(text: string, bytes: number): string {
    let result = text;
    while (Buffer.byteLength(result) > bytes) {
        result = [...result].slice(0, -1).join('');
    }
    return result;
}
