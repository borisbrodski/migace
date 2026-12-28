import { parseSync } from 'libpg-query';
import type { SchemaStatement } from './schema-folder.js';

/**
 * The name that `schema/` gives the unique constraint of one column: a new column with the word `unique` is built
 * in a rolling upgrade as a column, an index and a constraint that takes the index, and the constraint gets the name
 * that an install gives it. Nothing when `schema/` names none: PostgreSQL chooses the name then, in both places.
 *
 * Call `loadModule()` of libpg-query before reading.
 */
export function uniqueOfColumn(install: SchemaStatement[], table: string, column: string): string | undefined {
    for (const statement of install) {
        const [{ stmt }] = (parseSync(statement.sql) as { stmts: Array<{ stmt: Node }> }).stmts;
        const create = stmt.CreateStmt as Node | undefined;
        if (create && relationOf(create) === table) {
            for (const element of list(create.tableElts)) {
                const definition = element.ColumnDef as Node | undefined;
                for (const each of definition ? list(definition.constraints) : [element]) {
                    const found = nameOf(each.Constraint as Node | undefined, definition ? [definition.colname as string] : undefined, column);
                    if (found) {
                        return found;
                    }
                }
            }
        }
        const alter = stmt.AlterTableStmt as Node | undefined;
        if (alter && relationOf(alter) === table) {
            for (const command of list(alter.cmds).map(each => each.AlterTableCmd as Node)) {
                const found = command.subtype === 'AT_AddConstraint' ? nameOf((command.def as Node).Constraint as Node | undefined, undefined, column) : undefined;
                if (found) {
                    return found;
                }
            }
        }
    }
    return undefined;
}

type Node = Record<string, unknown>;

const list = (nodes: unknown): Node[] => (nodes as Node[] | undefined) ?? [];
const relationOf = (statement: Node) => (statement.relation as { relname: string }).relname;

/** The name of a unique constraint on the one column, where the statement gives it one. */
function nameOf(constraint: Node | undefined, ownColumn: string[] | undefined, column: string): string | undefined {
    if (constraint?.contype !== 'CONSTR_UNIQUE') {
        return undefined;
    }
    const columns = ownColumn ?? list(constraint.keys).map(key => (key.String as { sval: string }).sval);
    return columns.length === 1 && columns[0] === column ? constraint.conname as string | undefined : undefined;
}
