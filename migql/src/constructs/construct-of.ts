import {
    isActionEntry, isAddColumn, isAddConstraint, isAlterColumn, isAlterTable, isCreateIndex, isCreateTable, isDelete, isDoEntry, isDropColumn, isDropConstraint, isDropIndex,
    isDropTable, isInsert, isInsertEntry, isRenameColumn, isRowsEntry, isUpdate, isUpsertEntry, type Part, type Statement,
} from '../generated/ast.js';

/**
 * The construct of the catalogue that the statement of a part is, such as `alter-table-add-column`: the name of its
 * folder in constructs/. Nothing for native SQL, and for an insert of several rows, which no construct describes.
 */
export function constructOf(part: Part): string | undefined {
    for (const entry of part.entries) {
        if (isDoEntry(entry)) {
            return ofStatement(entry.statement);
        }
        if (isActionEntry(entry)) {
            return entry.action.slice(0, -1);
        }
        if (isUpsertEntry(entry)) {
            return 'upsert';
        }
        if (isInsertEntry(entry)) {
            return entry.entries.some(each => isRowsEntry(each) && each.rows.length > 1) ? undefined : 'insert-values';
        }
    }
    return undefined;
}

function ofStatement(statement: Statement): string | undefined {
    if (isAlterTable(statement)) {
        const action = statement.action;
        return isAddColumn(action) ? 'alter-table-add-column'
            : isAddConstraint(action) ? 'alter-table-add-constraint'
                : isAlterColumn(action) ? 'alter-table-alter-column'
                    : isDropColumn(action) ? 'alter-table-drop-column'
                        : isDropConstraint(action) ? 'alter-table-drop-constraint'
                            : isRenameColumn(action) ? 'alter-table-rename-column' : undefined;
    }
    return isCreateTable(statement) ? 'create-table'
        : isCreateIndex(statement) ? 'create-index'
            : isDropTable(statement) ? 'drop-table'
                : isDropIndex(statement) ? 'drop-index'
                    : isUpdate(statement) ? 'update'
                        : isDelete(statement) ? 'delete'
                            : isInsert(statement) ? (statement.query ? 'insert-select' : 'insert-values') : undefined;
}
