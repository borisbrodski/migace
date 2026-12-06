import type { Column, Domain, ForeignKey, Index, KeyConstraint, MaterializedView, Sequence, Table } from '@migace/core';
import { ADMINISTRATOR_TEXTS } from '@migace/migql';
import type { Change } from './changes.js';
import { migqlDefault, migqlType, name, postgresqlType, slug } from './sql.js';

/** A statement of MigQL, an action with its parameters in their order, or SQL of PostgreSQL. */
export type PartBody =
    | { do: string }
    | { action: string, parameters: Array<[string, string]> }
    | { native: string };

/** A part that `mig make` writes, before it is placed in a snippet. */
export interface GeneratedPart {
    /** The table or the object that the part belongs to. Without a name for the snippet, each gets a snippet of its own. */
    owner: string;
    name: string;
    /** `+` adds, `~` changes, `-` removes. */
    sign: '+' | '~' | '-';
    /** One sentence on what the part changes, with the names of the objects. */
    summary: string;
    /** The kind of change in words, such as `add column`, and the names of its table and objects: what an LLM sees of the part. */
    kind: string;
    objects: string[];
    /** The construct of MigQL whose text for administrators the doc has, such as `create-table`. */
    construct?: string;
    /** What the part changes, for the administrator: the summary, then the text of its construct. */
    doc: string;
    body: PartBody;
    /** What is still to decide. The statement holds `?` where the answer goes. */
    todo?: string;
    /** The part removes a column or a table, and their data with it. */
    dropsData?: boolean;
    /** The removal was accepted without a question, because nobody could be asked. */
    unconfirmed?: string;
    /** What the part makes exist or go, and what has to exist or be gone before it runs. For the order of the parts. */
    provides: string[];
    requires: string[];
    /** A table whose rows the test data has to cover: the part creates it or changes its columns. */
    testTable?: string;
}

/**
 * What `mig make` cannot know and asks the author. Nothing as an answer means that nobody could be asked: a value,
 * a rename or a conversion then becomes a `todo`, and a removal is accepted with a note.
 */
export interface Questions {
    /** A MigQL expression for the rows of the table that exist. */
    valueForRows(table: string, column: Column): Promise<string | undefined>;
    /** `what` is `column customer.mail customer.email` or `table customer client`, split as from and to. */
    isRename(from: string, to: string): Promise<boolean | undefined>;
    confirmRemoval(what: string): Promise<boolean | undefined>;
    /** For a type that is not wider: an empty text converts as PostgreSQL does, any other text is the expression of `using`. */
    conversion(table: string, column: string, from: string, to: string): Promise<string | undefined>;
}

/** A part as the functions below build it; the doc, the name and the order come later. */
type Draft = Omit<GeneratedPart, 'summary' | 'doc' | 'provides' | 'requires'> & { sentence: string, provides?: string[], requires?: string[] };

const table = (tableName: string) => `table:${tableName}`;
const columnKey = (tableName: string, column: string) => `column:${tableName}.${column}`;

/** The parts for the changes, with unique names, in the order of the changes. */
export async function partsOf(changes: Change[], questions: Questions): Promise<GeneratedPart[]> {
    const drafts: Draft[] = [];
    for (const change of changes) {
        drafts.push(...await draftsOf(change, questions));
    }
    const used = new Map<string, number>();
    return drafts.map(({ sentence, provides, requires, ...draft }) => {
        const count = (used.get(draft.name) ?? 0) + 1;
        used.set(draft.name, count);
        const text = draft.construct ? ADMINISTRATOR_TEXTS[draft.construct] : undefined;
        return {
            ...draft,
            name: count === 1 ? draft.name : `${draft.name}-${count}`,
            summary: sentence,
            doc: [sentence, ...(draft.todo ? [`Still to decide: ${draft.todo}.`] : []), ...(text ? [text] : [])].join(' '),
            provides: provides ?? [],
            requires: requires ?? [],
        };
    });
}

const partName = (owner: string, what: string, object = '') => [slug(owner), what, slug(object)].filter(each => each !== '').join('-');

/**
 * The name of a part, and the facts that an LLM may see of it: the kind of change in words, such as `add foreign key`,
 * and the names of the objects. Never a value.
 */
function named(owner: string, what: string, object = '', kind = what.replace(/-/g, ' '), more: string[] = []): Pick<Draft, 'name' | 'kind' | 'objects'> {
    return { name: partName(owner, what, object), kind, objects: [owner, ...(object === '' ? [] : [object]), ...more] };
}

async function draftsOf(change: Change, questions: Questions): Promise<Draft[]> {
    switch (change.kind) {
        case 'create-table': return createTable(change.table);
        case 'drop-table': return removal(questions, `table ${change.table}`, {
            provides: change.references.map(target => `gone-references:${target}`),
            owner: change.table, ...named(change.table, 'drop-table'), sign: '-', sentence: `Removes the table ${change.table} and its rows.`, construct: 'drop-table',
            body: { do: `drop table ${name(change.table)}` }, requires: [`gone-references:${change.table}`],
        });
        case 'rename-table': return renameTable(change.from, change.to, questions);
        case 'add-column': return addColumn(change.table, change.column, questions);
        case 'drop-column': return dropColumn(change.table, change.column, questions);
        case 'rename-column': return renameColumn(change.table, change.from, change.to, questions);
        case 'change-type': return changeType(change, questions);
        case 'set-not-null': return setNotNull(change.table, change.column, questions);
        case 'drop-not-null': return [alterColumn(change.table, change.column, 'drop-not-null', 'drop not null', `Lets the column ${change.table}.${change.column} be empty.`)];
        case 'set-default': return [alterColumn(change.table, change.column, 'set-default', `set default ${migqlDefault(change.default) ?? change.default}`,
            `Gives the column ${change.table}.${change.column} the default ${change.default}.`, migqlDefault(change.default) === undefined)];
        case 'drop-default': return [alterColumn(change.table, change.column, 'drop-default', 'drop default', `Removes the default of the column ${change.table}.${change.column}.`)];
        case 'set-comment': return [setComment(change.on, change.comment)];
        case 'add-primary-key': return [addKey(change.table, change.constraint, 'primary key')];
        case 'add-unique': return [addKey(change.table, change.constraint, 'unique')];
        case 'add-foreign-key': return [addForeignKey(change.table, change.foreignKey)];
        case 'add-check': return [{
            owner: change.table, ...named(change.table, 'add', change.check.name, 'add check'), sign: '+', construct: 'constraint-add-check',
            sentence: `Adds the check ${change.check.name} to ${change.table}.`,
            body: migqlCheck(change.check.expression)
                ? { action: 'constraint-add-check', parameters: [['name', change.check.name], ['table', change.table], ['check', change.check.expression]] }
                : { native: `alter table ${name(change.table)} add constraint ${name(change.check.name)} check ${change.check.expression}` },
            requires: [table(change.table)],
        }];
        case 'drop-primary-key':
        case 'drop-unique':
        case 'drop-check':
        case 'drop-foreign-key': return [{
            owner: change.table, ...named(change.table, 'drop', change.constraint, 'drop constraint'), sign: '-', sentence: `Removes the constraint ${change.constraint} of ${change.table}.`,
            body: { native: `alter table ${name(change.table)} drop constraint ${name(change.constraint)}` },
            provides: change.kind === 'drop-foreign-key' ? [`gone-references:${change.target}`] : [],
        }];
        case 'rename-constraint': return [{
            owner: change.table, ...named(change.table, 'rename', change.from, 'rename constraint', [change.to]), sign: '~', sentence: `Renames the constraint ${change.from} of ${change.table} to ${change.to}.`,
            body: { native: `alter table ${name(change.table)} rename constraint ${name(change.from)} to ${name(change.to)}` },
        }];
        case 'add-index': return [addIndex(change.table, change.index, true)];
        case 'drop-index': return [{
            owner: change.table, ...named(change.table, 'drop', change.index, 'drop index'), sign: '-', sentence: `Removes the index ${change.index} of ${change.table}.`, construct: 'drop-index',
            body: { do: `drop index ${name(change.index)}` },
        }];
        case 'rename-index': return [{
            owner: change.table, ...named(change.table, 'rename', change.from, 'rename index', [change.to]), sign: '~', sentence: `Renames the index ${change.from} of ${change.table} to ${change.to}.`,
            body: { native: `alter index ${name(change.from)} rename to ${name(change.to)}` },
        }];
        case 'create-sequence': return [native(change.sequence.name, 'create-sequence', '+', `Creates the sequence ${change.sequence.name}.`, sequenceSql('create', change.sequence))];
        case 'change-sequence': return [native(change.to.name, 'change-sequence', '~', `Changes the sequence ${change.to.name}.`, sequenceSql('alter', change.to))];
        case 'drop-sequence': return [native(change.name, 'drop-sequence', '-', `Removes the sequence ${change.name}.`, `drop sequence ${name(change.name)}`)];
        case 'create-enum': return [native(change.enum.name, 'create-enum', '+', `Creates the enum ${change.enum.name}.`,
            `create type ${name(change.enum.name)} as enum (${change.enum.labels.map(literal).join(', ')})`)];
        case 'change-enum': return changeEnum(change.from.name, change.from.labels, change.to.labels);
        case 'drop-enum': return [native(change.name, 'drop-enum', '-', `Removes the enum ${change.name}.`, `drop type ${name(change.name)}`)];
        case 'create-domain': return [native(change.domain.name, 'create-domain', '+', `Creates the domain ${change.domain.name}.`, domainSql(change.domain))];
        case 'change-domain': return [
            native(change.to.name, 'drop-domain', '-', `Removes the domain ${change.to.name}, to create it again with its new definition.`, `drop domain ${name(change.to.name)}`),
            native(change.to.name, 'create-domain', '+', `Creates the domain ${change.to.name} with its new definition.`, domainSql(change.to)),
        ];
        case 'drop-domain': return [native(change.name, 'drop-domain', '-', `Removes the domain ${change.name}.`, `drop domain ${name(change.name)}`)];
        case 'create-materialized-view': return materializedView(change.view);
        case 'change-materialized-view': return [
            native(change.to.name, 'drop-materialized-view', '-', `Removes the materialized view ${change.to.name}, to create it again with its new definition.`,
                `drop materialized view ${name(change.to.name)}`),
            ...materializedView(change.to),
        ];
        case 'drop-materialized-view': return [native(change.name, 'drop-materialized-view', '-', `Removes the materialized view ${change.name}.`,
            `drop materialized view ${name(change.name)}`)];
        case 'left-to-schema':
        case 'extension': return [];
    }
}

const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

function native(owner: string, what: string, sign: Draft['sign'], sentence: string, sql: string, kind?: string): Draft {
    return { owner, ...named(owner, what, '', kind), sign, sentence, body: { native: sql } };
}

/** A column as `create table` and `add column` write it, in MigQL or, with `sql`, in PostgreSQL; nothing when MigQL cannot say it. */
function columnText(column: Column, sql = false): string | undefined {
    const type = sql ? postgresqlType(column) : migqlType(column);
    const value = column.default === undefined ? undefined : sql ? column.default : migqlDefault(column.default);
    if (type === undefined || (column.default !== undefined && value === undefined)) {
        return undefined;
    }
    return [name(column.name), type, ...(column.nullable ? [] : ['not null']), ...(value !== undefined ? [`default ${value}`] : [])].join(' ');
}

/** A check expression that MigQL can read: no casts, no array or pattern operators. */
const migqlCheck = (expression: string) => !/::|\bANY\b|\bARRAY\b|~/.test(expression);

function createTable(created: Table): Draft[] {
    const owner = created.name;
    const keys = [
        ...(created.primaryKey ? [`constraint ${name(created.primaryKey.name)} primary key (${created.primaryKey.columns.map(name).join(', ')})`] : []),
        ...created.uniques.map(unique => `constraint ${name(unique.name)} unique (${unique.columns.map(name).join(', ')})`),
        ...created.checks.map(check => `constraint ${name(check.name)} check ${check.expression}`),
    ];
    const migql = created.columns.map(column => columnText(column));
    const isNative = migql.some(text => text === undefined) || !created.checks.every(check => migqlCheck(check.expression));
    const lines = [...(isNative ? created.columns.map(column => columnText(column, true)!) : migql as string[]), ...keys];
    const statement = `create table ${name(owner)} (\n${lines.map(line => `  ${line}`).join(',\n')}\n)`;
    return [
        {
            owner, ...named(owner, 'create-table'), sign: '+', sentence: `Creates the table ${owner}.`, construct: 'create-table', testTable: owner,
            body: isNative ? { native: statement } : { do: statement }, provides: [table(owner), ...created.columns.map(column => columnKey(owner, column.name))],
        },
        ...created.foreignKeys.map(foreignKey => addForeignKey(owner, foreignKey)),
        ...created.indexes.map(index => addIndex(owner, index, false)),
    ];
}

function addForeignKey(owner: string, foreignKey: ForeignKey): Draft {
    const columns = (list: string[]) => (list.length === 1 ? list[0] : `[${list.join(', ')}]`);
    const parameters: Array<[string, string]> = [['name', foreignKey.name], ['table', owner], ['columns', columns(foreignKey.columns)], ['references', foreignKey.target]];
    return {
        owner, ...named(owner, 'add', foreignKey.name, 'add foreign key', [foreignKey.target]), sign: '+', construct: 'constraint-add-foreign-key',
        sentence: `Adds the foreign key ${foreignKey.name} from ${owner} to ${foreignKey.target}.`,
        body: foreignKey.onUpdate !== 'no action' ? { native: `alter table ${name(owner)} add constraint ${name(foreignKey.name)} foreign key (${foreignKey.columns.map(name).join(', ')}) ` +
            `references ${name(foreignKey.target)} (${foreignKey.targetColumns.map(name).join(', ')}) on update ${foreignKey.onUpdate} on delete ${foreignKey.onDelete}` } : {
            action: 'constraint-add-foreign-key',
            parameters: [...parameters, ...(foreignKey.onDelete !== 'no action' ? [['on-delete', foreignKey.onDelete] as [string, string]] : [])],
        },
        requires: [table(owner), table(foreignKey.target), ...foreignKey.columns.map(column => columnKey(owner, column))],
    };
}

function addKey(owner: string, key: KeyConstraint, rule: 'primary key' | 'unique'): Draft {
    return {
        owner, ...named(owner, 'add', key.name, rule === 'unique' ? 'add unique constraint' : 'add primary key'), sign: '+', sentence: `Adds the ${rule === 'unique' ? 'unique constraint' : 'primary key'} ${key.name} to ${owner}.`,
        construct: 'alter-table-add-constraint',
        body: { do: `alter table ${name(owner)} add constraint ${name(key.name)} ${rule} (${key.columns.map(name).join(', ')})` },
        requires: [table(owner), ...key.columns.map(column => columnKey(owner, column))],
    };
}

/** A new index; on a table that exists before the snippet it is built concurrently, so that writes go on. */
function addIndex(owner: string, index: Index, concurrently: boolean, sentenceOwner = owner): Draft {
    const plain = index.method === 'btree' && index.condition === undefined && index.columns.every(column => /^[A-Za-z_][\w ]*$/.test(column) || /^"[^"]+"$/.test(column));
    const head = `create ${index.unique ? 'unique ' : ''}index ${concurrently ? 'concurrently ' : ''}${name(index.name)} on ${name(owner)}`;
    return {
        owner, ...named(owner, 'add', index.name, 'add index'), sign: '+', sentence: `Adds the index ${index.name} on ${sentenceOwner}.`, construct: 'create-index',
        body: plain ? { do: `${head} (${index.columns.map(column => name(column.replace(/^"|"$/g, ''))).join(', ')})` }
            : { native: `${head} using ${index.method} (${index.columns.join(', ')})${index.condition ? ` where ${index.condition}` : ''}` },
        requires: [table(owner)],
    };
}

/**
 * A removal that the author confirms. Not confirmed, it is a todo that keeps the statement, so that deleting the `todo`
 * line is the decision; nobody to ask, it is accepted with a note.
 */
async function removal(questions: Questions, what: string, part: Draft): Promise<Draft[]> {
    const confirmed = await questions.confirmRemoval(what);
    if (confirmed === false) {
        return [{ ...part, todo: `Decide whether the ${what} is removed; its data would be lost` }];
    }
    return [{ ...part, dropsData: true, ...(confirmed === undefined ? { unconfirmed: what } : {}) }];
}

async function addColumn(owner: string, column: Column, questions: Questions): Promise<Draft[]> {
    const added = (text: string, isNative: boolean): Draft => ({
        owner, ...named(owner, 'add-column', column.name), sign: '+', sentence: `Adds the column ${owner}.${column.name}.`, construct: 'alter-table-add-column',
        testTable: owner, body: isNative ? { native: `alter table ${name(owner)} add column ${text}` } : { do: `alter table ${name(owner)} add column ${text}` },
        provides: [columnKey(owner, column.name)], requires: [table(owner)],
    });
    if (column.nullable || column.default !== undefined) {
        const migql = columnText(column);
        return [migql !== undefined ? added(migql, false) : added(columnText(column, true)!, true)];
    }
    // A mandatory column without a default: the rows that exist need a value first.
    const empty = { ...column, nullable: true };
    const migql = columnText(empty);
    return [migql !== undefined ? added(migql, false) : added(columnText(empty, true)!, true), ...await setNotNull(owner, column, questions)];
}

async function setNotNull(owner: string, column: Column, questions: Questions): Promise<Draft[]> {
    const value = await questions.valueForRows(owner, column);
    return [
        {
            owner, ...named(owner, 'fill', column.name), sign: '~', sentence: `Fills the empty rows of the column ${owner}.${column.name}.`, construct: 'update',
            body: { do: `update ${name(owner)} set ${name(column.name)} = ${value ?? '?'} where ${name(column.name)} is null` },
            ...(value === undefined ? { todo: `Choose a value for the rows of ${owner} that exist` } : {}),
            provides: [`filled:${owner}.${column.name}`], requires: [columnKey(owner, column.name)],
        },
        {
            owner, ...named(owner, 'set-not-null', column.name), sign: '~', sentence: `Makes the column ${owner}.${column.name} mandatory.`, construct: 'column-set-not-null',
            testTable: owner, body: { action: 'column-set-not-null', parameters: [['table', owner], ['column', column.name]] }, requires: [`filled:${owner}.${column.name}`],
        },
    ];
}

function dropColumn(owner: string, column: string, questions: Questions): Promise<Draft[]> {
    return removal(questions, `column ${owner}.${column}`, {
        owner, ...named(owner, 'drop-column', column), sign: '-', sentence: `Removes the column ${owner}.${column} and its values.`, construct: 'alter-table-drop-column',
        testTable: owner, body: { do: `alter table ${name(owner)} drop column ${name(column)}` },
    });
}

async function renameColumn(owner: string, from: Column, to: Column, questions: Questions): Promise<Draft[]> {
    const answer = await questions.isRename(`column ${owner}.${from.name}`, `${owner}.${to.name}`);
    if (answer === false) {
        return [...await addColumn(owner, to, questions), ...await dropColumn(owner, from.name, questions)];
    }
    return [{
        owner, ...named(owner, 'rename-column', from.name, undefined, [to.name]), sign: '~', sentence: `Renames the column ${owner}.${from.name} to ${to.name}.`, construct: 'column-rename',
        testTable: owner, body: { action: 'column-rename', parameters: [['table', owner], ['from', from.name], ['to', to.name]] },
        ...(answer === undefined ? { todo: `Decide whether ${owner}.${from.name} is renamed to ${owner}.${to.name}; if not, add ${owner}.${to.name} and remove ${owner}.${from.name}` } : {}),
        provides: [columnKey(owner, to.name)], requires: [table(owner)],
    }];
}

async function renameTable(from: Table, to: Table, questions: Questions): Promise<Draft[]> {
    const answer = await questions.isRename(`table ${from.name}`, to.name);
    if (answer === false) {
        return [...createTable(to), ...await draftsOf({ kind: 'drop-table', table: from.name, references: from.foreignKeys.map(foreignKey => foreignKey.target) }, questions)];
    }
    return [{
        owner: from.name, ...named(from.name, 'rename-table', '', undefined, [to.name]), sign: '~', sentence: `Renames the table ${from.name} to ${to.name}.`, testTable: to.name,
        body: { native: `alter table ${name(from.name)} rename to ${name(to.name)}` },
        ...(answer === undefined ? { todo: `Decide whether the table ${from.name} is renamed to ${to.name}; if not, create ${to.name} and remove ${from.name}` } : {}),
        provides: [table(to.name), ...to.columns.map(column => columnKey(to.name, column.name))],
    }];
}

function alterColumn(owner: string, column: string, what: string, change: string, sentence: string, isNative = false): Draft {
    const statement = `alter table ${name(owner)} alter column ${name(column)} ${change}`;
    return {
        owner, ...named(owner, what, column), sign: '~', sentence, construct: 'alter-table-alter-column', body: isNative ? { native: statement } : { do: statement },
        requires: [columnKey(owner, column)],
    };
}

async function changeType(change: Extract<Change, { kind: 'change-type' }>, questions: Questions): Promise<Draft[]> {
    const { table: owner, column, from, to } = change;
    const type = migqlType(to);
    const sentence = `Changes the type of the column ${owner}.${column} from ${postgresqlType(from)} to ${postgresqlType(to)}.`;
    if (change.wider) {
        // A wider type is always one of MigQL: bigint, integer, a longer varchar, text, or a larger numeric.
        return [{ ...alterColumn(owner, column, 'widen', `type ${type!}`, sentence), testTable: owner }];
    }
    const using = await questions.conversion(owner, column, postgresqlType(from), postgresqlType(to));
    const part = { ...alterColumn(owner, column, 'change-type', `type ${using ? postgresqlType(to) : type ?? postgresqlType(to)}${using ? ` using ${using}` : ''}`,
        sentence, Boolean(using) || type === undefined), testTable: owner };
    return [using === undefined ? { ...part, todo: `Confirm the new type of ${owner}.${column}, ${postgresqlType(from)} to ${postgresqlType(to)}, or give the conversion with using` } : part];
}

function setComment(on: string, comment: string | undefined): Draft {
    const [kind, target] = on.split(' ');
    const owner = target.split('.')[0];
    return {
        owner, ...named(owner, 'comment', kind === 'column' ? target.split('.')[1] : '', `set comment on ${kind}`), sign: '~',
        sentence: comment === undefined ? `Removes the comment on the ${on}.` : `Sets the comment on the ${on}.`,
        body: { native: `comment on ${kind} ${target.split('.').map(name).join('.')} is ${comment === undefined ? 'null' : literal(comment)}` },
        requires: [kind === 'column' ? columnKey(owner, target.split('.')[1]) : table(owner)],
    };
}

function sequenceSql(verb: 'create' | 'alter', sequence: Sequence): string {
    return `${verb} sequence ${name(sequence.name)} as ${sequence.type} increment by ${sequence.increment} minvalue ${sequence.min} maxvalue ${sequence.max}` +
        `${verb === 'create' ? ` start with ${sequence.start}` : ''} cache ${sequence.cache} ${sequence.cycle ? 'cycle' : 'no cycle'}`;
}

function domainSql(domain: Domain): string {
    return [`create domain ${name(domain.name)} as ${domain.type}`, ...(domain.default !== undefined ? [`default ${domain.default}`] : []),
        ...(domain.nullable ? [] : ['not null']), ...domain.checks.map(check => `constraint ${name(check.name)} ${check.expression}`)].join(' ');
}

/** Labels added at the end, one part each; any other change of the labels is a todo. */
function changeEnum(owner: string, from: string[], to: string[]): Draft[] {
    const appended = to.length > from.length && from.every((label, index) => to[index] === label);
    if (appended) {
        return to.slice(from.length).map(label => native(owner, `add-value-${slug(label)}`, '~', `Adds ${label} to the labels of the enum ${owner}.`,
            `alter type ${name(owner)} add value ${literal(label)}`, 'add enum label'));
    }
    return [{
        ...native(owner, 'change-enum', '~', `Changes the labels of the enum ${owner}.`, '?'),
        todo: `Change the labels of ${owner} from ${from.join(', ')} to ${to.join(', ')}; PostgreSQL can only add labels, so the values need a conversion`,
    }];
}

function materializedView(view: MaterializedView): Draft[] {
    return [
        native(view.name, 'create-materialized-view', '+', `Creates the materialized view ${view.name} and fills it.`,
            `create materialized view ${name(view.name)} as\n${view.definition.replace(/;\s*$/, '')}`),
        ...view.indexes.map(index => {
            const part = addIndex(view.name, index, false, `the materialized view ${view.name}`);
            const body = 'do' in part.body ? { native: `create ${index.unique ? 'unique ' : ''}index ${name(index.name)} on ${name(view.name)} using ${index.method} (${index.columns.join(', ')})` } : part.body;
            return { ...part, body };
        }),
    ];
}
