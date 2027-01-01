/**
 * The plan of a migration: every snippet of a project with its parts, the statements of every part
 * and what the script has to know to run them. A plan is plain data. It is made for one database;
 * the script of that database is one way to write it down.
 */
export interface Plan {
    /** The prefix of the names of the ledger tables. */
    ledgerPrefix: string;
    /**
     * Set for a project whose native SQL reads a backslash in an ordinary text as an escape: its native steps have
     * `strings`, and a run says so on a database that reads it the other way.
     */
    nativeStrings?: 'off';
    /**
     * The time zone of a run, where the project names another one than UTC. A run sets its own zone for its session:
     * what a statement means, such as the conversion of a time without a zone, does not depend on who sends the script.
     */
    timeZone?: string;
    /** In the order in which they run. */
    snippets: PlanSnippet[];
    /** The archived snippets, in the order of their names. Not there in a project without an archive. */
    archived?: PlanArchived[];
    /**
     * With archived snippets, where the release files say it: the oldest releases that have every archived snippet,
     * which is where the baseline stands. The message of a run on a database that is older names them.
     */
    oldestReleases?: string[];
    /** What a new database gets: the statements of the schema folder that are no replaceable object, in order. */
    install: PlanStatement[];
    /** Views, functions, procedures and triggers, in the order of the files. Every run brings them up to date after the snippets. */
    objects: PlanObject[];
    /**
     * A release of the project had views, functions, procedures or triggers. A script without objects then still drops
     * what the ledger records as installed; without this, it leaves every object alone.
     */
    shippedObjects?: true;
    /** The extensions that the schema needs. A run stops before it changes anything when one is missing. */
    extensions: string[];
    /** What the build reports without stopping: limits of this version and findings for upgrades without downtime. */
    findings: string[];
    /**
     * Set for a project that upgrades while older instances of the application run (`ha.enabled`): its script knows
     * the phases `start` and `finish`. A plan without it gives the script without phases.
     */
    ha?: PlanHa;
}

export interface PlanHa {
    /** The fingerprints of the releases from which the phase `start` of this script may run. */
    compatible: string[];
    /** The release behind a fingerprint, where the project knows it: the message for a database at none of them names the releases. */
    names?: Record<string, string>;
}

/**
 * A snippet that left the script: its file is in the archive. Every database that the project supports has run it,
 * so a run refuses a database whose ledger lacks it, and an install records it as included.
 */
export interface PlanArchived {
    uid: string;
    name: string;
}

/** A statement of the schema folder, with its file and line for messages, and its checksum. */
export interface PlanStatement {
    file: string;
    line: number;
    sql: string;
    checksum: string;
}

export interface PlanObject extends PlanStatement {
    kind: 'view' | 'function' | 'procedure' | 'trigger';
    name: string;
    /** The name; for a function and a procedure with the types of its parameters; for a trigger with its table. */
    identity: string;
    /** The table of a trigger. */
    table?: string;
    /** `comment on` and `grant` for the object, run whenever it is created. */
    extras: string[];
    /** Set for a trigger that a rolling upgrade replaces in the phase `finish`. Every other object follows the rule of its kind. */
    phase?: 'finish';
}

export interface PlanSnippet {
    /** The identity of the snippet. The ledger knows a snippet by it. */
    uid: string;
    name: string;
    /** The name without date and time. */
    slug: string;
    /** What the snippet is for, for the administrator: the script shows it as a comment. */
    doc?: string;
    /** The reason why the snippet never runs again, if it is retired. */
    retired?: string;
    /** Why a released snippet was edited. The script says it where a part ran with the text before. */
    changed?: string;
    parts: PlanPart[];
    /** The rows that the proof inserts for the snippet. They never reach the script. */
    testData?: PlanTestRow[];
    /** The tables that the data statements of the snippet write; `all` when a native part may change any rows. For the coverage rule. */
    writes?: { tables: string[], all: boolean };
}

/** A row of `testdata` or `testdata-before`. Columns that it does not give are filled by the proof. */
export interface PlanTestRow {
    moment: 'before' | 'after';
    table: string;
    fill: 'all' | 'required';
    /** The name given with `as`, by which later rows refer to this one. */
    name?: string;
    /** The given values by the exact name of their column. */
    values: Record<string, PlanTestValue>;
    /** Where the entry is written, for messages. */
    file: string;
    line: number;
}

/** A value of a test row: an expression of the database, a row of the referenced table, or a column of a named row. */
export type PlanTestValue = { sql: string } | { any: true } | { row: string, column: string };

export interface PlanPart {
    name: string;
    /** What the part is for, for the administrator: the script shows it as a comment, and the notice of a failure repeats it. */
    doc?: string;
    /**
     * What the statement of the part does to the database, for the administrator: the lock, what is read or written
     * again, and what a failure leaves behind. The script adds it to the comment of the part, after the doc.
     */
    administratorText?: string;
    /** The checksum of the part as the author wrote it, with the version of its rule: `v1:…`. */
    checksum: string;
    /** The names that the part had before. The ledger may hold its rows under one of them. */
    formerNames?: string[];
    /** The reason why the part never runs again, if it is retired. A database where it ran keeps its record. */
    retired?: string;
    /**
     * Set for a part that breaks older versions of the application: a run of the phase `start` leaves it out, and a
     * run of the phase `finish` runs it. A part without it is of the phase `start`. Only a project with upgrades
     * while the application runs (`ha.enabled`) has such parts.
     */
    phase?: 'finish';
    /** Decided once, before the first step. A snippet has no condition of its own. */
    when?: PlanCondition;
    verifyBefore: PlanCondition[];
    verifyAfter: PlanCondition[];
    /** The message of a part that stops the run. Such a part has no steps. */
    stop?: string;
    /**
     * How many rows the statement of the part may change: from `min` to `max`, both included, without `max` no upper end.
     * `text` is the bounds as written, for the message of a part that changed another number.
     */
    expectRows?: { min: number, max?: number, text: string };
    /** A part that runs in portions of rows. Its one step is sent outside a transaction: the script commits after every portion. */
    batch?: PlanBatch;
    /** The statements of the part. A statement under `do` is one step; an action can have several. */
    steps: PlanStep[];
    /**
     * Set for the rename of a column in two phases whose part does not say what the new column has, in a snippet that
     * a rolling upgrade can run. Such a rename builds the column alone. The proof and an editor look at the column
     * before the part: with an index or a constraint on it, the part is an error there.
     */
    renameWithoutDescription?: { table: string, from: string, to: string };
}

export interface PlanBatch {
    /** The most rows of the table in one portion. */
    size: number;
    /** The table and the column of the key, as SQL names: the column must be unique and not null. */
    table: string;
    column: string;
    /** The column of the key as the statement names it, with its alias or its table. */
    key: string;
    /** The statement in two pieces: the script joins them around the range of a portion. */
    before: string;
    after: string;
}

export interface PlanStep {
    sql: string;
    /** Set for a statement that the database refuses inside a transaction. */
    outsideTransaction: boolean;
    /** For a statement outside a transaction: what removes the rest of a failed attempt before the step is repeated. */
    cleanup?: string;
    /**
     * What takes away what the step has done. A part that stopped before its end and whose text was changed since
     * starts again at its first step: before that, a run undoes the steps that the other text had done, the last one
     * first, each with the undo of the step that has its number now.
     */
    undo?: string;
    /** The columns, as `table.column`, that the step drops or gives another type. Views that use them are dropped before it. */
    columns?: string[];
    /** The tables that the step drops. Views that read them are dropped before it, as for a column. */
    tables?: string[];
    /** The tables that the step creates. A view of that name that `schema/` no longer has goes before it. */
    creates?: string[];
    /**
     * Set for the step that drops the old column of a rename by way of a second column: the table, the two names, and
     * the names of the indexes and constraints that the part builds for the new column. What else names the old column
     * goes with it, and a dry run says so.
     */
    renamed?: { table: string, from: string, to: string, carried: string[] };
    /**
     * Set for a step of the phase `finish` in a part of the phase `start`: an action that carries both phases, such as
     * the drop or the rename of a column in a project with rolling upgrades. A run of the phase `start` ends the part
     * before this step, and a run of the phase `finish` goes on with it.
     */
    phase?: 'finish';
    /**
     * Set for native SQL of a project that reads a backslash in an ordinary text as an escape, as PostgreSQL did before
     * 9.1 (`standard_conforming_strings` is `off`): the statement is read so, and nothing else of a run is.
     */
    strings?: 'off';
}

export interface PlanCondition {
    /** An expression of the database that is true or false. */
    sql: string;
    /** The condition as the author wrote it, for messages. */
    text: string;
}
