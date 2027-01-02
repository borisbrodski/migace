import { keyFedBy } from './fed-key.js';
import { ofOneFamily } from './type-families.js';
import { type CheckConstraint, type Column, type IdentityOptions, type Domain, type EnumType, type ForeignKey, type Index, type KeyConstraint, type MaterializedView, ringsOf, type SchemaModel, type Sequence, type Table } from '@openbrod/migace-core';
import { type Move, withMoves } from './moves.js';

/**
 * One difference between B, the database that the snippets of now reach, and A, the schema of `schema/`, with what
 * `mig make` needs to write the parts for it. The list says what is to change, not yet how.
 */
export type Change =
    | { kind: 'create-table', table: Table }
    /** `references` are the tables that its foreign keys point to; `frees` the names of its indexes and keys, which a new table may take. */
    | { kind: 'drop-table', table: string, references: string[], frees: string[], moved?: Move[] }
    /** `undecided`: nobody could say whether it is a rename. Every other change is written as if it were one. */
    | { kind: 'rename-table', from: string, to: string, undecided: boolean }
    /** `alter sequence … rename to`, which keeps the position of the sequence: a new one would start at its first number. */
    | { kind: 'rename-sequence', from: string, to: string, undecided: boolean }
    | { kind: 'add-column', table: string, column: Column }
    | { kind: 'drop-column', table: string, column: string, moved?: Move[] }
    /** `described`: what the column has under its new name, which the rename says in its part. */
    | { kind: 'rename-column', table: string, from: string, to: string, undecided: boolean, described?: DescribedColumn }
    | { kind: 'change-type', table: string, column: string, from: Column, to: Column, wider: boolean }
    | { kind: 'set-not-null', table: string, column: Column }
    | { kind: 'drop-not-null', table: string, column: string }
    | { kind: 'set-default', table: string, column: string, default: string }
    | { kind: 'drop-default', table: string, column: string }
    /** `options`: what the identity that comes has of a sequence. */
    | { kind: 'change-identity', table: string, column: string, from?: Column['identity'], to?: Column['identity'], options?: IdentityOptions }
    | { kind: 'identity-options', table: string, column: string, from: IdentityOptions, to: IdentityOptions }
    /** The expression of a generated column: new, another one, or none any more. */
    | { kind: 'change-generated', table: string, column: Column, from?: string }
    | { kind: 'set-comment', table: string, column?: string, comment?: string }
    /** The comment of a constraint of a table, or of an index, a sequence, an enum type or a domain. Without `comment` it goes. */
    | { kind: 'comment-on', what: 'constraint' | 'index' | 'sequence' | 'type' | 'domain', name: string, table?: string, comment?: string }
    | { kind: 'add-primary-key' | 'add-unique', table: string, constraint: KeyConstraint }
    | { kind: 'add-foreign-key', table: string, foreignKey: ForeignKey }
    | { kind: 'add-check', table: string, check: CheckConstraint }
    /** `references` is the table that a foreign key points to. */
    | { kind: 'drop-primary-key' | 'drop-unique' | 'drop-check' | 'drop-foreign-key', table: string, constraint: string, references?: string }
    | { kind: 'rename-constraint' | 'rename-index', table: string, from: string, to: string }
    | { kind: 'add-index', table: string, index: Index }
    | { kind: 'drop-index', table: string, index: string }
    /**
     * `feeds`: the key that takes its numbers from the new sequence, in a table that is there already and may have rows;
     * `unknown` where the database has tables and none says that it takes its numbers there. Nothing for a sequence
     * whose table is new too.
     */
    | { kind: 'create-sequence', sequence: Sequence, feeds?: { table: string, column: string } | 'unknown' }
    | { kind: 'change-sequence', from: Sequence, to: Sequence }
    | { kind: 'create-enum', enum: EnumType }
    | { kind: 'change-enum', from: EnumType, to: EnumType }
    | { kind: 'create-domain', domain: Domain }
    /** `used`: a column has the domain as its type, so it cannot be created again. */
    | { kind: 'change-domain', from: Domain, to: Domain, used: boolean }
    /** `on`: the materialized views of this run that it is built on, which come before it. */
    | { kind: 'create-materialized-view', view: MaterializedView, on?: string[] }
    /** `under`: the materialized views that are built on this one and go in this run, before it. */
    | { kind: 'drop-materialized-view', name: string, under?: string[] }
    | { kind: 'drop-sequence' | 'drop-enum' | 'drop-domain', name: string }
    /** A sequence that schema/ keeps while the column that owns it, or its table, goes: it is let go first, or PostgreSQL refuses the drop. */
    | { kind: 'sequence-of-its-own', name: string, table: string, column: string }
    /** A table that is a partition, or partitioned, on one side alone: the model does not know of which table or for which rows, so a person writes the part. */
    | { kind: 'partition-by-hand', table: string, what: 'comes' | 'goes' | 'changes' }
    | { kind: 'left-to-schema', what: string }
    | { kind: 'extension', name: string };

/**
 * What a renamed column has in B, read as if the rename had happened: the column, and every check constraint, index
 * and unique constraint that names it, each with the new name of the column in it and under the name that it has.
 * A rename in two phases builds the column a second time, and builds what its part says and nothing else.
 */
export interface DescribedColumn {
    column: Column;
    checks: CheckConstraint[];
    indexes: Index[];
    uniques: KeyConstraint[];
}

export function describedColumn(model: Pick<SchemaModel, 'tables'>, owner: string, column: string): DescribedColumn | undefined {
    const table = byName(model.tables, owner);
    const found = table && byName(table.columns, column);
    if (!table || !found) {
        return undefined;
    }
    const word = new RegExp(`(?<![\\w"])"?${column.replace(/[^\w]/g, '\\$&')}"?(?![\\w"])`);
    return {
        column: found,
        checks: table.checks.filter(check => word.test(check.expression)),
        indexes: table.indexes.filter(index => index.columns.some(each => each === column || word.test(each)) || (index.condition !== undefined && word.test(index.condition))),
        uniques: table.uniques.filter(unique => unique.columns.includes(column)),
    };
}

/**
 * Whether a thing that is gone and a thing that is new are one thing with a new name: `column customer.mail` and
 * `customer.email`, or `table customer` and `client`. Nothing as an answer means that nobody could be asked.
 */
export type RenameQuestion = (from: string, to: string) => Promise<boolean | undefined>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const byName = <T extends { name: string }>(list: T[], name: string) => list.find(each => each.name === name);
const missing = <T extends { name: string }>(from: T[], other: T[]) => from.filter(each => !byName(other, each.name));

/**
 * The changes that bring B to A, in an order in which they can run: new types and sequences, the materialized views
 * that go, the tables, the materialized views that come, and the types and sequences that go.
 *
 * A rename is decided first, and B is then read as if it had happened: its constraints, indexes and foreign keys follow
 * the new name, as they do in the database. What is left to compare is what a rename does not do.
 * `phases`: the project has rolling upgrades, in which an older version runs while the changes are made.
 */
export async function changesBetween(wanted: SchemaModel, reached: SchemaModel, isRename: RenameQuestion = async () => undefined, phases = false): Promise<Change[]> {
    // A comment of a constraint, an index, a sequence or a type is a change of its own: the object is compared without it,
    // so that another comment does not drop and add the object.
    const [a, b] = [withoutTheirComments(wanted), withoutTheirComments(reached)];
    const renames: Change[] = [];
    let renamed = b;
    // A partition is no candidate of a rename: whether a table is one says nothing of which rows it holds.
    const whole = (tables: Table[]) => tables.filter(table => !table.partition);
    for (const pair of inTurn(whole(missing(b.tables, a.tables)), whole(missing(a.tables, b.tables)), [(from, to) => same(columnsOf(from), columnsOf(to)), (from, to) => alike(from.name, to.name), mostColumnsFit])) {
        const answer = await isRename(`table ${pair.from.name}`, pair.to.name);
        if (answer !== false) {
            renames.push({ kind: 'rename-table', from: pair.from.name, to: pair.to.name, undecided: answer === undefined });
            renamed = withRenamedTable(renamed, pair.from.name, pair.to.name);
        }
    }
    // A sequence that goes while one comes that is the same but for its name. Where a table was renamed and the names of
    // two sequences follow it, as Hibernate names them, those two are tried first.
    const tables = renames.flatMap(change => (change.kind === 'rename-table' ? [change] : []));
    const follows = (from: Sequence, to: Sequence) => tables.some(table => from.name.includes(table.from) && to.name === from.name.replace(table.from, table.to));
    const [gone, come] = [missing(b.sequences, a.sequences), missing(a.sequences, b.sequences)];
    const ofATable = pairs(gone, come, (from, to) => sameSequence(from, to) && follows(from, to));
    const others = pairs(gone.filter(each => !ofATable.some(pair => pair.from === each)), come.filter(each => !ofATable.some(pair => pair.to === each)), sameSequence);
    for (const pair of [...ofATable, ...others]) {
        const answer = await isRename(`sequence ${pair.from.name}`, pair.to.name);
        if (answer !== false) {
            renames.push({ kind: 'rename-sequence', from: pair.from.name, to: pair.to.name, undecided: answer === undefined });
            renamed = withRenamedSequence(renamed, pair.from.name, pair.to.name);
        }
    }
    for (const table of a.tables) {
        const before = byName(renamed.tables, table.name);
        for (const pair of before ? candidates(missing(before.columns, table.columns), missing(table.columns, before.columns)) : []) {
            const answer = await isRename(`column ${table.name}.${pair.from.name}`, `${table.name}.${pair.to.name}`);
            if (answer !== false) {
                const named = withNamesOfSchema(withRenamedColumn(renamed, table.name, pair.from.name, pair.to.name), table, pair.to.name);
                renamed = named.model;
                const described = describedColumn(renamed, table.name, pair.to.name);
                renames.push(...named.freed, { kind: 'rename-column', table: table.name, from: pair.from.name, to: pair.to.name, undecided: answer === undefined, ...(described ? { described } : {}) });
            }
        }
    }
    const objects = objectChanges(a, renamed).filter(change => !(change.kind === 'drop-sequence' && goesWithItsColumn(change.name, reached, a)));
    const comesFirst = (change: Change) => change.kind !== 'create-materialized-view' && (change.kind.startsWith('create-') || change.kind.startsWith('change-'));
    const goesLast = (change: Change) => change.kind.startsWith('drop-') && change.kind !== 'drop-materialized-view';
    return withMoves([
        ...letGo(reached, a),
        ...objects.filter(comesFirst),
        ...objects.filter(change => change.kind === 'drop-materialized-view'),
        ...renames,
        ...tableChanges(a.tables, renamed.tables),
        ...objects.filter(change => change.kind === 'create-materialized-view'),
        ...objects.filter(goesLast),
        ...commentChanges(wanted, reached),
        ...leftToSchema(a, renamed),
    ], renamed, phases);
}

const uncommented = <T extends { comment?: string }>(each: T): T => Object.fromEntries(Object.entries(each).filter(([key]) => key !== 'comment')) as T;

/** The model without the comments of its constraints, indexes, sequences, enum types and domains. */
function withoutTheirComments(model: SchemaModel): SchemaModel {
    return {
        ...model,
        tables: model.tables.map(table => ({
            ...table, ...(table.primaryKey ? { primaryKey: uncommented(table.primaryKey) } : {}), uniques: table.uniques.map(uncommented), foreignKeys: table.foreignKeys.map(uncommented),
            checks: table.checks.map(uncommented), indexes: table.indexes.map(uncommented),
        })),
        // Who owns a sequence is no change of it: it says what goes with a column, and is asked where a sequence goes.
        sequences: model.sequences.map(uncommented).map(sequence => Object.fromEntries(Object.entries(sequence).filter(([key]) => key !== 'ownedBy')) as Sequence), enums: model.enums.map(uncommented), domains: model.domains.map(uncommented),
    };
}

/**
 * Whether PostgreSQL drops a sequence itself: a column owns it, as a serial column does, and that column or its table
 * goes. A part that dropped the sequence behind them found none.
 */
function goesWithItsColumn(sequence: string, before: SchemaModel, a: SchemaModel): boolean {
    return ownerThatGoes(sequence, before, a) !== undefined;
}

/** The column that owns a sequence and that goes, alone or with its table. */
function ownerThatGoes(sequence: string, before: SchemaModel, a: SchemaModel): { table: string, column: string } | undefined {
    const owner = before.sequences.find(each => each.name === sequence)?.ownedBy;
    if (owner === undefined) {
        return undefined;
    }
    const table = before.tables.find(each => owner.startsWith(`${each.name}.`) && each.columns.some(column => `${each.name}.${column.name}` === owner));
    const stays = table === undefined || byName(a.tables, table.name)?.columns.some(column => `${table.name}.${column.name}` === owner);
    return stays ? undefined : { table: table!.name, column: owner.slice(table!.name.length + 1) };
}

/** The sequences that schema/ keeps and whose owner goes: each is let go before the drop, which would take it along or be refused. */
function letGo(before: SchemaModel, a: SchemaModel): Change[] {
    return before.sequences.filter(sequence => byName(a.sequences, sequence.name)).flatMap(sequence => {
        const owner = ownerThatGoes(sequence.name, before, a);
        return owner ? [{ kind: 'sequence-of-its-own' as const, name: sequence.name, ...owner }] : [];
    });
}

/** What has a comment of this kind in a model, each with its comment: the constraints and indexes of the tables, the sequences and the types. */
function commented(model: SchemaModel): Array<Extract<Change, { kind: 'comment-on' }>> {
    const one = (what: 'constraint' | 'index' | 'sequence' | 'type' | 'domain', each: { name: string, comment?: string }, table?: string) =>
        ({ kind: 'comment-on' as const, what, ...(table === undefined ? {} : { table }), name: each.name, ...(each.comment === undefined ? {} : { comment: each.comment }) });
    return [
        ...model.tables.flatMap(table => [
            ...[...(table.primaryKey ? [table.primaryKey] : []), ...table.uniques, ...table.foreignKeys, ...table.checks].map(each => one('constraint', each, table.name)),
            ...table.indexes.map(each => one('index', each)),
        ]),
        ...model.sequences.map(each => one('sequence', each)), ...model.enums.map(each => one('type', each)), ...model.domains.map(each => one('domain', each)),
    ];
}

/** The comments of A that the object of the same name in B does not have so, and those of B that A no longer has. An object that only B has goes with its comment. */
function commentChanges(a: SchemaModel, b: SchemaModel): Change[] {
    const before = commented(b);
    return commented(a).filter(each => each.comment !== before.find(other => other.what === each.what && other.table === each.table && other.name === each.name)?.comment);
}

/**
 * B after the rename of a column, with the names that `schema/` has for the indexes and constraints of that column:
 * an index or a constraint of the column that `schema/` has under another name, the same but for the name, is read
 * under that name. The part of the rename then says the name that is wanted, and the rename gives it; no second part
 * renames the index. Where something else of the table holds that name, it goes first: `freed` are those changes.
 */
function withNamesOfSchema<Model extends Pick<SchemaModel, 'tables'>>(model: Model, wanted: Table, column: string): { model: Model, freed: Change[] } {
    const table = byName(model.tables, wanted.name);
    const described = table && describedColumn(model, wanted.name, column);
    if (!table || !described) {
        return { model, freed: [] };
    }
    const butForTheName = (a: { name: string }, b: { name: string }) => same({ ...a, name: '' }, { ...b, name: '' });
    const names = new Map<string, string>();
    const freed: Change[] = [];
    const gone = new Set<string>();
    /** The name of `schema/` for one thing of the column, where it has the same thing under a name that B lacks for it. */
    function adopt<T extends { name: string }>(has: T[], ofTheColumn: T[], wants: T[], drop: (name: string) => Change): void {
        for (const each of ofTheColumn.filter(one => !wants.some(other => same(one, other)))) {
            const other = wants.find(candidate => butForTheName(candidate, each) && !has.some(one => same(one, candidate)) && ![...names.values()].includes(candidate.name));
            if (!other) {
                continue;
            }
            // Something else of the table holds the wanted name: it is not what `schema/` has under it, so it goes, before the rename.
            if (has.some(one => one.name === other.name)) {
                freed.push(drop(other.name));
                gone.add(other.name);
            }
            names.set(each.name, other.name);
        }
    }
    adopt(table.indexes, described.indexes, wanted.indexes, index => ({ kind: 'drop-index', table: wanted.name, index }));
    adopt(table.uniques, described.uniques, wanted.uniques, constraint => ({ kind: 'drop-unique', table: wanted.name, constraint }));
    adopt(table.checks, described.checks, wanted.checks, constraint => ({ kind: 'drop-check', table: wanted.name, constraint }));
    if (names.size === 0) {
        return { model, freed };
    }
    const renamed = <T extends { name: string }>(list: T[]) => list.filter(each => !gone.has(each.name)).map(each => (names.has(each.name) ? { ...each, name: names.get(each.name)! } : each));
    return {
        model: { ...model, tables: model.tables.map(each => (each.name === wanted.name ? { ...each, indexes: renamed(each.indexes), uniques: renamed(each.uniques), checks: renamed(each.checks) } : each)) },
        freed,
    };
}

/** Pairs of one gone and one added thing that fit, each used once. */
function pairs<T>(gone: T[], added: T[], fit: (from: T, to: T) => boolean): Array<{ from: T, to: T }> {
    const free = [...added];
    return gone.flatMap(from => {
        const index = free.findIndex(to => fit(from, to));
        return index < 0 ? [] : [{ from, to: free.splice(index, 1)[0] }];
    });
}

/** Two sequences that differ in nothing but their names. */
const sameSequence = (from: Sequence, to: Sequence) => same({ ...from, name: '' }, { ...to, name: '' });

/** B after `alter sequence … rename to`: the sequence has its new name, and a default that takes its numbers from it names it so. */
function withRenamedSequence(model: SchemaModel, from: string, to: string): SchemaModel {
    const follows = (text: string | undefined) => text?.split(`'${from}'::regclass`).join(`'${to}'::regclass`);
    return {
        ...model,
        sequences: model.sequences.map(sequence => (sequence.name === from ? { ...sequence, name: to } : sequence)),
        tables: model.tables.map(table => ({ ...table, columns: table.columns.map(column => (column.default === undefined ? column : { ...column, default: follows(column.default)! })) })),
    };
}

const columnsOf = (table: Table) => [...table.columns].sort((x, y) => (x.name < y.name ? -1 : 1));
const sameKind = (x: Column, y: Column) => x.type === y.type && x.typeDetails === y.typeDetails && x.nullable === y.nullable;

/**
 * The columns of one table that may be one column under another name: first those that are equal in everything but
 * the name, then, among what is left, those whose types are of one family, whatever else differs. Found by the tester:
 * a field that got another name and a longer type in one commit was dropped and added, and its values were gone.
 */
function candidates(gone: Column[], added: Column[]): Array<{ from: Column, to: Column }> {
    const family = (from: Column, to: Column) => ofOneFamily(from.type, to.type);
    return inTurn(gone, added, [(from, to) => alike(from.name, to.name) && family(from, to), sameKind, family]);
}

/** Two names that are equal without underscores and capitals, as two naming strategies of Hibernate write one name: `orderline`, `order_line`, `OrderLine`. */
const alike = (one: string, other: string) => one !== other && one.toLowerCase().replace(/_/g, '') === other.toLowerCase().replace(/_/g, '');

/** The pairs by the first rule, then, among what is left, by the next one: a closer fit is taken before a wider one. */
function inTurn<T>(gone: T[], added: T[], fits: Array<(from: T, to: T) => boolean>): Array<{ from: T, to: T }> {
    const found: Array<{ from: T, to: T }> = [];
    for (const fit of fits) {
        found.push(...pairs(gone.filter(each => !found.some(pair => pair.from === each)), added.filter(each => !found.some(pair => pair.to === each)), fit));
    }
    return found;
}

/**
 * Whether most columns of two tables are candidates of each other: a column of the same name with a type of the same
 * family, or a candidate of a rename among the others. "Most" is more than half of the columns of the larger table.
 */
function mostColumnsFit(from: Table, to: Table): boolean {
    const kept = from.columns.filter(column => to.columns.some(other => other.name === column.name && ofOneFamily(other.type, column.type)));
    const others = (table: Table) => table.columns.filter(column => !kept.some(each => each.name === column.name));
    return (kept.length + candidates(others(from), others(to)).length) * 2 > Math.max(from.columns.length, to.columns.length);
}

/** B after `alter table … rename to`: the table has its new name, and the foreign keys to it point to that name. Its constraints and indexes keep theirs. */
function withRenamedTable(model: SchemaModel, from: string, to: string): SchemaModel {
    return {
        ...model,
        tables: model.tables.map(table => ({
            ...table,
            name: table.name === from ? to : table.name,
            foreignKeys: table.foreignKeys.map(foreignKey => (foreignKey.target === from
                ? { ...foreignKey, target: to, ...(foreignKey.definition === undefined ? {} : { definition: foreignKey.definition.replace(` REFERENCES ${printed(from)}(`, ` REFERENCES ${printed(to)}(`) }) }
                : foreignKey)),
        })),
    };
}

/** A name as PostgreSQL prints it in a definition: in quotes where it needs them. */
export const printed = (name: string) => (/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);

/** B after a column got a new name: its keys, foreign keys, checks and indexes name the column as PostgreSQL then does. */
export function withRenamedColumn<Model extends Pick<SchemaModel, 'tables'>>(model: Model, owner: string, from: string, to: string): Model {
    const name = (column: string) => (column === from ? to : column);
    const word = new RegExp(`(?<![\\w"])"?${from.replace(/[^\w]/g, '\\$&')}"?(?![\\w"])`, 'g');
    const inText = (text: string) => text.replace(word, printed(to));
    // The definition that PostgreSQL prints names the columns of today. Of a foreign key, the text before REFERENCES is about
    // the table of the key, and the text behind it about the table that it points to.
    const defined = <T extends { definition?: string }>(each: T, rewritten: (definition: string) => string): T => (each.definition === undefined ? each : { ...each, definition: rewritten(each.definition) });
    const ofAKey = (own: boolean, target: boolean) => (definition: string) => {
        const at = definition.indexOf(' REFERENCES ');
        const [before, behind] = [definition.substring(0, at), definition.substring(at)];
        return `${own ? inText(before) : before}${target ? behind.replace(/^( REFERENCES [^(]*)(\([^)]*\))/, (_, head: string, columns: string) => `${head}${inText(columns)}`) : behind}`;
    };
    return {
        ...model,
        tables: model.tables.map(table => {
            const foreignKeys = table.foreignKeys.map(foreignKey => defined({
                ...foreignKey,
                ...(table.name === owner ? { columns: foreignKey.columns.map(name) } : {}),
                ...(foreignKey.target === owner ? { targetColumns: foreignKey.targetColumns.map(name) } : {}),
            }, ofAKey(table.name === owner, foreignKey.target === owner)));
            if (table.name !== owner) {
                return { ...table, foreignKeys };
            }
            return {
                ...table,
                columns: table.columns.map(column => (column.name === from ? { ...column, name: to } : column)),
                ...(table.primaryKey ? { primaryKey: defined({ ...table.primaryKey, columns: table.primaryKey.columns.map(name) }, inText) } : {}),
                uniques: table.uniques.map(unique => defined({ ...unique, columns: unique.columns.map(name) }, inText)),
                foreignKeys,
                checks: table.checks.map(check => ({ ...check, expression: inText(check.expression), ...(check.columns ? { columns: check.columns.map(name) } : {}) })),
                indexes: table.indexes.map(index => defined({
                    ...index, columns: index.columns.map(column => (column === from ? to : inText(column))),
                    ...(index.condition !== undefined ? { condition: inText(index.condition) } : {}),
                }, inText)),
            };
        }),
    };
}

function tableChanges(a: Table[], b: Table[]): Change[] {
    const byHand = (table: Table, what: 'comes' | 'goes' | 'changes'): Change => ({ kind: 'partition-by-hand', table: table.name, what });
    const sameKindOfTable = (one: Table, other: Table) => one.partition === other.partition && one.partitioned === other.partitioned;
    const gone = missing(b, a).filter(table => !table.partition);
    const rings = ringsOf(gone.map(table => ({ name: table.name, references: table.foreignKeys.map(key => ({ name: key.name, target: key.target, waits: false })) })));
    // In a ring every table is referenced by another: none can go before a foreign key of the ring is gone.
    const inRing = (table: Table, key: ForeignKey) => key.target !== table.name && rings.some(ring => ring.includes(table.name) && ring.includes(key.target));
    return [
        ...a.flatMap(table => {
            const before = byName(b, table.name);
            if (before) {
                return sameKindOfTable(table, before) ? changesOfTable(table, before) : [byHand(table, 'changes')];
            }
            return table.partition ? [byHand(table, 'comes')] : [{ kind: 'create-table' as const, table }];
        }),
        ...missing(b, a).filter(table => table.partition).map(table => byHand(table, 'goes')),
        ...gone.flatMap(table => table.foreignKeys.filter(key => inRing(table, key)).map(key => ({ kind: 'drop-foreign-key' as const, table: table.name, constraint: key.name, references: key.target }))),
        ...gone.map(table => ({
            kind: 'drop-table' as const, table: table.name,
            references: [...new Set(table.foreignKeys.filter(key => key.target !== table.name && !inRing(table, key)).map(key => key.target))],
            frees: [...(table.primaryKey ? [table.primaryKey.name] : []), ...table.uniques.map(unique => unique.name), ...table.indexes.map(index => index.name)],
        })),
    ];
}

interface NamedChanges { renames: Change[], drops: Change[], adds: Change[] }

/**
 * The changes of one table: what is renamed and what goes of its constraints and indexes, then its columns, then
 * the columns that go, then the constraints and indexes that come. A column takes its constraints and indexes with
 * it when it goes, so they are dropped by name before it.
 */
function changesOfTable(a: Table, b: Table): Change[] {
    const table = a.name;
    const rename = (from: { name: string }, to: { name: string }): Change => ({ kind: 'rename-constraint', table, from: from.name, to: to.name });
    const keys = (kind: 'primary-key' | 'unique', expected: KeyConstraint[], actual: KeyConstraint[]) => namedChanges(expected, actual, {
        add: constraint => ({ kind: `add-${kind}`, table, constraint }), drop: constraint => ({ kind: `drop-${kind}`, table, constraint: constraint.name }), rename,
    });
    const primaryKey = keys('primary-key', a.primaryKey ? [a.primaryKey] : [], b.primaryKey ? [b.primaryKey] : []);
    const uniques = keys('unique', a.uniques, b.uniques);
    const foreignKeys = namedChanges(a.foreignKeys, b.foreignKeys, {
        add: foreignKey => ({ kind: 'add-foreign-key', table, foreignKey }),
        drop: foreignKey => ({ kind: 'drop-foreign-key', table, constraint: foreignKey.name, references: foreignKey.target }),
        rename,
    });
    const checks = namedChanges(a.checks, b.checks, { add: check => ({ kind: 'add-check', table, check }), drop: check => ({ kind: 'drop-check', table, constraint: check.name }), rename });
    const indexes = namedChanges(a.indexes, b.indexes, {
        add: index => ({ kind: 'add-index', table, index }),
        drop: index => ({ kind: 'drop-index', table, index: index.name }),
        rename: (from, to) => ({ kind: 'rename-index', table, from: from.name, to: to.name }),
    });
    // A key comes before a foreign key that may point to it, and goes after it.
    const named = [primaryKey, uniques, foreignKeys, checks, indexes];
    return [
        ...(a.comment !== b.comment ? [{ kind: 'set-comment' as const, table, ...(a.comment !== undefined ? { comment: a.comment } : {}) }] : []),
        ...named.flatMap(each => each.renames),
        ...[...named].reverse().flatMap(each => each.drops),
        ...a.columns.flatMap((column): Change[] => {
            const before = byName(b.columns, column.name);
            return before ? changesOfColumn(table, column, before) : [{ kind: 'add-column', table, column }];
        }),
        ...missing(b.columns, a.columns).map(column => ({ kind: 'drop-column' as const, table, column: column.name })),
        ...named.flatMap(each => each.adds),
    ];
}

/**
 * Constraints or indexes: one that is missing is added, one that is unexpected is dropped, one that changed is dropped
 * and added again, and one with the same definition under another name is renamed, which loses nothing.
 */
function namedChanges<T extends { name: string }>(a: T[], b: T[], make: { add: (each: T) => Change, drop: (each: T) => Change, rename: (from: T, to: T) => Change }): NamedChanges {
    const definition = (each: T) => JSON.stringify({ ...each, name: undefined });
    const renames = pairs(missing(b, a), missing(a, b), (from, to) => definition(from) === definition(to));
    const renamed = (each: T) => renames.some(pair => pair.from === each || pair.to === each);
    return {
        renames: renames.map(pair => make.rename(pair.from, pair.to)),
        drops: b.filter(each => !renamed(each) && (!byName(a, each.name) || !same(each, byName(a, each.name)))).map(make.drop),
        adds: a.filter(each => !renamed(each) && (!byName(b, each.name) || !same(each, byName(b, each.name)))).map(make.add),
    };
}

function changesOfColumn(table: string, a: Column, b: Column): Change[] {
    const column = a.name;
    return [
        ...(a.generated !== b.generated || a.virtual !== b.virtual ? [{ kind: 'change-generated' as const, table, column: a, ...(b.generated !== undefined ? { from: b.generated } : {}) }] : []),
        ...(a.type !== b.type || a.typeDetails !== b.typeDetails ? [{ kind: 'change-type' as const, table, column, from: b, to: a, wider: isWider(b, a) }] : []),
        ...(a.nullable !== b.nullable ? [a.nullable ? { kind: 'drop-not-null' as const, table, column } : { kind: 'set-not-null' as const, table, column: a }] : []),
        ...(a.default !== b.default ? [a.default === undefined ? { kind: 'drop-default' as const, table, column } : { kind: 'set-default' as const, table, column, default: a.default }] : []),
        ...(a.identity !== b.identity ? [{ kind: 'change-identity' as const, table, column, ...(b.identity ? { from: b.identity } : {}), ...(a.identity ? { to: a.identity } : {}),
            ...(a.identityOptions && !b.identity ? { options: a.identityOptions } : {}) }] : []),
        ...(a.identity && b.identity && a.identityOptions && b.identityOptions && !same(a.identityOptions, b.identityOptions)
            ? [{ kind: 'identity-options' as const, table, column, from: b.identityOptions, to: a.identityOptions }] : []),
        ...(a.comment !== b.comment ? [{ kind: 'set-comment' as const, table, column, ...(a.comment !== undefined ? { comment: a.comment } : {}) }] : []),
    ];
}

const INTEGERS = ['smallint', 'integer', 'bigint'];

/** Whether every value of the old type fits into the new one as it is. */
export function isWider(from: Column, to: Column): boolean {
    if (INTEGERS.includes(from.type) && INTEGERS.includes(to.type)) {
        return INTEGERS.indexOf(to.type) > INTEGERS.indexOf(from.type);
    }
    if (from.type === 'character varying') {
        return to.type === 'text' || (to.type === 'character varying' && (to.typeDetails === undefined || Number(to.typeDetails) > Number(from.typeDetails)));
    }
    if (from.type === 'numeric' && to.type === 'numeric' && from.typeDetails && to.typeDetails) {
        const [precision, scale] = from.typeDetails.split(',').map(Number);
        const [newPrecision, newScale] = to.typeDetails.split(',').map(Number);
        return newScale >= scale && newPrecision - newScale >= precision - scale;
    }
    return false;
}

/**
 * The key that a new sequence is to feed. A column says it by its default, and a table by its name, `<table>_seq`, the
 * name that Hibernate gives the sequence of an entity, where its key is one column. Rows that are there have keys
 * already, so the sequence must start behind them; a table that is new has none.
 */
function fedBy(sequence: Sequence, a: SchemaModel, b: SchemaModel): { feeds?: { table: string, column: string } | 'unknown' } {
    const fed = keyFedBy(sequence.name, a);
    if (fed === undefined) {
        return b.tables.length > 0 ? { feeds: 'unknown' } : {};
    }
    return byName(b.tables, fed.table) ? { feeds: fed } : {};
}

function objectChanges(a: SchemaModel, b: SchemaModel): Change[] {
    const usesType = (name: string) => [...a.tables, ...b.tables].some(table => table.columns.some(column => column.type.replace(/\[\]$/, '') === name));
    return [
        ...objectsOfKind(a.sequences, b.sequences, sequence => [{ kind: 'create-sequence', sequence, ...fedBy(sequence, a, b) }], (from, to) => [{ kind: 'change-sequence', from, to }], name => ({ kind: 'drop-sequence', name })),
        ...objectsOfKind(a.enums, b.enums, value => [{ kind: 'create-enum', enum: value }], (from, to) => [{ kind: 'change-enum', from, to }], name => ({ kind: 'drop-enum', name })),
        ...objectsOfKind(a.domains, b.domains, domain => [{ kind: 'create-domain', domain }], (from, to) => [{ kind: 'change-domain', from, to, used: usesType(to.name) }], name => ({ kind: 'drop-domain', name })),
        // A materialized view cannot be changed: the old one goes before the tables change, the new one comes after them.
        ...materializedViewChanges(a.materializedViews, b.materializedViews),
    ];
}

/** Whether the query of a materialized view names another one: as a word of its own, also in quotes. */
const builtOn = (view: MaterializedView, other: MaterializedView) => view.name !== other.name
    && new RegExp(`(?<![\\w"])"?${other.name.replace(/[^\w]/g, '\\$&')}"?(?![\\w"])`).test(view.definition);

/** The views in an order in which each comes behind those that it is built on. */
function lowerFirst(views: MaterializedView[]): MaterializedView[] {
    const placed: MaterializedView[] = [];
    const waiting = [...views];
    while (waiting.length > 0) {
        const ready = waiting.findIndex(view => waiting.every(other => !builtOn(view, other)));
        placed.push(...waiting.splice(ready < 0 ? 0 : ready, 1));
    }
    return placed;
}

/**
 * The materialized views that go and come. A changed one is dropped and made again, which PostgreSQL refuses while
 * another one is built on it: that one goes and comes with it, though its own query stays. What is built on another
 * goes before it and comes behind it, whatever the names are.
 */
function materializedViewChanges(a: MaterializedView[], b: MaterializedView[]): Change[] {
    const going = new Set(b.filter(view => !same(byName(a, view.name), view)).map(view => view.name));
    // What is built on a view that goes, goes too, and so on upwards.
    for (let found = true; found;) {
        const more = b.filter(view => !going.has(view.name) && b.some(other => going.has(other.name) && builtOn(view, other)));
        more.forEach(view => going.add(view.name));
        found = more.length > 0;
    }
    const coming = a.filter(view => going.has(view.name) || !byName(b, view.name));
    const gone = b.filter(view => going.has(view.name));
    const some = (key: 'on' | 'under', names: string[]) => (names.length > 0 ? { [key]: names } : {});
    return [
        ...lowerFirst(gone).reverse().map(view => ({ kind: 'drop-materialized-view' as const, name: view.name, ...some('under', gone.filter(other => builtOn(other, view)).map(other => other.name)) })),
        ...lowerFirst(coming).map(view => ({ kind: 'create-materialized-view' as const, view, ...some('on', coming.filter(other => builtOn(view, other)).map(other => other.name)) })),
    ];
}

function objectsOfKind<T extends { name: string }>(a: T[], b: T[], create: (each: T) => Change[], change: (from: T, to: T) => Change[], drop: (name: string) => Change): Change[] {
    return [
        ...a.flatMap(each => {
            const before = byName(b, each.name);
            return !before ? create(each) : same(before, each) ? [] : change(before, each);
        }),
        ...missing(b, a).map(each => drop(each.name)),
    ];
}

/** What a run brings up to date from `schema/` after the snippets, and what an administrator creates. */
function leftToSchema(a: SchemaModel, b: SchemaModel): Change[] {
    const differs = <T>(list: T[], other: T[], key: (each: T) => string) => list.filter(each => !other.some(that => key(that) === key(each) && same(that, each))).map(key);
    const triggers = (model: SchemaModel) => model.tables.flatMap(table => table.triggers.map(trigger => ({ ...trigger, table: table.name })));
    const what = [
        ...differs(triggers(a), triggers(b), trigger => `trigger ${trigger.table}.${trigger.name}`),
        ...differs(triggers(b), triggers(a), trigger => `trigger ${trigger.table}.${trigger.name}`),
        ...differs(a.views, b.views, view => `view ${view.name}`),
        ...differs(b.views, a.views, view => `view ${view.name}`),
        ...differs(a.routines, b.routines, routine => `${routine.kind} ${routine.name}(${routine.arguments})`),
        ...differs(b.routines, a.routines, routine => `${routine.kind} ${routine.name}(${routine.arguments})`),
    ];
    return [
        ...[...new Set(what)].map(each => ({ kind: 'left-to-schema' as const, what: each })),
        ...missing(a.extensions, b.extensions).map(extension => ({ kind: 'extension' as const, name: extension.name })),
    ];
}
