import * as fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import type { Database, DatabaseProvider, DatabaseRow } from '@openbrod/migace-core';
import type { DatabaseInAThread, PartToRun, StatesOfParts } from './part-states.js';
import { PGLITE } from './pglite-database.js';

/** Databases that live in a thread of their own. `end` ends the thread and every database in it. */
export interface WorkerDatabases extends DatabaseProvider {
    end(): Promise<void>;
    /** How many times the thread was asked, for a test. */
    calls(): number;
}

type Answer = { call: number, result?: unknown, error?: { message: string, code?: string, position?: string } };

/** The file of the thread: next to this code in the npm package, and in the folder `worker` of the package in the repository. */
function fileOfTheThread(): URL {
    const places = [new URL('./pglite-worker.mjs', import.meta.url), new URL('../worker/pglite-worker.mjs', import.meta.url)];
    return places.find(place => fs.existsSync(place)) ?? places[0];
}

/**
 * The code of a run for names as a file that the thread can load: next to this code, in the build and in the npm
 * package. The sources have no such file; there the run asks the thread statement by statement.
 */
function codeOfTheRun(): URL | undefined {
    const place = new URL('./part-states.js', import.meta.url);
    return fs.existsSync(place) ? place : undefined;
}

/**
 * The databases of PGlite in a thread of their own, for a program that has to answer while a database works: a
 * language server. A database in the process keeps the process from everything else while it starts, more than a
 * second for the first one, and while it runs a statement. These cost a message there and back for every call, and
 * give no notices and no dump. The thread starts with the first database. The run of the parts of a snippet happens in
 * the thread with one call, where the code of the run is a file that the thread can load. `file` and `run` are for a
 * test: another thread, and another code of the run or none.
 */
export function workerDatabases(options: { file?: URL, run?: URL } = {}): WorkerDatabases {
    const file = options.file ?? fileOfTheThread();
    const run = 'run' in options ? options.run : codeOfTheRun();
    let worker: Worker | undefined;
    let calls = 0;
    const waiting = new Map<number, { resolve: (result: unknown) => void, reject: (error: Error) => void }>();

    const failAll = (message: string): void => {
        for (const each of waiting.values()) {
            each.reject(new Error(message));
        }
        waiting.clear();
    };
    const thread = (): Worker => {
        if (worker === undefined) {
            const started = new Worker(file);
            // A program that ends does not wait for this thread.
            started.unref();
            started.on('message', ({ call, result, error }: Answer) => {
                const asked = waiting.get(call);
                waiting.delete(call);
                if (error) {
                    asked?.reject(Object.assign(new Error(error.message), error.code === undefined ? {} : { code: error.code }, error.position === undefined ? {} : { position: error.position }));
                } else {
                    asked?.resolve(result);
                }
            });
            started.on('error', error => {
                if (worker === started) {
                    worker = undefined;
                    failAll(`The thread of the databases failed: ${error.message}`);
                }
            });
            worker = started;
        }
        return worker;
    };
    const ask = <T>(operation: string, database: number | undefined, ...args: unknown[]): Promise<T> => new Promise<T>((resolve, reject) => {
        const call = ++calls;
        waiting.set(call, { resolve: resolve as (result: unknown) => void, reject });
        thread().postMessage({ call, operation, database, args });
    });
    const database = (id: number): Database | DatabaseInAThread => ({
        send: sql => ask<DatabaseRow[]>('send', id, sql),
        query: (sql, parameters = []) => ask<DatabaseRow[]>('query', id, sql, parameters),
        load: async sql => {
            await ask('send', id, sql);
        },
        dump: () => Promise.reject(new Error('A database in a thread of its own gives no dump.')),
        keep: () => ask<Uint8Array>('keep', id),
        close: () => ask<undefined>('close', id),
        ...(run === undefined ? {} : {
            statesOfPartsThere: (schema: string, ledgerPrefix: string, parts: PartToRun[]) => ask<StatesOfParts>('statesOfParts', id, run.href, schema, ledgerPrefix, parts),
        }),
    });
    return {
        create: async () => database(await ask<number>('create', undefined)),
        restore: async files => database(await ask<number>('restore', undefined, files)),
        describe: () => PGLITE.describe(),
        calls: () => calls,
        async end() {
            const ending = worker;
            worker = undefined;
            failAll('The databases were ended.');
            await ending?.terminate();
        },
    };
}
