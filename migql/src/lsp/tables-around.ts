import type { AstNode } from 'langium';
import { isAlterTable, isCreateIndex, isCreateTable, isDelete, isInsert, isSelect, isUpdate } from '../generated/ast.js';

/** The tables of the statements around a node, the nearest first, each with the short name that the statement gives it. */
export function tablesAround(node: AstNode | undefined): Array<{ table: string, alias?: string }> {
    const found: Array<{ table: string, alias?: string }> = [];
    for (let current = node; current; current = current.$container) {
        if (isUpdate(current) || isDelete(current) || isSelect(current)) {
            if (current.table) {
                found.push({ table: current.table, ...(current.alias ? { alias: current.alias } : {}) });
            }
        } else if ((isInsert(current) || isAlterTable(current) || isCreateIndex(current)) && current.table) {
            found.push({ table: current.table });
        } else if (isCreateTable(current) && current.name) {
            found.push({ table: current.name });
        }
    }
    return found;
}
