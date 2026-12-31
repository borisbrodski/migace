import type { GeneratorManager } from 'langium-tools/generator';
import type { ColumnValue, InsertEntry, Part, Snippet, UpsertEntry } from '../../src/generated/ast.js';
import { isActionEntry, isAddColumn, isAddConstraint, isAlterTable, isColumnUnique, isCreateIndex, isDoEntry, isDropColumn, isPrimaryKey, isUnique, isInsertEntry, isIntoEntry, isKeyEntry, isNativeEntry, isRowsEntry, isUpsertEntry, isValuesEntry } from '../../src/generated/ast.js';
import { nameEntry, partsOf } from '../../src/model/snippet.js';
import { action } from './actions.js';
import { conditionsOf } from './conditions.js';
import { expression } from './expressions.js';
import { name } from './names.js';
import { addUniqueColumnInPhases, type Context, dropColumnInPhases, NotGeneratedYet, primaryKeyInPhases, statement, type Step, uniqueInPhases } from './statements.js';

export { type Context, NotGeneratedYet, type Step };

const DIALECT = 'postgresql';

/** The expected files of the catalogue for PostgreSQL: `generated/postgresql/` and `postgresql-metadata.json`. */
export const POSTGRESQL_TARGET = { name: DIALECT, overwrite: true };

/**
 * Writes the PostgreSQL statements of a snippet into one file, part by part.
 *
 * This is the translation only. The script that runs the parts, with ledger and conditions,
 * is built from it in a later milestone.
 */
export function generateSnippet(snippet: Snippet, output: GeneratorManager): void {
    const snippetName = nameEntry(snippet)?.name ?? 'snippet';
    const parts = partsOf(snippet).map(part => `-- part: ${part.name}\n${generatePart(part)}\n`);
    output.createFile(`${snippetName}.sql`, [`-- ${snippetName}\n`, ...parts].join('\n'), { target: DIALECT });
}

/**
 * The PostgreSQL text of one part, as it stands in the expected files: every statement ends
 * with a semicolon, and comment lines say what the script has to know about a statement.
 */
export function generatePart(part: Part): string {
    const steps = generateSteps(part);
    const { when, verifyBefore, verifyAfter } = conditionsOf(part);
    const conditions = [
        ...(when ? [`-- when: ${when.sql}`] : []),
        ...verifyBefore.map(check => `-- verify-before: ${check.sql}`),
        ...verifyAfter.map(check => `-- verify-after: ${check.sql}`),
    ];
    return [...conditions, ...steps.flatMap((step, index) => [
        ...(steps.length > 1 ? [`-- step ${index + 1} of ${steps.length}`] : []),
        ...(step.outsideTransaction ? ['-- outside transaction'] : []),
        // What takes the step away again, for a part that was repaired after it stopped half-way and starts again.
        ...(step.undo ? step.undo.split('\n').map(line => `-- undo: ${line}`) : []),
        `${step.sql};`,
    ])].join('\n');
}

/**
 * The PostgreSQL statements of the operation of one part.
 *
 * A generator translates. It never adds syntax, and the same part always gives the same statements.
 */
export function generateSteps(part: Part, context: Context = {}): Step[] {
    for (const entry of part.entries) {
        if (isDoEntry(entry)) {
            const written = entry.statement;
            if (context.phases && isAlterTable(written) && isDropColumn(written.action)) {
                return dropColumnInPhases(written.table, written.action.column);
            }
            // With the application running, an index is built in the way that lets it write.
            if (context.phases && isCreateIndex(written)) {
                return [statement({ ...written, concurrently: true })];
            }
            if (context.phases && isAlterTable(written) && isAddConstraint(written.action) && isUnique(written.action.constraint.rule)) {
                return uniqueInPhases(written.table, written.action.constraint.name, written.action.constraint.rule.columns);
            }
            // The two other places where a statement of MigQL builds a unique index: "unique" in add column, and a primary key.
            if (context.phases && isAlterTable(written) && isAddColumn(written.action) && written.action.column.constraints.some(isColumnUnique)) {
                return addUniqueColumnInPhases(written.table, written.action.column, context.uniqueOf?.(written.table, written.action.column.name));
            }
            if (context.phases && isAlterTable(written) && isAddConstraint(written.action) && isPrimaryKey(written.action.constraint.rule)) {
                return primaryKeyInPhases(written.table, written.action.constraint.name, written.action.constraint.rule.columns, context.prefix ?? 'mig_');
            }
            return [statement(written)];
        }
        if (isActionEntry(entry)) {
            return action(entry, context);
        }
        if (isInsertEntry(entry)) {
            return [{ sql: insert(part, entry) }];
        }
        if (isUpsertEntry(entry)) {
            return [{ sql: upsert(part, entry) }];
        }
        if (isNativeEntry(entry)) {
            const variant = entry.variants.find(candidate => candidate.dialect === DIALECT);
            if (!variant) {
                const others = entry.variants.map(candidate => candidate.dialect).join(', ');
                throw new Error(`The part "${part.name}" has native SQL for ${others}, but none for ${DIALECT}.`);
            }
            return [{ sql: variant.sql.trimEnd().replace(/;$/, '') }];
        }
    }
    throw new Error(`The part "${part.name}" has no operation for PostgreSQL.`);
}

/** An insert in YAML form is the same operation as `insert into … values …`. */
function insert(part: Part, entry: InsertEntry): string {
    const rows: ColumnValue[][] = [
        ...entry.entries.filter(isValuesEntry).map(values => values.values),
        ...entry.entries.filter(isRowsEntry).flatMap(list => list.rows.map(row => row.map.values)),
    ];
    return insertRows(part, entry.entries.find(isIntoEntry)!.table, rows);
}

/** Rows that are missing are inserted. Where a row with the same key exists, its other columns are updated. */
function upsert(part: Part, entry: UpsertEntry): string {
    const rows = entry.entries.filter(isRowsEntry).flatMap(list => list.rows.map(row => row.map.values));
    const key = entry.entries.filter(isKeyEntry).flatMap(keys => keys.columns).map(name);
    const others = rows[0].map(value => name(value.column)).filter(column => !key.includes(column));
    const onConflict = others.length > 0
        ? `do update set ${others.map(column => `${column} = excluded.${column}`).join(', ')}`
        : 'do nothing';
    return `${insertRows(part, entry.entries.find(isIntoEntry)!.table, rows)}\non conflict (${key.join(', ')}) ${onConflict}`;
}

function insertRows(part: Part, table: string, rows: ColumnValue[][]): string {
    const columns = rows[0].map(value => name(value.column));
    if (rows.some(row => row.map(value => name(value.column)).join() !== columns.join())) {
        throw new Error(`The rows of the part "${part.name}" have different columns. Every row of an upsert or an insert gives the same columns.`);
    }
    const tuples = rows.map(row => `(${row.map(value => expression(value.value)).join(', ')})`);
    const head = `insert into ${name(table)} (${columns.join(', ')}) values`;
    return tuples.length === 1 ? `${head} ${tuples[0]}` : `${head}\n${tuples.map(tuple => '    ' + tuple).join(',\n')}`;
}
