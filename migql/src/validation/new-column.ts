import { type AstNode, AstUtils, type ValidationAcceptor } from 'langium';
import { actionName, asName, parameter } from '../actions/parameters.js';
import {
    type ActionEntry, isActionEntry, isAddColumn, isAddConstraint, isAlterTable, isCheck, isColumnPrimaryKey, isColumnReferences, isCreateIndex,
    isForeignKey, isNameRef, isPrimaryKey, isUnique, type NewColumnEntry, type NewColumnItem, type Part, type Statement,
} from '../generated/ast.js';
import { sameName } from '../model/names.js';

/**
 * `new-column` says what the new column of a `column-rename` has: the column itself, and each index and constraint
 * with the new name of the column in it. It is a list of statements, so that an author writes what they would write
 * for a column that is new. These checks hold the list to that: the first statement adds the column of the rename,
 * and every other one is an index or a constraint of the same table that names it.
 */

/**
 * The code of the finding about a rename in a rolling upgrade that does not say what its new column has, for a column
 * with an index or a constraint. Who knows the table before the part gives the finding: a language server with a
 * database. Its `data` is `{ newColumn: string[] }`, the items of the list, which a quick fix writes.
 */
export const RENAME_WITHOUT_DESCRIPTION = 'migql.rename-without-description';

/** The rename that a part holds, with its three names, where they are written. */
export function renameOf(part: Part): { entry: ActionEntry, table: string, from: string, to: string } | undefined {
    const entry = part.entries.filter(isActionEntry).find(each => actionName(each) === 'column-rename');
    const [table, from, to] = ['table', 'from', 'to'].map(each => entry && asName(parameter(entry, each)));
    return entry && table !== undefined && from !== undefined && to !== undefined ? { entry, table, from, to } : undefined;
}

const FOREIGN_KEY = 'A foreign key is not written under "new-column": the rename gives the new column the foreign keys of the old one itself. Remove it.';
const PRIMARY_KEY = 'A primary key is not written under "new-column": a rolling upgrade cannot rename a column of the primary key by way of a second column.';

export function checkNewColumn(entry: NewColumnEntry, accept: ValidationAcceptor): void {
    const part = entry.$container;
    const rename = renameOf(part);
    if (!part.entries.filter(isActionEntry).some(each => actionName(each) === 'column-rename')) {
        accept('error', `"new-column" says what the new column of a "column-rename" has. The part "${part.name}" has no "column-rename".`, { node: entry, keyword: 'new-column:' });
        return;
    }
    if (!rename) {
        // The rename lacks a name, which its own check says.
        return;
    }
    const { table, to } = rename;
    const names = (columns: string[]) => columns.some(column => sameName(column, to));
    const at = (item: NewColumnItem) => item.statement ? { node: item, property: 'statement' as const } : { node: item, range: withoutDash(item) };
    entry.items.forEach((item, index) => {
        const statement = item.statement;
        const ofTable = (statement && (isAlterTable(statement) || isCreateIndex(statement))) ? sameName(statement.table, table) : false;
        if (index === 0) {
            const added = statement && isAlterTable(statement) && isAddColumn(statement.action) && ofTable ? statement.action.column : undefined;
            if (!added || !sameName(added.name, to)) {
                accept('error', `The first statement under "new-column" adds the new column of the rename: "alter table ${table} add column ${to} <type>", `
                    + 'with its mandatory rule, its default and its check where it has them.', at(item));
            } else if (added.constraints.some(isColumnReferences)) {
                accept('error', FOREIGN_KEY, at(item));
            } else if (added.constraints.some(isColumnPrimaryKey)) {
                accept('error', PRIMARY_KEY, at(item));
            }
            return;
        }
        if (!statement) {
            // SQL of one database: the generator of that database reads it.
            return;
        }
        const constraint = isAlterTable(statement) && isAddConstraint(statement.action) ? statement.action.constraint : undefined;
        const rule = constraint?.rule;
        if (ofTable && rule && isForeignKey(rule) && names(rule.columns)) {
            accept('error', FOREIGN_KEY, at(item));
        } else if (ofTable && rule && isPrimaryKey(rule) && names(rule.columns)) {
            accept('error', PRIMARY_KEY, at(item));
        } else if (ofTable && rule && isCheck(rule) && constraint?.name === undefined && mentions(rule.condition, to)) {
            accept('error', `A check constraint under "new-column" has a name: "alter table ${table} add constraint <name> check (…)".`, at(item));
        } else if (!ofTable || !describes(statement, names, to)) {
            accept('error', `Under "new-column", every statement after the first is an index or a constraint of the table ${table} that names the column ${to}: `
                + `"create index", "create unique index", "alter table ${table} add constraint … unique (…)" or "… check (…)". This one is not.`, at(item));
        }
    });
}

/** Whether a statement is an index, a unique constraint or a check constraint with the column in it. */
function describes(statement: Statement, names: (columns: string[]) => boolean, column: string): boolean {
    if (isCreateIndex(statement)) {
        return names(statement.columns);
    }
    const rule = isAlterTable(statement) && isAddConstraint(statement.action) ? statement.action.constraint.rule : undefined;
    if (rule && isUnique(rule)) {
        return names(rule.columns);
    }
    return rule !== undefined && isCheck(rule) && mentions(rule.condition, column);
}

function mentions(expression: AstNode, column: string): boolean {
    return AstUtils.streamAst(expression).filter(isNameRef).some(reference => sameName(reference.target.$refText, column));
}

/** The item from the name of its database to its end. */
function withoutDash(item: NewColumnItem) {
    const { start, end } = item.$cstNode!.range;
    const dash = /^-[ ]+/.exec(item.$cstNode!.text)?.[0].length ?? 0;
    return { start: { line: start.line, character: start.character + dash }, end };
}
