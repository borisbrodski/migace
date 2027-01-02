import { printed } from './changes.js';
import { type Column, type IdentityOptions, type Domain, type ForeignKey, type Index, type KeyConstraint, type MaterializedView, referringTables, type SchemaModel, type Sequence, type Table } from '@openbrod/migace-core';
import { ADMINISTRATOR_TEXTS, expressionProblem, inSpelling, statementProblem } from '@openbrod/migace-migql';
import type { Change, DescribedColumn, RenameQuestion } from './changes.js';
import { copyProposal, holdsItsRows, readByCopy } from './moves.js';
import type { CheckQuestion } from './passing-rows.js';
import { hasSqlValueWord, migqlDefault, migqlType, name, partSlug, postgresqlType, slug } from './sql.js';
import { TODO } from './todos.js';

/** The spelling that the project uses most for a function, by the main name of the function, where it is not the main name. */
export type Spellings = Map<string, string>;

/** A statement of MigQL, an action with its parameters in their order, or SQL of PostgreSQL. */
export type PartBody =
    | { do: string }
    /** `newColumn`: the items of the list `new-column` of a column-rename, each a statement of MigQL or `postgresql: <SQL>`. */
    | { action: string, parameters: Array<[string, string]>, newColumn?: string[] }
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
    /** What the part changes, for the administrator: the summary, and in a full doc the text of its construct. */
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
    /** A table whose rows the test data has to cover: the part creates it or changes the shape of its columns. */
    testTable?: string;
    /** For a removal whose columns other tables of the same `mig make` get: those tables. The author may copy rows to them first, so they are one snippet. */
    copiesTo?: string[];
    /** For such a removal: the columns that the proposed copy reads, as `<table>.<column>`. The todo stands before the first part that takes one away. */
    copyReads?: string[];
    /** For the removal of a column: the column, as `<table>.<column>`. */
    drops?: string;
    /** For a new foreign key: the table that it points to, and whether a row can be inserted before the row it points to. For the order of the test rows. */
    pointsTo?: { table: string, waits: boolean };
}

/**
 * What `mig make` cannot know and asks the author. Nothing as an answer means that nobody could be asked: a value,
 * a rename or a conversion then becomes a `todo`, and a removal is accepted with a note.
 */
export interface Questions {
    /** A MigQL expression for the rows of the table that exist. */
    valueForRows(table: string, column: Column): Promise<string | undefined>;
    /** Asked while the schemas are compared, see `changesBetween`. */
    isRename: RenameQuestion;
    confirmRemoval(what: string): Promise<boolean | undefined>;
    /** For a type that is not wider: an empty text converts as PostgreSQL does, any other text is the expression of `using`. */
    conversion(table: string, column: string, from: string, to: string): Promise<string | undefined>;
    /** A value for a column of a check that a test row does not pass. */
    valueForCheck: CheckQuestion;
    /**
     * The time zone in which the times of a column were written, for a column that changes between a time without a
     * zone and a time with one. Nothing, or no such question at all, where nobody can be asked.
     */
    timeZone?(table: string, column: string): Promise<string | undefined>;
}

/** A part as the functions below build it; the doc, the name and the order come later. */
type Draft = Omit<GeneratedPart, 'summary' | 'doc' | 'provides' | 'requires'> & { sentence: string, provides?: string[], requires?: string[] };

/**
 * What a part gives and what a part needs, by which the parts are ordered. A need that no part gives is there already;
 * a need that several parts give waits for all of them.
 */
const KEY = {
    table: (table: string) => `table:${table}`,
    column: (table: string, column: string) => `column:${table}.${column}`,
    /** Every row of the column has a value. */
    filled: (table: string, column: string) => `filled:${table}.${column}`,
    /** An enum or a domain exists. */
    type: (type: string) => `type:${type}`,
    sequence: (sequence: string) => `sequence:${sequence}`,
    /** The columns are a primary key or a unique constraint, so that a foreign key can point to them. */
    unique: (table: string, columns: string[]) => `unique:${table}(${columns.join(',')})`,
    /** No table, index or key has the name any more. */
    free: (taken: string) => `free:${taken}`,
    /** The removals of the table whose columns move to other tables are written: the copies stand before them. */
    copied: (table: string) => `copied:${table}`,
    /** A constraint, an index, a sequence or a type of this name is made: its comment comes behind. */
    made: (made: string) => `made:${made}`,
    /** The foreign keys that pointed to the table and go are gone. */
    unreferenced: (table: string) => `unreferenced:${table}`,
    /** The constraints and indexes of the table that go are gone: a column takes those that use it with it. */
    unconstrained: (table: string) => `unconstrained:${table}`,
    /** A materialized view of this run is gone, or is there: another one that is built on it goes before it and comes behind it. */
    viewGone: (view: string) => `view-gone:${view}`,
    viewThere: (view: string) => `view-there:${view}`,
    /** The materialized views that go are gone; they may read any table. */
    VIEWS_GONE: 'materialized-views-gone',
    /** Every change of a table is done. */
    TABLES: 'tables',
};

const OF_AN_OBJECT = /-(sequence|enum|domain|materialized-view)$/;

/** Where a part stands among the tables: a materialized view goes before them and comes after them, and a type or a sequence goes after them. */
function inPhase(change: Change, draft: Draft): Draft {
    const more = (provides: string[], requires: string[]): Draft => ({ ...draft, provides: [...(draft.provides ?? []), ...provides], requires: [...(draft.requires ?? []), ...requires] });
    if (!OF_AN_OBJECT.test(change.kind)) {
        return more([KEY.TABLES], [KEY.VIEWS_GONE]);
    }
    // A materialized view that is built on another one goes before it and comes behind it.
    if (change.kind === 'drop-materialized-view') {
        return more([KEY.VIEWS_GONE, KEY.viewGone(change.name)], (change.under ?? []).map(KEY.viewGone));
    }
    if (change.kind === 'create-materialized-view') {
        return more([KEY.viewThere(change.view.name)], [KEY.TABLES, ...(change.on ?? []).map(KEY.viewThere)]);
    }
    return change.kind.startsWith('drop-') ? more([], [KEY.TABLES]) : draft;
}

/**
 * The parts for the changes, with unique names, in the order of the changes. `schema` is A, the schema that the
 * changes lead to. A `short` doc is the sentence of the change; a `full` one has the text for administrators of the
 * construct too, which the script adds to a short one. `spellings` says how the project writes its functions.
 */
export async function partsOf(changes: Change[], questions: Questions, schema: SchemaModel, doc: 'short' | 'full' = 'short', spellings: Spellings = new Map(),
    reached: SchemaModel = schema): Promise<GeneratedPart[]> {
    const drafts: Draft[] = [];
    for (const change of changes) {
        const written = (await draftsOf(change, questions, schema, spellings)).map(draft => copiedFirst(change, changes, behindItsRename(change, changes, inPhase(change, draft)), schema, reached));
        // The last part of a change has made everything that the change names: a comment on one of those waits for it.
        const made = namesMadeBy(change).map(KEY.made);
        drafts.push(...written.map((draft, index) => (index === written.length - 1 && made.length > 0 ? { ...draft, provides: [...draft.provides ?? [], ...made] } : draft)));
    }
    const used = new Map<string, number>();
    return drafts.map(({ sentence, provides, requires, ...draft }) => {
        const count = (used.get(draft.name) ?? 0) + 1;
        used.set(draft.name, count);
        const text = draft.construct && doc === 'full' ? ADMINISTRATOR_TEXTS[draft.construct] : undefined;
        return {
            ...draft,
            name: count === 1 ? draft.name : `${draft.name}-${count}`,
            summary: sentence,
            // The question of a todo stands in the todo alone: the doc stays when the decision is made, and an administrator reads it.
            doc: [sentence, ...(text ? [text] : [])].join(' '),
            provides: provides ?? [],
            requires: requires ?? [],
        };
    });
}

/** The constraints, indexes, sequences and types that a change makes, by their names. */
function namesMadeBy(change: Change): string[] {
    switch (change.kind) {
        case 'create-table': return [...(change.table.primaryKey ? [change.table.primaryKey] : []), ...change.table.uniques, ...change.table.foreignKeys, ...change.table.checks, ...change.table.indexes].map(each => each.name);
        case 'add-primary-key': case 'add-unique': return [change.constraint.name];
        case 'add-foreign-key': return [change.foreignKey.name];
        case 'add-check': return [change.check.name];
        case 'add-index': return [change.index.name];
        case 'create-sequence': return [change.sequence.name];
        case 'create-enum': return [change.enum.name];
        case 'create-domain': return [change.domain.name];
        default: return [];
    }
}

/**
 * M7.28-AC-06: a removal whose columns another table of the same `mig make` gets is a todo that proposes the copy.
 * `mig make` copies nothing itself: whether the values move is the author's to say. A removal that the author has
 * still to decide keeps that todo.
 */
function copiedFirst(change: Change, changes: Change[], draft: Draft, schema: SchemaModel, reached: SchemaModel): Draft {
    if ((change.kind !== 'drop-column' && change.kind !== 'drop-table') || draft.todo !== undefined) {
        return draft;
    }
    if (change.moved === undefined) {
        // A column that goes and moves nowhere may tell which rows of its table belong where: it goes behind the copies.
        const copies = changes.some(other => other.kind === 'drop-column' && other.table === change.table && other.moved !== undefined);
        return copies ? { ...draft, requires: [...draft.requires ?? [], KEY.copied(change.table)] } : draft;
    }
    const columns = [...new Set(change.moved.flatMap(move => move.columns))];
    const [first] = change.moved;
    const proposals = change.moved.map(move => copyProposal(change.table, move, schema, reached));
    const more = { among: change.moved.find(move => move.among)?.among, alsoLost: change.moved.find(move => move.alsoLost)?.alsoLost, held: proposals.some(holdsItsRows) };
    // M7.40-AC-05: a reference that becomes a table of links, or the other way round, which no name shows.
    const ofALink = first.link ? TODO.copyLinks.text(change.table, first.columns[0], first.to, proposals[0])
        : first.choice ? TODO.chooseLink.text(change.table, first.to, first.columns[0], proposals[0]) : undefined;
    if (ofALink !== undefined) {
        return { ...draft, todo: ofALink, copiesTo: [first.to], copyReads: readByCopy(change.table, first, schema, reached), provides: [...draft.provides ?? [], KEY.copied(change.table)] };
    }
    return { ...draft, provides: [...draft.provides ?? [], KEY.copied(change.table)], copiesTo: change.moved.map(move => move.to), copyReads: [...new Set(change.moved.flatMap(move => readByCopy(change.table, move, schema, reached)))], todo: TODO.copyFirst.text(change.table, change.kind === 'drop-table', columns, change.moved.map(move => move.to), proposals, change.moved.some(move => move.betweenThePhases), more) };
}

/**
 * A part that drops or renames an index or a constraint which the description of a renamed column names runs behind
 * that rename. Before it, the rename would find the thing gone and build it again.
 */
function behindItsRename(change: Change, changes: Change[], draft: Draft): Draft {
    const named = change.kind === 'drop-index' ? change.index
        : change.kind === 'drop-unique' || change.kind === 'drop-check' ? change.constraint
            : change.kind === 'rename-constraint' || change.kind === 'rename-index' ? change.from : undefined;
    const rename = changes.find(each => each.kind === 'rename-column' && each.table === (change as { table?: string }).table
        && [...each.described?.indexes ?? [], ...each.described?.uniques ?? [], ...each.described?.checks ?? []].some(object => object.name === named));
    return rename?.kind === 'rename-column' ? { ...draft, requires: [...(draft.requires ?? []), KEY.column(rename.table, rename.to)] } : draft;
}

/**
 * An expression in parentheses, as the statement of a computed column needs it. PostgreSQL gives `(net * 2)` with them
 * and `upper((name)::text)` without: they belong to the statement, not to the expression. An expression whose first
 * parenthesis closes at its end has them already.
 */
function inParentheses(expression: string): string {
    const text = expression.trim();
    let depth = 0;
    let quoted = false;
    for (let index = 0; index < text.length; index++) {
        const character = text[index];
        if (character === "'") {
            quoted = !quoted;
        } else if (!quoted && character === '(') {
            depth += 1;
        } else if (!quoted && character === ')') {
            depth -= 1;
        }
        // Outside every parenthesis before the end: the first one, if there is one, does not hold the whole.
        if (depth === 0 && index < text.length - 1) {
            return `(${text})`;
        }
    }
    return text.startsWith('(') ? text : `(${text})`;
}

const partName = (owner: string, what: string, object = '') => partSlug([slug(owner), what, slug(object)].filter(each => each !== '').join('-'));

/**
 * The name of a part, and the facts that an LLM may see of it: the kind of change in words, such as `add foreign key`,
 * and the names of the objects. Never a value.
 */
function named(owner: string, what: string, object = '', kind = what.replace(/-/g, ' '), more: string[] = []): Pick<Draft, 'name' | 'kind' | 'objects'> {
    return { name: partName(owner, what, object), kind, objects: [owner, ...(object === '' ? [] : [object]), ...more] };
}

/**
 * The statement under `do` when MigQL reads it, as SQL of PostgreSQL otherwise. The parser decides, so that a written
 * snippet always loads. Without a text in MigQL, because MigQL has no words for it, the statement is SQL.
 */
async function statement(migql: string | undefined, native: string = migql!): Promise<PartBody> {
    return migql !== undefined && await statementProblem(migql) === undefined ? { do: migql } : { native };
}

const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

async function draftsOf(change: Change, questions: Questions, schema: SchemaModel, spellings: Spellings): Promise<Draft[]> {
    switch (change.kind) {
        case 'create-table': return createTable(change.table, schema, spellings);
        case 'drop-table': return removal(questions, `table ${change.table}`, {
            owner: change.table, ...named(change.table, 'drop-table'), sign: '-', sentence: `Removes the table ${change.table} and its rows.`, construct: 'drop-table',
            body: await statement(`drop table ${name(change.table)}`),
            provides: [...change.references.map(KEY.unreferenced), KEY.free(change.table), ...change.frees.map(KEY.free)], requires: [KEY.unreferenced(change.table)],
        });
        case 'rename-table': return [{
            owner: change.to, ...named(change.to, 'rename-table', '', undefined, [change.from]), sign: '~', sentence: `Renames the table ${change.from} to ${change.to}.`, testTable: change.to,
            body: { native: `alter table ${name(change.from)} rename to ${name(change.to)}` },
            ...(change.undecided ? { todo: TODO.tableRename.text(change.from, change.to) } : {}),
            provides: [KEY.table(change.to), KEY.free(change.from)], requires: [KEY.free(change.to)],
        }];
        case 'add-column': return addColumn(change.table, change.column, questions);
        case 'drop-column': return removal(questions, `column ${change.table}.${change.column}`, {
            owner: change.table, ...named(change.table, 'drop-column', change.column), sign: '-', sentence: `Removes the column ${change.table}.${change.column} and its values.`,
            construct: 'alter-table-drop-column', testTable: change.table, drops: `${change.table}.${change.column}`, body: await statement(`alter table ${name(change.table)} drop column ${name(change.column)}`),
            requires: [KEY.unreferenced(change.table), KEY.unconstrained(change.table)],
        });
        case 'rename-column': return [{
            owner: change.table, ...named(change.table, 'rename-column', change.from, undefined, [change.to]), sign: '~', construct: 'column-rename',
            sentence: `Renames the column ${change.table}.${change.from} to ${change.to}.`, testTable: change.table,
            body: { action: 'column-rename', parameters: [['table', name(change.table)], ['from', name(change.from)], ['to', name(change.to)]],
                ...(change.described ? await newColumn(change.table, change.described, spellings) : {}) },
            ...(change.undecided ? { todo: TODO.columnRename.text(change.table, change.from, change.to) } : {}),
            // A name that the new column is to have and that something else of the table still holds is free first: that thing goes in a part before this one.
            provides: [KEY.column(change.table, change.to)],
            requires: [KEY.table(change.table), ...(change.described ? [...change.described.indexes, ...change.described.uniques, ...change.described.checks].map(each => KEY.free(each.name)) : [])],
        }];
        case 'change-type': return changeType(change, questions);
        case 'set-not-null': return setNotNull(change.table, change.column, questions, uniqueRuleOf(schema.tables.find(table => table.name === change.table), change.column.name));
        case 'drop-not-null': return [{ ...await alterColumn(change.table, change.column, 'drop-not-null', 'drop not null', `Lets the column ${change.table}.${change.column} be empty.`), testTable: change.table }];
        case 'set-default': return [{
            ...await alterColumn(change.table, change.column, 'set-default', migqlDefault(change.default) && `set default ${migqlDefault(change.default)}`,
                `Gives the column ${change.table}.${change.column} the default ${change.default}.`, `set default ${change.default}`),
            requires: [KEY.column(change.table, change.column), ...sequencesOf(change.default).map(KEY.sequence)],
        }];
        case 'drop-default': return [await alterColumn(change.table, change.column, 'drop-default', 'drop default', `Removes the default of the column ${change.table}.${change.column}.`)];
        case 'change-identity': return [changeIdentity(change)];
        case 'identity-options': {
            const words = OPTIONS_OF_AN_IDENTITY.filter(([key]) => change.from[key] !== change.to[key]).map(([key, word]) => (key === 'cycle' ? (change.to.cycle ? 'set cycle' : 'set no cycle') : `set ${word} ${String(change.to[key])}`));
            return [{
                owner: change.table, ...named(change.table, 'identity-options', change.column), sign: '~', sentence: `Changes how the database numbers the column ${change.table}.${change.column}.`,
                body: { native: `alter table ${name(change.table)} alter column ${name(change.column)} ${words.join(' ')}` }, requires: [KEY.column(change.table, change.column)],
            }];
        }
        case 'change-generated': return [{
            owner: change.table, ...named(change.table, 'change-generated', change.column.name, 'change generated column'), sign: '~',
            sentence: `Changes how the database computes the column ${change.table}.${change.column.name}.`, body: { native: '?' },
            todo: TODO.computed.text(change.table, change.column.name, change.column.generated, change.column.virtual === true),
            requires: [KEY.column(change.table, change.column.name)],
        }];
        case 'set-comment': return [setComment(change.table, change.column, change.comment)];
        case 'comment-on': {
            const target = change.table === undefined ? name(change.name) : `${name(change.name)} on ${name(change.table)}`;
            const on = `the ${change.what} ${change.name}`;
            return [{
                owner: change.table ?? change.name, ...(change.table === undefined ? named(change.name, 'comment') : named(change.table, 'comment', change.name)), sign: '~',
                sentence: change.comment === undefined ? `Removes the comment on ${on}.` : `Sets the comment on ${on}.`,
                body: { native: `comment on ${change.what} ${target} is ${change.comment === undefined ? 'null' : literal(change.comment)}` },
                // Behind the part that makes the object, where this run makes it.
                requires: [KEY.made(change.name)],
            }];
        }
        case 'add-primary-key': return [await addKey(change.table, change.constraint, 'primary key')];
        case 'add-unique': return [await addKey(change.table, change.constraint, 'unique')];
        case 'add-foreign-key': return [addForeignKey(change.table, change.foreignKey, schema)];
        case 'add-check': {
            const check = checkForms(change.check.expression, spellings);
            return [{
                owner: change.table, ...named(change.table, 'add', change.check.name, 'add check'), sign: '+', construct: 'constraint-add-check',
                sentence: `Adds the check ${change.check.name} to ${change.table}.`,
                body: saysMore(change.check.definition, PLAIN_CHECK)
                    ? { native: `alter table ${name(change.table)} add constraint ${name(change.check.name)} check ${check.native}${change.check.definition!.substring(PLAIN_CHECK.length)}` }
                    : check.migql !== undefined && await expressionProblem(check.migql) === undefined
                    ? { action: 'constraint-add-check', parameters: [['name', name(change.check.name)], ['table', name(change.table)], ['check', check.migql]] }
                    : { native: `alter table ${name(change.table)} add constraint ${name(change.check.name)} check ${check.native}` },
                // The columns that the check names: one of them may get its name from a rename of the same run, which comes first then.
                requires: [KEY.table(change.table), ...(change.check.columns ?? []).map(column => KEY.column(change.table, column))],
            }];
        }
        case 'drop-primary-key':
        case 'drop-unique':
        case 'drop-check':
        case 'drop-foreign-key': return [{
            owner: change.table, ...named(change.table, 'drop', change.constraint, 'drop constraint'), sign: '-', sentence: `Removes the constraint ${change.constraint} of ${change.table}.`,
            construct: 'alter-table-drop-constraint', body: await statement(`alter table ${name(change.table)} drop constraint ${name(change.constraint)}`),
            provides: [KEY.unconstrained(change.table), KEY.free(change.constraint), ...(change.references !== undefined ? [KEY.unreferenced(change.references)] : [])],
            // A key goes after the foreign keys that point to it.
            requires: change.kind === 'drop-primary-key' || change.kind === 'drop-unique' ? [KEY.unreferenced(change.table)] : [],
        }];
        case 'rename-constraint': return [{
            owner: change.table, ...named(change.table, 'rename', change.from, 'rename constraint', [change.to]), sign: '~', sentence: `Renames the constraint ${change.from} of ${change.table} to ${change.to}.`,
            body: { native: `alter table ${name(change.table)} rename constraint ${name(change.from)} to ${name(change.to)}` },
            provides: [KEY.free(change.from)], requires: [KEY.table(change.table), KEY.free(change.to)],
        }];
        case 'add-index': {
            // PostgreSQL has no build of an index of a partitioned table that lets the table be written meanwhile.
            const partitioned = schema.tables.find(table => table.name === change.table)?.partitioned === true;
            const index = await addIndex(change.table, change.index, { concurrently: !partitioned });
            return [partitioned ? { ...index, sentence: `${index.sentence} ${ON_A_PARTITIONED_TABLE}` } : index];
        }
        case 'partition-by-hand': return [{
            ...native(change.table, 'partition', '~', `Changes the partition ${change.table}.`, `select ${literal(`the statement for the partition ${change.table} is to write`)}`),
            todo: TODO.partition.text(change.table, change.what),
        }];
        case 'drop-index': return [{
            owner: change.table, ...named(change.table, 'drop', change.index, 'drop index'), sign: '-', sentence: `Removes the index ${change.index} of ${change.table}.`, construct: 'drop-index',
            body: await statement(`drop index ${name(change.index)}`), provides: [KEY.unconstrained(change.table), KEY.free(change.index)],
        }];
        case 'rename-index': return [{
            owner: change.table, ...named(change.table, 'rename', change.from, 'rename index', [change.to]), sign: '~', sentence: `Renames the index ${change.from} of ${change.table} to ${change.to}.`,
            body: { native: `alter index ${name(change.from)} rename to ${name(change.to)}` },
            provides: [KEY.free(change.from)], requires: [KEY.table(change.table), KEY.free(change.to)],
        }];
        case 'create-sequence': return [{
            ...native(change.sequence.name, 'create-sequence', '+', `Creates the sequence ${change.sequence.name}.`, sequenceSql('create', change.sequence)),
            provides: [KEY.sequence(change.sequence.name)],
        }, ...startBehindTheRows(change.sequence, change.feeds)];
        case 'rename-sequence': return [{
            ...native(change.to, 'rename-sequence', '~', `Renames the sequence ${change.from} to ${change.to}. It keeps the number that it has reached.`,
                `alter sequence ${name(change.from)} rename to ${name(change.to)}`),
            ...(change.undecided ? { todo: TODO.sequenceRename.text(change.from, change.to) } : {}),
            provides: [KEY.sequence(change.to)],
        }];
        case 'change-sequence': return [native(change.to.name, 'change-sequence', '~', `Changes the sequence ${change.to.name}.`, sequenceSql('alter', change.to))];
        case 'sequence-of-its-own': return [{
            ...native(change.name, 'sequence-of-its-own', '~', `Lets the sequence ${change.name} go from the column ${change.table}.${change.column}, which goes, so that the sequence stays.`,
                `alter sequence ${name(change.name)} owned by none`),
            provides: [KEY.unreferenced(change.table), KEY.unconstrained(change.table)],
        }];
        case 'drop-sequence': return [native(change.name, 'drop-sequence', '-', `Removes the sequence ${change.name}.`, `drop sequence ${name(change.name)}`)];
        case 'create-enum': return [{
            ...native(change.enum.name, 'create-enum', '+', `Creates the enum ${change.enum.name}.`, `create type ${name(change.enum.name)} as enum (${change.enum.labels.map(literal).join(', ')})`),
            provides: [KEY.type(change.enum.name)],
        }];
        case 'change-enum': return changeEnum(change.from.name, change.from.labels, change.to.labels);
        case 'drop-enum': return [native(change.name, 'drop-enum', '-', `Removes the enum ${change.name}.`, `drop type ${name(change.name)}`)];
        case 'create-domain': return [{ ...native(change.domain.name, 'create-domain', '+', `Creates the domain ${change.domain.name}.`, domainSql(change.domain)), provides: [KEY.type(change.domain.name)] }];
        case 'change-domain': return changeDomain(change.from, change.to, change.used);
        case 'drop-domain': return [native(change.name, 'drop-domain', '-', `Removes the domain ${change.name}.`, `drop domain ${name(change.name)}`)];
        case 'create-materialized-view': return materializedView(change.view);
        case 'drop-materialized-view': return [native(change.name, 'drop-materialized-view', '-', `Removes the materialized view ${change.name}.`,
            `drop materialized view ${name(change.name)}`)];
        case 'left-to-schema':
        case 'extension': return [];
    }
}

/**
 * What a renamed column has, as the items of `new-column`: the line of the column, then each index, unique constraint
 * and check constraint. An item is a statement of MigQL where MigQL reads it, and SQL of the database otherwise. The
 * line of the column has the default only where MigQL can write it: a default that it leaves out moves from the old
 * column. A column whose type MigQL does not read gets no description.
 */
export async function newColumn(table: string, described: DescribedColumn, spellings: Spellings = new Map()): Promise<{ newColumn?: string[] }> {
    const { column } = described;
    const value = column.default === undefined ? undefined : migqlDefault(column.default);
    const line = `alter table ${name(table)} add column ${[name(column.name), migqlType(column) ?? postgresqlType(column),
        ...(column.nullable ? [] : ['not null']), ...(value !== undefined ? [`default ${value}`] : [])].join(' ')}`;
    if (await statementProblem(line) !== undefined) {
        return {};
    }
    const items = [line];
    for (const index of described.indexes) {
        const columns = index.columns.map(indexedColumn);
        const head = `create ${index.unique ? 'unique ' : ''}index ${name(index.name)} on ${name(table)}`;
        const plain = index.method === 'btree' && index.condition === undefined && columns.every(each => each !== undefined) ? `${head} (${columns.map(each => name(each!)).join(', ')})` : undefined;
        items.push(plain !== undefined && await statementProblem(plain) === undefined ? plain
            : `postgresql: ${head} using ${index.method} (${index.columns.join(', ')})${index.condition ? ` where ${index.condition}` : ''}`);
    }
    items.push(...described.uniques.map(unique => `alter table ${name(table)} add constraint ${name(unique.name)} unique (${unique.columns.map(name).join(', ')})`));
    for (const check of described.checks) {
        const forms = checkForms(check.expression, spellings);
        const head = `alter table ${name(table)} add constraint ${name(check.name)} check`;
        const inMigql = forms.migql !== undefined && await expressionProblem(forms.migql) === undefined ? `${head} ${bracketed(forms.migql)}` : undefined;
        items.push(inMigql !== undefined && await statementProblem(inMigql) === undefined ? inMigql : `postgresql: ${head} ${bracketed(forms.native)}`);
    }
    return { newColumn: items };
}

/** A condition in one pair of brackets, as a check constraint takes it: PostgreSQL stores it with a pair around the whole already. */
const bracketed = (condition: string) => (/^\(.*\)$/s.test(condition) && balancedInside(condition) ? condition : `(${condition})`);

/** Whether the first bracket of a text closes at its last character. */
function balancedInside(text: string): boolean {
    let depth = 0;
    for (let at = 0; at < text.length; at++) {
        depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
        if (depth === 0 && at < text.length - 1) {
            return false;
        }
    }
    return depth === 0;
}

function native(owner: string, what: string, sign: Draft['sign'], sentence: string, sql: string, kind?: string): Draft {
    return { owner, ...named(owner, what, '', kind), sign, sentence, body: { native: sql } };
}

/** The sequences that a default takes its values from: `nextval('customer_no_seq'::regclass)`. */
function sequencesOf(stored: string | undefined): string[] {
    return [...(stored ?? '').matchAll(/nextval\('("?)([^'"]+)\1'::regclass\)/g)].map(match => match[2]);
}

/** What has to exist before a column of this type and with this default can: its enum or domain, and the sequence of its default. */
const columnNeeds = (column: Column) => [KEY.type(column.type.replace(/\[\]$/, '')), ...sequencesOf(column.default).map(KEY.sequence)];

/**
 * A column as `create table` and `add column` write it: as PostgreSQL stores it, and in MigQL, with the type and the
 * default as MigQL writes them. MigQL has no words for a default that is no constant, nor for a column that the
 * database numbers or computes.
 */
function columnForms(column: Column): { migql?: string, native: string } {
    const computed = column.generated !== undefined ? [`generated always as ${inParentheses(column.generated)} ${column.virtual ? 'virtual' : 'stored'}`] : column.identity ? [`generated ${column.identity} as identity${identityWords(column.type, column.identityOptions)}`] : [];
    const form = (type: string, value: string | undefined) =>
        [name(column.name), type, ...computed, ...(column.nullable ? [] : ['not null']), ...(value !== undefined ? [`default ${value}`] : [])].join(' ');
    const value = column.default === undefined ? undefined : migqlDefault(column.default);
    const inMigql = computed.length === 0 && (column.default === undefined || value !== undefined);
    return { ...(inMigql ? { migql: form(migqlType(column) ?? postgresqlType(column), value) } : {}), native: form(postgresqlType(column), column.default) };
}

/**
 * A check as PostgreSQL stores it, written so that PostgreSQL stores the same text again. A list of values for a
 * varchar column is stored as `(c)::text = ANY ((ARRAY['a'::character varying])::text[])`, and only `c IN ('a')` gives
 * that text back. In MigQL the values of the list stand without their type.
 */
function checkForms(stored: string, spellings: Spellings): { migql?: string, native: string } {
    // After a dump and a load PostgreSQL stores the list with a cast at each value, and the reader gives every list so:
    // `ANY (ARRAY[('a'::character varying)::text])`. It is read here as the list of an install.
    const expression = stored.replace(/\(ARRAY\[((?:\('(?:[^']|'')*'::character varying\)::text(?:, )?)+)\]\)/g,
        (_all, list: string) => `((ARRAY[${list.replace(/\(('(?:[^']|'')*'::character varying)\)::text/g, '$1')}])::text[])`);
    const written = (values: (list: string) => string) => expression.replace(/\(([^()]+)\)::text (= ANY|<> ALL) \(\(ARRAY\[(.*?)\]\)::text\[\]\)/g,
        (_all, column: string, operator: string, list: string) => `${column} ${operator === '= ANY' ? 'IN' : 'NOT IN'} (${values(list)})`);
    return { native: written(list => list), ...(hasSqlValueWord(expression) ? {} : { migql: inSpelling(written(list => list.replace(/('(?:[^']|'')*')::character varying/g, '$1')), spellings) }) };
}

async function createTable(created: Table, schema: SchemaModel, spellings: Spellings): Promise<Draft[]> {
    const owner = created.name;
    const keys = [...(created.primaryKey ? [created.primaryKey] : []), ...created.uniques];
    const checks = created.checks.map(check => ({ name: check.name, ...checkForms(check.expression, spellings) }));
    const columns = created.columns.map(columnForms);
    const key = (each: KeyConstraint, rule: 'primary key' | 'unique') => (saysMore(each.definition, `${rule.toUpperCase()} (${each.columns.map(printed).join(', ')})`)
        ? `constraint ${name(each.name)} ${each.definition}` : `constraint ${name(each.name)} ${rule} (${each.columns.map(name).join(', ')})`);
    const beside = (check: string) => created.checks.find(each => each.name === check)?.definition;
    const optionsOf = (check: string) => (saysMore(beside(check), PLAIN_CHECK) ? beside(check)!.substring(PLAIN_CHECK.length) : '');
    // A definition that says more is no MigQL: the statement is then written in the SQL of the database, which the check of the statement decides.
    const inMigql = [...columns, ...checks].every(each => each.migql !== undefined);
    const text = (form: 'migql' | 'native') => `create table ${name(owner)} (\n${[
        ...columns.map(column => column[form]),
        ...(created.primaryKey ? [key(created.primaryKey, 'primary key')] : []),
        ...created.uniques.map(unique => key(unique, 'unique')),
        ...checks.map(check => `constraint ${name(check.name)} check ${check[form]}${optionsOf(check.name)}`),
    ].map(line => `  ${line}`).join(',\n')}\n)`;
    return [
        {
            owner, ...named(owner, 'create-table'), sign: '+', sentence: `Creates the table ${owner}.`, construct: 'create-table', body: await statement(inMigql ? text('migql') : undefined, text('native')),
            testTable: owner,
            provides: [KEY.table(owner), ...created.columns.map(column => KEY.column(owner, column.name)), ...keys.map(key => KEY.unique(owner, key.columns))],
            requires: [KEY.free(owner), ...keys.map(key => KEY.free(key.name)), ...created.columns.flatMap(columnNeeds)],
        },
        ...(created.comment !== undefined ? [setComment(owner, undefined, created.comment)] : []),
        ...created.columns.filter(column => column.comment !== undefined).map(column => setComment(owner, column.name, column.comment)),
        ...created.foreignKeys.map(foreignKey => addForeignKey(owner, foreignKey, schema)),
        ...await Promise.all(created.indexes.map(index => addIndex(owner, index, { concurrently: false }))),
    ];
}

function addForeignKey(owner: string, foreignKey: ForeignKey, schema: SchemaModel): Draft {
    const columns = (list: string[]) => (list.length === 1 ? name(list[0]) : `[${list.map(name).join(', ')}]`);
    const primaryKey = schema.tables.find(table => table.name === foreignKey.target)?.primaryKey?.columns ?? [];
    const toPrimaryKey = primaryKey.join('\n') === foreignKey.targetColumns.join('\n');
    const reference = referringTables(schema).find(table => table.name === owner)?.references.find(each => each.name === foreignKey.name);
    return {
        pointsTo: { table: foreignKey.target, waits: reference?.waits ?? true },
        owner, ...named(owner, 'add', foreignKey.name, 'add foreign key', [foreignKey.target]), sign: '+', construct: 'constraint-add-foreign-key',
        sentence: `Adds the foreign key ${foreignKey.name} from ${owner} to ${foreignKey.target}.`,
        // The action knows no rule for an update of the referenced key, and no key that a transaction checks at its end.
        body: saysMore(foreignKey.definition, plainForeignKey(foreignKey)) ? { native: `alter table ${name(owner)} add constraint ${name(foreignKey.name)} ${foreignKey.definition}` }
            : foreignKey.onUpdate !== 'no action' || foreignKey.deferrable ? { native: `alter table ${name(owner)} add constraint ${name(foreignKey.name)} foreign key (${foreignKey.columns.map(name).join(', ')}) ` +
            `references ${name(foreignKey.target)} (${foreignKey.targetColumns.map(name).join(', ')}) on update ${foreignKey.onUpdate} on delete ${foreignKey.onDelete}${foreignKey.deferrable ? ` deferrable ${foreignKey.deferrable}` : ''}` } : {
            action: 'constraint-add-foreign-key',
            parameters: [
                ['name', name(foreignKey.name)], ['table', name(owner)], ['columns', columns(foreignKey.columns)], ['references', name(foreignKey.target)],
                ...(toPrimaryKey ? [] : [['referenced-columns', columns(foreignKey.targetColumns)] as [string, string]]),
                ...(foreignKey.onDelete !== 'no action' ? [['on-delete', foreignKey.onDelete] as [string, string]] : []),
            ],
        },
        requires: [KEY.table(owner), KEY.table(foreignKey.target), ...foreignKey.columns.map(column => KEY.column(owner, column)), KEY.unique(foreignKey.target, foreignKey.targetColumns)],
    };
}

async function addKey(owner: string, key: KeyConstraint, rule: 'primary key' | 'unique'): Promise<Draft> {
    return {
        owner, ...named(owner, 'add', key.name, rule === 'unique' ? 'add unique constraint' : 'add primary key'), sign: '+', sentence: `Adds the ${rule === 'unique' ? 'unique constraint' : 'primary key'} ${key.name} to ${owner}.`,
        construct: 'alter-table-add-constraint',
        // MigQL has the plain key. Where the definition says more, such as deferrable or include, the statement is the definition itself.
        body: saysMore(key.definition, `${rule.toUpperCase()} (${key.columns.map(printed).join(', ')})`)
            ? { native: `alter table ${name(owner)} add constraint ${name(key.name)} ${key.definition}` }
            : await statement(`alter table ${name(owner)} add constraint ${name(key.name)} ${rule} (${key.columns.map(name).join(', ')})`),
        provides: [KEY.unique(owner, key.columns)], requires: [KEY.table(owner), KEY.free(key.name), ...key.columns.map(column => KEY.column(owner, column))],
    };
}

/** A column of an index as the model has it, when it is the name of a column and nothing else: no order, no expression. */
function indexedColumn(written: string): string | undefined {
    const quoted = /^"((?:[^"]|"")+)"$/.exec(written);
    return quoted ? quoted[1].replace(/""/g, '"') : /^[a-z_][a-z0-9_]*$/.test(written) ? written : undefined;
}

/**
 * A new index. MigQL says an index on columns; on a table that exists before the snippet it is built concurrently,
 * so that writes go on. An index with an order, an expression, a condition or another method is SQL of PostgreSQL,
 * and it is built inside the transaction of its part, which blocks writes while it is built.
 */
async function addIndex(owner: string, index: Index, options: { concurrently: boolean, onWhat?: string, native?: boolean }): Promise<Draft> {
    const columns = index.columns.map(indexedColumn);
    const head = (concurrently: boolean) => `create ${index.unique ? 'unique ' : ''}index ${concurrently ? 'concurrently ' : ''}${name(index.name)} on ${name(owner)}`;
    const sql = `${head(false)} using ${index.method} (${index.columns.join(', ')})${index.condition ? ` where ${index.condition}` : ''}`;
    const more = saysMore(index.definition, `USING ${index.method} (…)`);
    const plain = !options.native && index.method === 'btree' && index.condition === undefined && columns.every(column => column !== undefined);
    return {
        owner, ...named(owner, 'add', index.name, 'add index'), sign: '+', sentence: `Adds the index ${index.name} on ${options.onWhat ?? owner}.`, construct: 'create-index',
        body: plain && !more ? await statement(`${head(options.concurrently)} (${columns.map(column => name(column!)).join(', ')})`, sql)
            : { native: more ? `${head(false)} ${index.definition!.replace('(…)', `(${index.columns.join(', ')})`)}${index.condition ? ` where ${index.condition}` : ''}` : sql },
        requires: [KEY.table(owner), KEY.free(index.name), ...columns.flatMap(column => (column !== undefined ? [KEY.column(owner, column)] : []))],
    };
}

/**
 * A removal that the author confirms. Not confirmed, it is a todo that keeps the statement, so that deleting the `todo`
 * line is the decision; nobody to ask, it is accepted with a note.
 */
async function removal(questions: Questions, what: string, part: Draft): Promise<Draft[]> {
    const confirmed = await questions.confirmRemoval(what);
    if (confirmed === false) {
        return [{ ...part, todo: TODO.removal.text(what) }];
    }
    return [{ ...part, dropsData: true, ...(confirmed === undefined ? { unconfirmed: what } : {}) }];
}

async function addColumn(owner: string, column: Column, questions: Questions): Promise<Draft[]> {
    // A mandatory column that the database does not fill itself: it is added empty, and the rows that exist get a value first.
    const filledLater = !column.nullable && column.default === undefined && column.identity === undefined && column.generated === undefined;
    const forms = columnForms(filledLater ? { ...column, nullable: true } : column);
    return [
        {
            owner, ...named(owner, 'add-column', column.name), sign: '+', sentence: `Adds the column ${owner}.${column.name}.`, construct: 'alter-table-add-column', testTable: owner,
            body: await statement(forms.migql && `alter table ${name(owner)} add column ${forms.migql}`, `alter table ${name(owner)} add column ${forms.native}`),
            provides: [KEY.column(owner, column.name)], requires: [KEY.table(owner), ...columnNeeds(column)],
        },
        ...(filledLater ? await setNotNull(owner, column, questions) : []),
        ...(column.comment !== undefined ? [setComment(owner, column.name, column.comment)] : []),
    ];
}

/** A unique constraint or a unique index that a column is part of, in words: the first by the name. */
function uniqueRuleOf(table: Table | undefined, column: string): string | undefined {
    const rules = [
        ...(table?.uniques ?? []).filter(each => each.columns.includes(column)).map(each => `the unique constraint ${each.name}`),
        ...(table?.indexes ?? []).filter(each => each.unique && each.columns.includes(column)).map(each => `the unique index ${each.name}`),
    ];
    return rules[0];
}

async function setNotNull(owner: string, column: Column, questions: Questions, unique?: string): Promise<Draft[]> {
    const value = await questions.valueForRows(owner, column);
    const fill = (text: string) => `update ${name(owner)} set ${name(column.name)} = ${text} where ${name(column.name)} is null`;
    return [
        {
            owner, ...named(owner, 'fill', column.name), sign: '~', sentence: `Fills the empty rows of the column ${owner}.${column.name}.`, construct: 'update',
            ...(value === undefined ? { body: { do: fill('?') }, todo: TODO.value.text(owner, column.name, unique) } : { body: await statement(fill(value)) }),
            provides: [KEY.filled(owner, column.name)], requires: [KEY.column(owner, column.name)],
        },
        {
            owner, ...named(owner, 'set-not-null', column.name), sign: '~', sentence: `Makes the column ${owner}.${column.name} mandatory.`, construct: 'column-set-not-null', testTable: owner,
            body: { action: 'column-set-not-null', parameters: [['table', name(owner)], ['column', name(column.name)]] }, requires: [KEY.filled(owner, column.name)],
        },
    ];
}

/** `alter table … alter column …`, in MigQL and, where its words differ, as PostgreSQL says it. */
async function alterColumn(owner: string, column: string, what: string, change: string | undefined, sentence: string, nativeChange: string = change!): Promise<Draft> {
    const head = `alter table ${name(owner)} alter column ${name(column)}`;
    return {
        owner, ...named(owner, what, column), sign: '~', sentence, construct: 'alter-table-alter-column', body: await statement(change && `${head} ${change}`, `${head} ${nativeChange}`),
        requires: [KEY.column(owner, column)],
    };
}

/** The two types of a moment: one that is written without a zone, and one that is a moment everywhere. */
const ZONED = ['timestamp without time zone', 'timestamp with time zone'];
/** The options of an identity in the order in which a statement names them, each with its words. */
const OPTIONS_OF_AN_IDENTITY: Array<[keyof IdentityOptions, string]> = [['start', 'start with'], ['increment', 'increment by'], ['min', 'minvalue'], ['max', 'maxvalue'], ['cache', 'cache'], ['cycle', 'cycle']];
const LARGEST_OF_A_TYPE: Record<string, string> = { smallint: '32767', integer: '2147483647', bigint: '9223372036854775807' };

/** The options of an identity behind its words, in parentheses: those that are not the ones that PostgreSQL gives. Nothing where all are. */
function identityWords(type: string | undefined, options: IdentityOptions | undefined): string {
    if (options === undefined) {
        return '';
    }
    const usual: IdentityOptions = { start: '1', increment: '1', min: '1', max: type === undefined ? options.max : LARGEST_OF_A_TYPE[type] ?? options.max, cache: '1', cycle: false };
    const words = OPTIONS_OF_AN_IDENTITY.filter(([key]) => options[key] !== usual[key]).map(([key, word]) => (key === 'cycle' ? 'cycle' : `${word} ${String(options[key])}`));
    return words.length === 0 ? '' : ` (${words.join(' ')})`;
}
/** The definition of a check without an option, as the model has it. */
const PLAIN_CHECK = 'CHECK (…)';

/** Whether the definition that the model has says more than the statement that MigQL would write, whose definition is `plain`. A model without definitions says nothing. */
const saysMore = (definition: string | undefined, plain: string) => definition !== undefined && definition !== plain;

/** The definition of a foreign key that the action of MigQL makes: the columns, the target, and the rule for a delete. */
function plainForeignKey(key: ForeignKey): string {
    return `FOREIGN KEY (${key.columns.map(printed).join(', ')}) REFERENCES ${printed(key.target)}(${key.targetColumns.map(printed).join(', ')})${key.onDelete === 'no action' ? '' : ` ON DELETE ${key.onDelete.toUpperCase()}`}`;
}
/** What the doc of an index says that is built on a partitioned table. */
const ON_A_PARTITIONED_TABLE = 'The table is partitioned, and PostgreSQL builds no index of such a table while it is written: the table takes no write until the index is built. '
    + 'For a large table, build it in three steps as the manual of PostgreSQL says: create index on only the table, create index concurrently on each partition, and alter index … attach partition for each.';
const TEXTS = ['character varying', 'character', 'text'];

/** The expression that reads the content of a large object into a text or bytes, or writes one from them; nothing for other types. */
function largeObjectConversion(column: string, from: string, to: string): string | undefined {
    if (from === 'oid') {
        return TEXTS.includes(to) ? `convert_from(lo_get(${column}), 'UTF8')` : to === 'bytea' ? `lo_get(${column})` : undefined;
    }
    if (to === 'oid') {
        return TEXTS.includes(from) ? `lo_from_bytea(0, convert_to(${column}, 'UTF8'))` : from === 'bytea' ? `lo_from_bytea(0, ${column})` : undefined;
    }
    return undefined;
}

async function changeType(change: Extract<Change, { kind: 'change-type' }>, questions: Questions): Promise<Draft[]> {
    const { table: owner, column, from, to } = change;
    const [migql, sql] = [`type ${migqlType(to) ?? postgresqlType(to)}`, `type ${postgresqlType(to)}`];
    const sentence = `Changes the type of the column ${owner}.${column} from ${postgresqlType(from)} to ${postgresqlType(to)}.`;
    const needs = { testTable: owner, requires: [KEY.column(owner, column), ...columnNeeds(to)] };
    // A column of the type oid holds the numbers of large objects where Hibernate wrote a @Lob: the cast keeps the number
    // and loses the content, and that is proven. The statement reads or writes the content, and a person confirms it.
    const content = largeObjectConversion(name(column), from.type, to.type);
    if (content !== undefined) {
        const part = await alterColumn(owner, column, 'change-type', undefined, sentence, `${sql} using ${content}`);
        return [{ ...part, ...needs, todo: TODO.largeObject.text(owner, column, postgresqlType(from), postgresqlType(to)) }];
    }
    // Between a time without a zone and a time with one, PostgreSQL converts with the zone of the session, which is that
    // of whoever runs the script where nothing else is said. The statement names the zone in which the times were written.
    if (new Set([from.type, to.type]).size === 2 && [from.type, to.type].every(type => ZONED.includes(type))) {
        const zone = await questions.timeZone?.(owner, column);
        const part = await alterColumn(owner, column, 'change-type', undefined, sentence, `${sql} using ${name(column)} at time zone ${literal(zone || '?')}`);
        return [{ ...part, ...needs, ...(zone ? {} : { todo: TODO.timeZone.text(owner, column, postgresqlType(from), postgresqlType(to)) }) }];
    }
    if (change.wider) {
        return [{ ...await alterColumn(owner, column, 'widen', migql, sentence, sql), ...needs }];
    }
    const using = await questions.conversion(owner, column, postgresqlType(from), postgresqlType(to));
    // The conversion is MigQL where MigQL reads its expression, and native SQL otherwise.
    const part = { ...await alterColumn(owner, column, 'change-type', using ? `${migql} using ${using}` : migql, sentence, using ? `${sql} using ${using}` : sql), ...needs };
    return [using === undefined ? { ...part, todo: TODO.type.text(owner, column, postgresqlType(from), postgresqlType(to)) } : part];
}

function changeIdentity(change: Extract<Change, { kind: 'change-identity' }>): Draft {
    const { table: owner, column, from, to } = change;
    const [what, action, sentence] = to === undefined ? ['drop-identity', 'drop identity', `The database no longer numbers the column ${owner}.${column}.`]
        : from === undefined ? ['add-identity', `add generated ${to} as identity${identityWords(undefined, change.options)}`, `Lets the database number the column ${owner}.${column}.`]
            : ['set-identity', `set generated ${to}`, `Changes whether a value can be given for the identity column ${owner}.${column}.`];
    return {
        owner, ...named(owner, what, column), sign: '~', sentence, body: { native: `alter table ${name(owner)} alter column ${name(column)} ${action}` },
        requires: [KEY.column(owner, column)],
    };
}

function setComment(owner: string, column: string | undefined, comment: string | undefined): Draft {
    const [kind, target] = column === undefined ? ['table', name(owner)] : ['column', `${name(owner)}.${name(column)}`];
    const on = `the ${kind} ${column === undefined ? owner : `${owner}.${column}`}`;
    return {
        owner, ...named(owner, 'comment', column ?? '', `set comment on ${kind}`), sign: '~', sentence: comment === undefined ? `Removes the comment on ${on}.` : `Sets the comment on ${on}.`,
        body: { native: `comment on ${kind} ${target} is ${comment === undefined ? 'null' : literal(comment)}` },
        requires: [column === undefined ? KEY.table(owner) : KEY.column(owner, column)],
    };
}

/**
 * The part that sets a new sequence behind the keys that a table has already: the rows that are there got their keys
 * from somewhere else, and a sequence that starts at its first number would give them out again. `setval` with the
 * highest key makes the next number the one behind it, by the increment of the sequence, which is what an application
 * that takes numbers in blocks needs. Only a highest key from the first number of the sequence on counts: a table without
 * a row, and one whose keys are all below that number, such as a single row with the key 0, leave the sequence as it is.
 */
function startBehindTheRows({ name: sequence, start }: Sequence, feeds: { table: string, column: string } | 'unknown' | undefined): Draft[] {
    if (feeds === undefined) {
        return [];
    }
    const [column, table] = feeds === 'unknown' ? ['?', '?'] : [name(feeds.column), name(feeds.table)];
    const of = feeds === 'unknown' ? 'the keys that are there' : `the highest ${feeds.table}.${feeds.column}`;
    return [{
        ...native(sequence, 'start-behind-the-rows', '~', `Sets the sequence ${sequence} behind ${of}, so that its next number is free. A table without rows leaves it as it is.`,
            `select setval(${literal(name(sequence))}, max(${column})::bigint) from ${table} having max(${column}) >= ${start}`),
        ...(feeds === 'unknown' ? { todo: TODO.sequenceStart.text(sequence) } : {}),
        requires: [KEY.sequence(sequence), ...(feeds === 'unknown' ? [] : [KEY.column(feeds.table, feeds.column)])],
    }];
}

function sequenceSql(verb: 'create' | 'alter', sequence: Sequence): string {
    return `${verb} sequence ${name(sequence.name)} as ${sequence.type} increment by ${sequence.increment} minvalue ${sequence.min} maxvalue ${sequence.max}` +
        `${verb === 'create' ? ` start with ${sequence.start}` : ''} cache ${sequence.cache} ${sequence.cycle ? 'cycle' : 'no cycle'}`;
}

function domainSql(domain: Domain): string {
    return [`create domain ${name(domain.name)} as ${domain.type}`, ...(domain.default !== undefined ? [`default ${domain.default}`] : []),
        ...(domain.nullable ? [] : ['not null']), ...domain.checks.map(check => `constraint ${name(check.name)} check ${check.expression}`)].join(' ');
}

/**
 * A domain that no column uses is removed and created again. One in use keeps its place: its default, whether it may
 * be empty, and its checks are changed one statement at a time. Its type cannot change while a column has it.
 */
function changeDomain(from: Domain, to: Domain, used: boolean): Draft[] {
    const owner = to.name;
    if (!used) {
        return [
            native(owner, 'drop-domain', '-', `Removes the domain ${owner}, to create it again with its new definition.`, `drop domain ${name(owner)}`),
            { ...native(owner, 'create-domain', '+', `Creates the domain ${owner} with its new definition.`, domainSql(to)), provides: [KEY.type(owner)] },
        ];
    }
    if (from.type !== to.type) {
        return [{
            ...native(owner, 'change-domain', '~', `Changes the type of the domain ${owner}.`, '?'),
            todo: TODO.domain.text(owner, from.type, to.type),
        }];
    }
    const alter = (what: string, sentence: string, change: string, object = '') => ({ ...native(owner, what, '~', sentence, `alter domain ${name(owner)} ${change}`, 'change domain'), name: partName(owner, what, object) });
    const gone = from.checks.filter(check => !to.checks.some(other => other.name === check.name && other.expression === check.expression));
    const added = to.checks.filter(check => !from.checks.some(other => other.name === check.name && other.expression === check.expression));
    return [
        ...(from.default !== to.default ? [alter(to.default === undefined ? 'drop-default' : 'set-default', `Changes the default of the domain ${owner}.`, to.default === undefined ? 'drop default' : `set default ${to.default}`)] : []),
        ...(from.nullable !== to.nullable ? [alter(to.nullable ? 'drop-not-null' : 'set-not-null', to.nullable ? `Lets a value of the domain ${owner} be empty.` : `Makes a value of the domain ${owner} mandatory.`,
            to.nullable ? 'drop not null' : 'set not null')] : []),
        ...gone.map(check => alter('drop', `Removes the check ${check.name} of the domain ${owner}.`, `drop constraint ${name(check.name)}`, check.name)),
        ...added.map(check => alter('add', `Adds the check ${check.name} to the domain ${owner}.`, `add constraint ${name(check.name)} check ${check.expression}`, check.name)),
    ];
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
        todo: TODO.labels.text(owner, from, to),
    }];
}

async function materializedView(view: MaterializedView): Promise<Draft[]> {
    return [
        native(view.name, 'create-materialized-view', '+', `Creates the materialized view ${view.name} and fills it.`,
            `create materialized view ${name(view.name)} as\n${view.definition.replace(/;\s*$/, '')}`),
        ...await Promise.all(view.indexes.map(index => addIndex(view.name, index, { concurrently: false, onWhat: `the materialized view ${view.name}`, native: true }))),
        // A materialized view is made by a snippet, so its comment is too: nothing brings it from schema/ after the snippets.
        ...(view.comment === undefined ? [] : [native(view.name, 'comment', '~', `Sets the comment on the materialized view ${view.name}.`,
            `comment on materialized view ${name(view.name)} is ${literal(view.comment)}`)]),
    ];
}
