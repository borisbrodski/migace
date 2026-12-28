import { parseSync, scanSync } from 'libpg-query';
import {
    isAddColumn, isAddConstraint, isAlterTable, isCheck, isColumnCheck, isColumnUnique, isCreateIndex, isDefaultValue, isNewColumnEntry, isNotNull, isUnique, type Part,
} from '../../src/generated/ast.js';
import { chosenName } from './chosen-name.js';
import { dataType, expression } from './expressions.js';
import { name } from './names.js';
import { names } from './statements.js';

/**
 * What the part of a `column-rename` says about its new column, under `new-column`: the words of the list as the
 * statements of PostgreSQL need them. The rename builds exactly this, and reads nothing from `schema/`.
 *
 * Call `loadModule()` of libpg-query before reading a description with SQL of the database in it.
 */
export interface NewColumn {
    /** The type as PostgreSQL writes it in a statement. */
    type: string;
    notNull: boolean;
    /** The default as an expression of PostgreSQL. Without one, the default of the old column moves to the new one. */
    default?: string;
    /** What the column gets besides, in the order of the list. */
    objects: NewColumnObject[];
}

export type NewColumnObject =
    /** `definition` is the statement from `on` to its end. `lost` is what it asks for and an index on an empty column cannot have. */
    | { kind: 'index', name: string, unique: boolean, definition: string, lost?: string[] }
    | { kind: 'unique', name: string, columns: string[] }
    | { kind: 'check', name: string, condition: string };

const DIALECT = 'postgresql';

/** The description of the new column, where the part has one that the checks of MigQL accept. */
export function newColumnOf(part: Part, table: string, to: string): NewColumn | undefined {
    const [first, ...others] = part.entries.find(isNewColumnEntry)?.items ?? [];
    const added = first?.statement;
    if (!isAlterTable(added) || !isAddColumn(added.action)) {
        return undefined;
    }
    const column = added.action.column;
    const defaultValue = column.constraints.find(isDefaultValue);
    const objects: NewColumnObject[] = [
        ...column.constraints.filter(isColumnCheck).map(check => ({ kind: 'check' as const, name: chosenName(table, [to], 'check'), condition: expression(check.condition) })),
        ...column.constraints.filter(isColumnUnique).map(() => ({ kind: 'unique' as const, name: chosenName(table, [to], 'key'), columns: [to] })),
    ];
    for (const item of others) {
        const statement = item.statement;
        const rule = isAlterTable(statement) && isAddConstraint(statement.action) ? statement.action.constraint : undefined;
        if (isCreateIndex(statement)) {
            objects.push({ kind: 'index', name: statement.name, unique: statement.unique, definition: `on ${name(table)} (${names(statement.columns)})` });
        } else if (rule && isUnique(rule.rule)) {
            objects.push({ kind: 'unique', name: rule.name ?? chosenName(table, rule.rule.columns, 'key'), columns: rule.rule.columns });
        } else if (rule && isCheck(rule.rule)) {
            objects.push({ kind: 'check', name: rule.name ?? chosenName(table, [], 'check'), condition: expression(rule.rule.condition) });
        } else if (item.dialect === DIALECT) {
            objects.push(nativeObject(item.sql!, table));
        }
    }
    return { type: dataType(column.type), notNull: column.constraints.some(isNotNull), ...(defaultValue ? { default: expression(defaultValue.value) } : {}), objects };
}

type Node = Record<string, unknown>;

/**
 * An index or a check constraint in the SQL of the database, as PostgreSQL's parser finds it: the name, and the words
 * of the index from `on`, or the condition of the constraint.
 */
function nativeObject(sql: string, table: string): NewColumnObject {
    const what = `Under "new-column", SQL of the database is one "create index" on the table ${table}, such as one with an expression or a condition, `
        + `or one "alter table ${table} add constraint <name> check (…)", which MigQL cannot write.`;
    let statements: Array<{ stmt: Node }>;
    try {
        statements = (parseSync(sql) as { stmts: Array<{ stmt: Node }> }).stmts;
    } catch (error) {
        throw new Error(`Under "new-column", PostgreSQL cannot read the SQL of the database: ${(error as Error).message}`);
    }
    if (statements.length !== 1) {
        throw new Error(`${what} These are ${statements.length} statements.`);
    }
    const index = statements[0].stmt.IndexStmt as Node | undefined;
    const alter = statements[0].stmt.AlterTableStmt as Node | undefined;
    const commands = ((alter?.cmds as Node[] | undefined) ?? []).map(each => each.AlterTableCmd as Node);
    const check = commands.length === 1 && commands[0].subtype === 'AT_AddConstraint' ? (commands[0].def as Node).Constraint as Node | undefined : undefined;
    if (!index && check?.contype !== 'CONSTR_CHECK') {
        throw new Error(`${what} This one is another statement.`);
    }
    const relation = ((index ?? alter!).relation as { relname: string }).relname;
    if (relation !== table) {
        throw new Error(`${what} This one is on the table ${relation}.`);
    }
    if (!index) {
        if (check!.conname === undefined) {
            throw new Error(`${what} This check constraint has no name.`);
        }
        return { kind: 'check', name: check!.conname as string, condition: conditionOf(sql) };
    }
    const keys = ((index.indexParams as Node[] | undefined) ?? []).map(each => each.IndexElem as Node);
    const carried = ((index.indexIncludingParams as Node[] | undefined) ?? []).map(each => (each.IndexElem as Node).name as string);
    return {
        kind: 'index',
        name: (index.idxname as string | undefined) ?? chosenName(table, [...keys.map(nameInIndex), ...carried], 'idx'),
        unique: index.unique === true,
        definition: definitionOf(sql),
        ...(index.nulls_not_distinct ? { lost: ['nulls not distinct'] } : {}),
    };
}

interface Word { start: number, end: number, text: string, word: string }

/** The words of a statement, as PostgreSQL's scanner finds them, with their places in bytes. A keyword has its word in small letters. */
const wordsOf = (sql: string): Word[] => (scanSync(sql) as { tokens: Array<{ start: number, end: number, text: string, keywordName: string }> }).tokens
    .map(token => ({ ...token, word: token.keywordName === 'NO_KEYWORD' ? '' : token.text.toLowerCase() }));

/** The condition of a check constraint: what stands between the brackets behind the word `check`. */
function conditionOf(sql: string): string {
    const words = wordsOf(sql);
    const open = words.findIndex(token => token.word === 'check') + 1;
    let [depth, close] = [0, open];
    for (let at = open; at < words.length; at++) {
        depth += words[at].text === '(' ? 1 : words[at].text === ')' ? -1 : 0;
        if (depth === 0) {
            close = at;
            break;
        }
    }
    return Buffer.from(sql).subarray(words[open].end, words[close].start).toString().trim();
}

/** What PostgreSQL calls a column of an index in the name that it chooses: the column, the function that computes it, or `expr`. */
function nameInIndex(key: Node): string {
    const called = ((key.expr as Node | undefined)?.FuncCall as { funcname: Array<{ String: { sval: string } }> } | undefined)?.funcname.at(-1)?.String.sval;
    return (key.name as string | undefined) ?? called ?? 'expr';
}

/** The statement from its first `on`, without the words that a column without values cannot have and without a semicolon at its end. PostgreSQL's scanner finds the words, in bytes. */
function definitionOf(sql: string): string {
    const bytes = Buffer.from(sql);
    const words = wordsOf(sql);
    const on = words.findIndex(token => token.word === 'on');
    const nulls = words.findIndex((token, at) => token.word === 'nulls' && words[at + 1]?.word === 'not' && words[at + 2]?.word === 'distinct');
    const text = (from: number, to: number) => bytes.subarray(from, to).toString();
    const end = words.at(-1)!.text === ';' ? words.at(-1)!.start : bytes.length;
    return (nulls < 0
        ? text(words[on].start, end)
        : `${text(words[on].start, words[nulls].start).trimEnd()}${text(words[nulls + 2].end, end)}`).trimEnd();
}
