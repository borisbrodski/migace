import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Database, DatabaseProvider } from '@openbrod/migace-core';

/** A database at a state, and where it came from: it was there, its files were on the disk, or it was built now. */
export type StateOfASchema = { database: Database, from: 'memory' | 'disk' | 'built' } | { failed: string };

const ENDING = '.state';

/** The key of a state from everything that decides it: the name of its file. */
export function keyOf(decides: unknown): string {
    return createHash('sha256').update(JSON.stringify(decides)).digest('hex').slice(0, 32);
}

/**
 * The states of the schema of one project that an editor keeps: one database in memory, which is the state that was
 * asked for last, and the files of the newest states in a folder that keeps itself out of git. A state is built once;
 * the next start of the editor finds its files.
 */
export class SchemaStates {
    private current?: { key: string, database: Database };
    /** The states that could not be built, with the reason: while the editor runs, the same thing is not tried again. */
    private readonly failed = new Map<string, string>();

    /** `keep` is the number of states whose files stay in the folder. */
    constructor(private readonly databases: DatabaseProvider, private readonly folder: string, private readonly keep = 4) {}

    /**
     * The database at the last state of a chain. The chain names the states on the way to it, each by its key: the
     * state before a later snippet is the state before an earlier one and the parts between. The furthest state on the
     * way that is there is the start: the database in memory when it is at one, otherwise the files of one.
     *
     * `build` brings the database from the state `chain[from]` to the last one, or says why it cannot; `from` is -1
     * for a new, empty database. With `keep` it can have the files of a state on the way written, when the database
     * is at it. The database that was asked for before is closed or goes on to the new state: whoever holds it must
     * not use it any more.
     */
    async at(chain: string[], build: (database: Database, from: number, keep: (index: number) => Promise<void>) => Promise<string | undefined>): Promise<StateOfASchema> {
        const key = chain.at(-1)!;
        if (this.current?.key === key) {
            return { database: this.current.database, from: 'memory' };
        }
        if (this.failed.has(key)) {
            return { failed: this.failed.get(key)! };
        }
        const start = await this.startOf(chain);
        if (start.from === chain.length - 1) {
            this.current = { key, database: start.database };
            return { database: start.database, from: 'disk' };
        }
        const { database, from } = start;
        // While it is built the database is at no state that has a key.
        this.current = undefined;
        const keep = async (index: number): Promise<void> => {
            if (database.keep) {
                this.write(this.fileOf(chain[index]), await database.keep());
            }
        };
        let reason: string | undefined;
        try {
            reason = await build(database, from, keep);
        } catch (error) {
            await database.close();
            throw error;
        }
        if (reason !== undefined) {
            await database.close();
            this.failed.set(key, reason);
            return { failed: reason };
        }
        this.current = { key, database };
        await keep(chain.length - 1);
        return { database, from: 'built' };
    }

    /** The database to start from, and the place of its state in the chain: -1 for a new, empty database. */
    private async startOf(chain: string[]): Promise<{ database: Database, from: number }> {
        const inMemory = this.current ? chain.lastIndexOf(this.current.key) : -1;
        if (inMemory >= 0) {
            return { database: this.current!.database, from: inMemory };
        }
        await this.close();
        for (let from = chain.length - 1; from >= 0; from--) {
            const database = await this.restored(this.fileOf(chain[from]));
            if (database) {
                return { database, from };
            }
        }
        return { database: await this.databases.create(), from: -1 };
    }

    private fileOf(key: string): string {
        return path.join(this.folder, `${key}${ENDING}`);
    }

    /** Whether the state of a key is the one in memory: asking for it then costs nothing. */
    inMemory(key: string): boolean {
        return this.memory(key) !== undefined;
    }

    /** The database at the state of a key, when that is the one in memory. */
    memory(key: string): Database | undefined {
        return this.current?.key === key ? this.current.database : undefined;
    }

    /** Ends the database in memory. The files stay. */
    async close(): Promise<void> {
        const database = this.current?.database;
        this.current = undefined;
        await database?.close();
    }

    /** The database from the files of a state, when they are there and are a database. */
    private async restored(file: string): Promise<Database | undefined> {
        if (!this.databases.restore || !fs.existsSync(file)) {
            return undefined;
        }
        try {
            const database = await this.databases.restore(fs.readFileSync(file));
            // A state that is used is a new one: the oldest go first.
            const now = new Date();
            fs.utimesSync(file, now, now);
            return database;
        } catch {
            // The state is built, and its files take the place of these.
            return undefined;
        }
    }

    private write(file: string, files: Uint8Array): void {
        fs.mkdirSync(this.folder, { recursive: true });
        const ignore = path.join(this.folder, '.gitignore');
        if (!fs.existsSync(ignore)) {
            fs.writeFileSync(ignore, '*\n');
        }
        // Another editor on the same project may write the same state: a whole file takes the place of a whole file.
        const partial = `${file}.${process.pid}.partial`;
        fs.writeFileSync(partial, files);
        fs.renameSync(partial, file);
        const states = fs.readdirSync(this.folder).filter(name => name.endsWith(ENDING))
            .map(name => ({ name, changed: fs.statSync(path.join(this.folder, name)).mtimeMs }))
            .sort((a, b) => b.changed - a.changed);
        for (const old of states.slice(this.keep)) {
            fs.rmSync(path.join(this.folder, old.name), { force: true });
        }
    }
}
