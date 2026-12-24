/** A row as the database gives it: the columns by name. */
export type DatabaseRow = Record<string, unknown>;

/**
 * A database of a command: the expected schema, a baseline, an install. MIG-Ace reaches every database through this
 * interface; which database stands behind it is the business of a package in `databases/`.
 */
export interface Database {
    /** Sends SQL: one statement or several. The rows are those of the last statement; notices go to `onNotice`. */
    send(sql: string, onNotice?: (message: string) => void): Promise<DatabaseRow[]>;
    /** Reads rows with a query that takes parameters. */
    query(sql: string, parameters?: unknown[]): Promise<DatabaseRow[]>;
    /** Loads a file of SQL, such as a dump. */
    load(sql: string): Promise<void>;
    /** The whole database as SQL that `load` reads again. */
    dump(): Promise<string>;
    /**
     * The whole database as files that `restore` of its provider makes a database of again, in a fraction of the time
     * that building it took. Only a database in the process has this.
     */
    keep?(): Promise<Uint8Array>;
    /** Ends the database; nothing of it stays. */
    close(): Promise<void>;
}

/** Where the databases of a command come from. */
export interface DatabaseProvider {
    /** An empty database. */
    create(): Promise<Database>;
    /** A database from the files that `keep` gave, of the same version of the engine. Fails for anything else. */
    restore?(files: Uint8Array): Promise<Database>;
    /** What the databases are, for a message: `PostgreSQL 18.7 (PGlite 0.5.17)`. */
    describe(): Promise<{ text: string, majorVersion: number }>;
}
