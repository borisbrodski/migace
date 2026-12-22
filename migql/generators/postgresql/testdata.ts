import type { PlanTestRow, PlanTestValue, PlanSnippet } from '@openbrod/migace-core';
import { parseSync } from 'libpg-query';
import type { Expression, Snippet } from '../../src/generated/ast.js';
import {
    isActionEntry, isAsEntry, isColumnRef, isDelete, isDoEntry, isFillEntry, isInsert, isInsertEntry, isIntoEntry, isNameRef, isNativeEntry, isRowEntry,
    isTableEntry, isTestdataEntry, isUpdate, isUpsertEntry,
} from '../../src/generated/ast.js';
import { asName, parameter } from '../../src/actions/parameters.js';
import { partsOf } from '../../src/model/snippet.js';
import { expression } from './expressions.js';

/**
 * The rows of `testdata-before` and `testdata` of a snippet, for the proof. A value is the SQL of its expression,
 * `any`, or a column of a row named earlier. Test data never reaches the script.
 */
export function testRowsOf(snippet: Snippet, file: string): PlanTestRow[] {
    const named = new Set<string>();
    const lists = snippet.entries.filter(isTestdataEntry);
    return [...lists.filter(each => each.kind === 'testdata-before:'), ...lists.filter(each => each.kind === 'testdata:')].flatMap(list => list.rows.map(row => {
        const name = row.entries.find(isAsEntry)?.name;
        const values = Object.fromEntries(row.entries.filter(isRowEntry).flatMap(entry => (entry.map ? entry.map.values : entry.values))
            .map(value => [value.column, valueOf(value.value, named)]));
        if (name) {
            named.add(name);
        }
        return {
            moment: list.kind === 'testdata-before:' ? 'before' : 'after',
            table: row.entries.find(isTableEntry)!.table,
            fill: row.entries.find(isFillEntry)!.mode,
            ...(name ? { name } : {}),
            values,
            file,
            line: row.$cstNode!.range.start.line + 1,
        } satisfies PlanTestRow;
    }));
}

function valueOf(value: Expression, named: ReadonlySet<string>): PlanTestValue {
    if (isNameRef(value) && value.target.$refText === 'any') {
        return { any: true };
    }
    if (isColumnRef(value) && named.has(value.table)) {
        return { row: value.table, column: value.column };
    }
    return { sql: expression(value) };
}

/** The tables that the data statements and actions of a snippet write, and whether a native part may change any rows. */
export function writesOf(snippet: Snippet): NonNullable<PlanSnippet['writes']> {
    const tables = new Set<string>();
    let all = false;
    for (const part of partsOf(snippet)) {
        for (const entry of part.entries) {
            if (isDoEntry(entry) && (isUpdate(entry.statement) || isDelete(entry.statement) || isInsert(entry.statement))) {
                tables.add(entry.statement.table);
            } else if (isInsertEntry(entry) || isUpsertEntry(entry)) {
                const into = entry.entries.find(isIntoEntry);
                if (into) {
                    tables.add(into.table);
                }
            } else if (isActionEntry(entry)) {
                const table = asName(parameter(entry, 'table'));
                if (table) {
                    tables.add(table);
                }
            } else if (isNativeEntry(entry)) {
                all ||= entry.variants.some(variant => variant.dialect === 'postgresql' && changesRows(variant.sql));
            }
        }
    }
    return { tables: [...tables].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), all };
}

/** Whether native SQL may change rows: a data statement, or code whose effect only the database knows. */
function changesRows(sql: string): boolean {
    const DATA = new Set(['InsertStmt', 'UpdateStmt', 'DeleteStmt', 'MergeStmt', 'DoStmt', 'CallStmt', 'CopyStmt']);
    try {
        const { stmts } = parseSync(sql) as { stmts: Array<{ stmt: Record<string, unknown> }> };
        return stmts.some(each => Object.keys(each.stmt).some(type => DATA.has(type)));
    } catch {
        // The part reports the native SQL that PostgreSQL cannot read; such a project gives no plan.
        return true;
    }
}
