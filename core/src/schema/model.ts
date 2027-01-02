/**
 * The schema of a database as MIG-Ace sees it: only what the application depends on.
 * Owners, grants, tablespaces and storage settings are not part of it.
 *
 * Texts that the database stores in its own form (defaults, check expressions, view
 * definitions) are kept as the database returns them.
 */
export interface SchemaModel {
    tables: Table[];
    sequences: Sequence[];
    views: View[];
    materializedViews: MaterializedView[];
    /** Functions and procedures. */
    routines: Routine[];
    enums: EnumType[];
    domains: Domain[];
    extensions: Extension[];
    /**
     * Only in a database between the two phases of a rolling upgrade that renames a column: the pairs of columns that
     * a trigger of MIG-Ace keeps the same. The trigger and its function are no part of the model. A comparison of two
     * schemas does not look at this; the comparison for an application that knows one column of a pair does.
     */
    synced?: SyncedColumns[];
}

/** Two columns of a table that hold the same value in every row: the old and the new name of a column that is being renamed. */
export interface SyncedColumns {
    table: string;
    from: string;
    to: string;
}

export interface Table {
    name: string;
    comment?: string;
    /** The table is partitioned: its rows are in its partitions. The key and the bounds are not in the model. */
    partitioned?: true;
    /** The table is a partition of another table. Which one, and for which rows, is not in the model. */
    partition?: true;
    /** The order of the columns has no meaning. */
    columns: Column[];
    primaryKey?: KeyConstraint;
    uniques: KeyConstraint[];
    foreignKeys: ForeignKey[];
    checks: CheckConstraint[];
    /** Indexes that the author created. The index behind a key belongs to the key and is not listed. */
    indexes: Index[];
    triggers: Trigger[];
}

export interface Column {
    name: string;
    /** The type without length or precision, for example `character varying`. */
    type: string;
    /** Length, or precision and scale, for example `100` or `12,2`. */
    typeDetails?: string;
    nullable: boolean;
    default?: string;
    /** Set for an identity column. Its sequence belongs to the column and is not listed. */
    identity?: 'always' | 'by default';
    /** For an identity column: where its numbers start, their step and their bounds, as a sequence has them. */
    identityOptions?: IdentityOptions;
    /** The expression of a column that the database computes from other columns. Such a column has no default. */
    generated?: string;
    /** Set for a computed column whose value the database computes when it is read, and does not store. */
    virtual?: true;
    comment?: string;
}

/** A primary key or a unique constraint. The order of the columns has a meaning. */
export interface KeyConstraint {
    name: string;
    columns: string[];
    /** Set for a unique constraint that treats two empty values as equal: one row with an empty value, and no second. */
    nullsNotDistinct?: true;
    /**
     * The whole definition as the database prints it, with its options. Nothing that the database
     * says of it can differ unseen, also what the model has no word for, and what a later version adds.
     */
    definition?: string;
    comment?: string;
}

export interface ForeignKey {
    name: string;
    columns: string[];
    target: string;
    targetColumns: string[];
    onUpdate: string;
    onDelete: string;
    /** Set when a transaction may check the key at its end, with the way it starts: checked at once, or at the end. */
    deferrable?: 'initially immediate' | 'initially deferred';
    /**
     * The whole definition as the database prints it, with its options. Nothing that the database
     * says of it can differ unseen, also what the model has no word for, and what a later version adds.
     */
    definition?: string;
    comment?: string;
}

export interface CheckConstraint {
    name: string;
    expression: string;
    /** The columns that the expression names, where the reader of the database says them. */
    columns?: string[];
    /**
     * The whole definition as the database prints it, with `…` in place of the expression, which has its own place here. Nothing that the database
     * says of it can differ unseen, also what the model has no word for, and what a later version adds.
     */
    definition?: string;
    comment?: string;
}

export interface Index {
    name: string;
    unique: boolean;
    /** The access method, for example `btree` or `gin`. */
    method: string;
    /** Column names or expressions, in the order of the index. */
    columns: string[];
    /** The condition of a partial index. */
    condition?: string;
    /**
     * The whole definition as the database prints it, from its method on, with `…` in place of its columns and without its condition, which have their own places here. Nothing that the database
     * says of it can differ unseen, also what the model has no word for, and what a later version adds.
     */
    definition?: string;
    comment?: string;
    /** Set for a unique index that treats two empty values as equal. */
    nullsNotDistinct?: true;
}

export interface Trigger {
    name: string;
    timing: 'before' | 'after' | 'instead of';
    events: string[];
    level: 'row' | 'statement';
    function: string;
    condition?: string;
    comment?: string;
}

/** What an identity column has of a sequence: everything but a name and a type, which are those of its column. */
export type IdentityOptions = Omit<Sequence, 'name' | 'type' | 'comment' | 'ownedBy'>;

export interface Sequence {
    name: string;
    type: string;
    start: string;
    increment: string;
    min: string;
    max: string;
    cache: string;
    cycle: boolean;
    comment?: string;
    /** The column that owns the sequence, as `table.column`: the database drops the sequence with it. A serial column owns its sequence. */
    ownedBy?: string;
}

export interface View {
    name: string;
    definition: string;
    comment?: string;
}

/** A view whose rows are stored. Unlike a view it is changed by snippets, so the proof compares it. */
export interface MaterializedView {
    name: string;
    /** The order of the columns has a meaning: it is the order of the query. */
    columns: MaterializedViewColumn[];
    /** The query, as the database writes it. */
    definition: string;
    indexes: Index[];
    comment?: string;
}

export interface MaterializedViewColumn {
    name: string;
    /** The type as the database writes it, with length or precision, for example `numeric(12,2)`. */
    type: string;
}

export interface Routine {
    kind: 'function' | 'procedure';
    name: string;
    /** The argument list that identifies the routine, for example `integer, text`. */
    arguments: string;
    returns?: string;
    language: string;
    body: string;
    comment?: string;
}

export interface EnumType {
    name: string;
    /** The order of the labels has a meaning. */
    labels: string[];
    comment?: string;
}

export interface Domain {
    name: string;
    type: string;
    nullable: boolean;
    default?: string;
    checks: CheckConstraint[];
    comment?: string;
}

export interface Extension {
    name: string;
}

/** Reads the schema of a database into a model. Every supported database implements it. */
export interface SchemaReader {
    read(): Promise<SchemaModel>;
}
