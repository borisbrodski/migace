import { Worker } from 'node:worker_threads';

/**
 * A database in the process can hold the whole thread: while PostgreSQL works, nothing else of the command runs, no
 * timer either. A call that does not return, as the dump of a large schema did not (M7.25-AC-01), would wait without
 * an end and without a word. So a second thread looks at a clock that the calls set, and says after a time what the
 * command waits for. It writes with a call that does not need the first thread.
 */

/** What a call is doing, as the words behind "has been": `writing the dump of the database`. */
export type Watch = (<T>(doing: string, call: () => Promise<T>) => Promise<T>) & { end(): void };

/**
 * The code of the second thread. `state` is shared: the time in seconds since the start of the watch at which the call
 * began, counted from 1, or 0 when none runs; and the number of the kind of call.
 */
const THREAD = `
const { workerData } = require('node:worker_threads');
const fs = require('node:fs');
const { state, kinds, after, to, started } = workerData;
const sleeping = new Int32Array(new SharedArrayBuffer(4));
let saidFor = 0;
let said = 0;
for (;;) {
    Atomics.wait(sleeping, 0, 0, Math.max(10, Math.min(1000, after / 4)));
    const began = Atomics.load(state, 0);
    if (began === -1) {
        break;
    }
    if (began === 0 || began !== saidFor) {
        saidFor = began;
        said = 0;
    }
    const waited = Date.now() - started - began;
    if (began !== 0 && waited >= after * (said + 1)) {
        said++;
        const seconds = Math.max(1, Math.round(waited / 1000));
        const line = 'mig: the PostgreSQL in memory has been ' + kinds[Atomics.load(state, 1)] + ' for ' + seconds + (seconds === 1 ? ' second' : ' seconds')
            + ' and has not answered. A call of this kind takes seconds as a rule. Stop the command with Ctrl+C if this goes on.\\n';
        try {
            if (typeof to === 'number') { fs.writeSync(to, line); } else { fs.appendFileSync(to, line); }
        } catch {
            // Nobody listens: the command goes on.
        }
    }
}
`;

/**
 * A watch over the calls of a database: `after` milliseconds without an answer it names the call, and again after the
 * same time. `to` is where it writes: a file descriptor, or the name of a file for a test.
 */
export function watcher(options: { after: number, to: number | string }): Watch {
    const state = new Int32Array(new SharedArrayBuffer(8));
    const kinds: string[] = [];
    const started = Date.now();
    let thread: Worker | undefined;
    let running = 0;
    const watch = async <T>(doing: string, call: () => Promise<T>): Promise<T> => {
        // A call inside a watched call is a part of it: the outer one is what the command waits for.
        if (running++ === 0) {
            if (!kinds.includes(doing)) {
                kinds.push(doing);
                // The thread got the list as it was: a new kind needs a new thread.
                thread?.terminate().catch(() => undefined);
                thread = undefined;
            }
            Atomics.store(state, 1, kinds.indexOf(doing));
            Atomics.store(state, 0, Math.max(1, Date.now() - started));
            if (thread === undefined) {
                thread = new Worker(THREAD, { eval: true, workerData: { state, kinds, after: options.after, to: options.to, started } });
                // The watch keeps no command alive.
                thread.unref();
            }
        }
        try {
            return await call();
        } finally {
            if (--running === 0) {
                Atomics.store(state, 0, 0);
            }
        }
    };
    return Object.assign(watch, {
        end(): void {
            Atomics.store(state, 0, -1);
            thread = undefined;
        },
    });
}
