/**
 * `pg_dump` of PGlite talks to the database through two functions, one that writes bytes and one that reads the
 * answer. It writes at most 8192 bytes at a time, and the tool hands every piece to the database as if it were a whole
 * message of the protocol. A query that is longer comes in two pieces: the database answers nothing to the first, and
 * `pg_dump` waits for the answer without an end, in a loop that stops the whole process. Such a query lists the
 * tables of the schema, and from about 600 tables on it is longer than one piece (PGlite 0.5.17 with its tools
 * 0.4.17, and 0.6.4 with 0.5.4).
 *
 * So the pieces are kept here until a message is whole.
 */

/**
 * The number of bytes at the start that are whole messages of the protocol. A message is its type in one byte, its
 * length in four bytes, which counts itself, and its content. The first message of a connection has no type: it
 * starts with its length, whose first byte is 0, which no type is.
 */
export function wholeMessages(bytes: Uint8Array): number {
    let at = 0;
    while (at + 5 <= bytes.length) {
        const typed = bytes[at] === 0 ? 0 : 1;
        const length = ((bytes[at + typed] << 24) | (bytes[at + typed + 1] << 16) | (bytes[at + typed + 2] << 8) | bytes[at + typed + 3]) >>> 0;
        // A length counts its own four bytes. A smaller one is no message: everything goes to the database, which says what is wrong.
        if (length < 4) {
            return bytes.length;
        }
        if (at + typed + length > bytes.length) {
            break;
        }
        at += typed + length;
    }
    return at;
}

interface TakesRawMessages<Options> {
    execProtocolRawStream(message: Uint8Array, options: Options): Promise<void>;
}

/**
 * The database as `pg_dump` may use it: what is written to it is passed on when it is whole messages, and the start
 * of a message waits for its end. Everything else is the database itself.
 */
export function passingWholeMessages<Options, Pg extends TakesRawMessages<Options>>(pg: Pg): Pg {
    let waiting = new Uint8Array(0);
    const whole = (message: Uint8Array, options: Options): Promise<void> => {
        const all = new Uint8Array(waiting.length + message.length);
        all.set(waiting);
        all.set(message, waiting.length);
        const ready = wholeMessages(all);
        waiting = all.slice(ready);
        return ready === 0 ? Promise.resolve() : pg.execProtocolRawStream(all.slice(0, ready), options);
    };
    return new Proxy(pg, {
        get(target, name) {
            if (name === 'execProtocolRawStream') {
                return whole;
            }
            const value: unknown = Reflect.get(target, name);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}
