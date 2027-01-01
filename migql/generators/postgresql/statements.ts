import type {
    AlterTable, ColumnChange, ColumnConstraint, ColumnDefinition, ConstraintRule, Delete, Expression, Statement, TableConstraint, DeleteRule, Update
} from '../../src/generated/ast.js';
import { chosenName } from './chosen-name.js';
import { dataType, expression, select } from './expressions.js';
import { name } from './names.js';
import { deleteRuleText } from '../../src/actions/parameters.js';

/** A construct that the generator does not translate yet. */
export class NotGeneratedYet extends Error { }

/** One PostgreSQL statement, without the semicolon at its end. */
export interface Step {
    sql: string;
    /** Set for a statement that PostgreSQL refuses inside a transaction, such as `create index concurrently`. */
    outsideTransaction?: boolean;
    /** For a statement outside a transaction: what removes the rest of a failed attempt, such as an invalid index. */
    cleanup?: string;
    /**
     * What takes away what this step has done, such as a constraint that was added and not validated yet. A part that
     * stopped before its end and was repaired starts again at its first step, and its steps of before are undone
     * first. A step that leaves nothing behind, or nothing that stands in the way of a second run, has none.
     */
    undo?: string;
    /** Set for a step that belongs in the phase `finish` of a rolling upgrade, in a part whose other steps are of the phase `start`. */
    phase?: 'finish';
    /** Set for the step that drops the old column of a rename in two phases: see `PlanStep.renamed`. */
    renamed?: { table: string, from: string, to: string, carried: string[] };
}

/**
 * What a generator knows of the project, besides the part. With `phases`, the project upgrades while older instances
 * of the application run and the part has no phase of its own: an operation that breaks them is then generated in
 * its form for both phases.
 */
export interface Context {
    phases?: boolean;
    /** The prefix of the names of the ledger tables. What MIG-Ace creates for the time between the phases carries it. Default: `mig_`. */
    prefix?: string;
    /** With `phases`: the name that `schema/` gives the unique constraint of one column. Default: none. */
    uniqueOf?: (table: string, column: string) => string | undefined;
}

/**
 * The drop of a column in a rolling upgrade. The new version of the application does not know the column, so its
 * inserts leave it out: the mandatory rule goes at `start`. The older version still reads and writes the column, so
 * the column itself goes at `finish`.
 */
export function dropColumnInPhases(table: string, column: string): Step[] {
    return [
        { sql: `alter table ${name(table)} alter column ${name(column)} drop not null` },
        { sql: `alter table ${name(table)} drop column ${name(column)}`, phase: 'finish' },
    ];
}

/**
 * An index that is built while the application writes: PostgreSQL then takes no lock that blocks a write, and wants
 * the statement outside a transaction. A try that did not end leaves an index that is not valid, which goes before
 * the next try. `words` are what stands between `concurrently` and `on`.
 */
export function indexWhileWriting(index: string, unique: boolean, words: string, definition: string): Step {
    return {
        sql: `create ${unique ? 'unique ' : ''}index concurrently ${words}${index} ${definition}`,
        outsideTransaction: true,
        cleanup: `drop index if exists ${index}`,
        undo: `drop index if exists ${index}`,
    };
}

/** What takes a constraint away again that a step has added, for a part that starts again. `constraint` is the name as a statement writes it. */
export function dropConstraint(table: string, constraint: string): string {
    return `alter table ${name(table)} drop constraint if exists ${constraint}`;
}

/**
 * A unique constraint in a rolling upgrade: its index is built first, while the application writes, and the
 * constraint takes the index. A constraint without a name gets the one that PostgreSQL would choose.
 */
export function uniqueInPhases(table: string, constraint: string | undefined, columns: string[]): Step[] {
    const index = name(constraint ?? chosenName(table, columns, 'key'));
    return [
        indexWhileWriting(index, true, '', `on ${name(table)} (${names(columns)})`),
        { sql: `alter table ${name(table)} add constraint ${index} unique using index ${index}`, undo: dropConstraint(table, index) },
    ];
}

/**
 * `unique` in `add column` in a rolling upgrade: the column comes without the word, and its unique constraint is
 * built as every unique constraint of a `start` part is. `constraint` is the name that `schema/` gives it.
 */
export function addUniqueColumnInPhases(table: string, definition: ColumnDefinition, constraint: string | undefined): Step[] {
    const withoutUnique = { ...definition, constraints: definition.constraints.filter(each => each.$type !== 'ColumnUnique') };
    // The column is new, and no version of the application has written to it before the part has ended: it can go again.
    return [
        { sql: `alter table ${name(table)} add column ${column(withoutUnique)}`, undo: `alter table ${name(table)} drop column if exists ${name(definition.name)}` },
        ...uniqueInPhases(table, constraint, [definition.name]),
    ];
}

/**
 * A primary key that a part adds in a rolling upgrade. Its index is built first, while the application writes, and
 * the key takes the index. The key also makes its columns mandatory, and for a column that is not, PostgreSQL would
 * read the whole table under the lock that stops reads and writes. So a check constraint says first that no value is
 * missing; it is added without a look at the rows and validated apart, which lets writes go on, and PostgreSQL then
 * takes its word. The check constraint exists only on the way: it carries the prefix of the ledger and goes at the end.
 */
export function primaryKeyInPhases(table: string, constraint: string | undefined, columns: string[], prefix: string): Step[] {
    const key = name(constraint ?? chosenName(table, [], 'pkey'));
    const proof = name(`${prefix}pk_${table}`);
    const alter = `alter table ${name(table)}`;
    return [
        { sql: `${alter} add constraint ${proof} check (${columns.map(each => `${name(each)} is not null`).join(' and ')}) not valid`, undo: dropConstraint(table, proof) },
        { sql: `${alter} validate constraint ${proof}` },
        indexWhileWriting(key, true, '', `on ${name(table)} (${names(columns)})`),
        { sql: `${alter} add constraint ${key} primary key using index ${key}`, undo: dropConstraint(table, key) },
        { sql: `${alter} drop constraint ${proof}` },
    ];
}

/**
 * The PostgreSQL statement for one statement of the statement language.
 * `do` runs what was written: one statement in, one statement out, and nothing added.
 */
export function statement(node: Statement): Step {
    switch (node.$type) {
        case 'CreateTable': return {
            sql: [
                `create table ${name(node.name)} (`,
                node.elements.map(element => '    ' + (element.$type === 'ColumnDefinition' ? column(element) : constraint(element))).join(',\n'),
                ')',
            ].join('\n'),
        };
        case 'AlterTable': return { sql: `alter table ${name(node.table)} ${alterAction(node.action)}` };
        case 'CreateIndex': return {
            sql: `create ${node.unique ? 'unique ' : ''}index ${node.concurrently ? 'concurrently ' : ''}` +
                `${name(node.name)} on ${name(node.table)} (${names(node.columns)})`,
            outsideTransaction: node.concurrently,
            ...(node.concurrently ? { cleanup: `drop index if exists ${name(node.name)}` } : {}),
        };
        case 'DropTable': return { sql: `drop table ${name(node.name)}` };
        case 'DropIndex': return {
            sql: `drop index ${node.concurrently ? 'concurrently ' : ''}${name(node.name)}`,
            outsideTransaction: node.concurrently,
        };
        case 'Update':
        case 'Delete': return { sql: `${changeOf(node)}${where(node.condition)}` };
        case 'Insert': return {
            sql: `insert into ${name(node.table)} (${names(node.columns)}) ` +
                (node.query ? select(node.query) : `values (${node.values.map(expression).join(', ')})`),
        };
        case 'RemovedEnsureColumn':
        case 'RemovedRenameColumn':
            throw new Error('This statement became an action and cannot be generated.');
    }
}

function alterAction(action: AlterTable['action']): string {
    switch (action.$type) {
        case 'AddColumn': return `add column ${column(action.column)}`;
        case 'AddConstraint': return `add ${constraint(action.constraint)}`;
        case 'DropColumn': return `drop column ${name(action.column)}`;
        case 'DropConstraint': return `drop constraint ${name(action.name)}`;
        case 'AlterColumn': return `alter column ${name(action.column)} ${columnChange(action.change)}`;
        case 'RenameColumn': return `rename column ${name(action.column)} to ${name(action.newName)}`;
    }
}

export function names(written: string[]): string {
    return written.map(name).join(', ');
}

/** An update or a delete that runs in portions: the text before the range of a portion and the text after it. */
export function batched(node: Update | Delete): { before: string, after: string } {
    return {
        before: `${changeOf(node)} where `,
        after: node.condition ? ` and (${expression(node.condition)})` : '',
    };
}

/** An update or a delete up to its condition. */
function changeOf(node: Update | Delete): string {
    const table = `${name(node.table)}${alias(node.alias)}`;
    return node.$type === 'Update'
        ? `update ${table} set ${node.assignments.map(assignment => `${name(assignment.column)} = ${expression(assignment.value)}`).join(', ')}`
        : `delete from ${table}`;
}

function alias(written: string | undefined): string {
    return written ? ` ${name(written)}` : '';
}

function where(condition: Expression | undefined): string {
    return condition ? ` where ${expression(condition)}` : '';
}

function columnChange(change: ColumnChange): string {
    switch (change.$type) {
        case 'SetNotNull': return 'set not null';
        case 'DropNotNull': return 'drop not null';
        // The conversion of the values that are there, where the author gives one: an expression over the column.
        case 'SetType': return `type ${dataType(change.type)}${change.using ? ` using ${expression(change.using)}` : ''}`;
        case 'SetDefault': return `set default ${expression(change.value)}`;
        case 'DropDefault': return 'drop default';
    }
}

export function column(definition: ColumnDefinition): string {
    return [name(definition.name), dataType(definition.type), ...definition.constraints.map(columnConstraint)].join(' ');
}

function columnConstraint(node: ColumnConstraint): string {
    switch (node.$type) {
        case 'NotNull': return 'not null';
        case 'DefaultValue': return `default ${expression(node.value)}`;
        case 'ColumnCheck': return `check (${expression(node.condition)})`;
        case 'ColumnReferences': return `references ${name(node.table)}${node.column ? ` (${name(node.column)})` : ''}${onDelete(node.onDelete)}`;
        case 'ColumnPrimaryKey': return 'primary key';
        case 'ColumnUnique': return 'unique';
    }
}

function constraint(node: TableConstraint): string {
    return (node.name ? `constraint ${name(node.name)} ` : '') + constraintRule(node.rule);
}

function constraintRule(rule: ConstraintRule): string {
    switch (rule.$type) {
        case 'PrimaryKey': return `primary key (${names(rule.columns)})`;
        case 'Unique': return `unique (${names(rule.columns)})`;
        case 'Check': return `check (${expression(rule.condition)})`;
        case 'ForeignKey': return `foreign key (${names(rule.columns)}) references ${name(rule.table)}` +
            (rule.referenced.length > 0 ? ` (${names(rule.referenced)})` : '') + onDelete(rule.onDelete);
    }
}

/** What happens to a row whose referenced row is deleted, after a foreign key. */
export function onDelete(rule: DeleteRule | undefined): string {
    return rule ? ` on delete ${deleteRuleText(rule.rule)}` : '';
}
