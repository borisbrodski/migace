import { describe, expect, test } from 'vitest';
import { passingWholeMessages, wholeMessages } from '../src/whole-messages.js';

/** A message of the protocol: its type, its length in four bytes, which counts itself, and its content. */
const message = (type: string, content: number[]) => [type.charCodeAt(0), 0, 0, (content.length + 4) >> 8, (content.length + 4) & 255, ...content];
/** The first message of a connection, which has no type. */
const startup = (content: number[]) => [0, 0, (content.length + 4) >> 8, (content.length + 4) & 255, ...content];
const bytes = (...parts: number[][]) => new Uint8Array(parts.flat());
const LONG = Array.from({ length: 9000 }, (_, index) => 65 + (index % 26));

// M7.25-AC-01
describe('The bytes at the start that are whole messages of the protocol', () => {
    test('are all of them when every message is there to its end', () => {
        expect(wholeMessages(bytes(message('Q', [1, 2, 3])))).toBe(8);
        expect(wholeMessages(bytes(message('P', [1]), message('S', []), message('Q', LONG)))).toBe(6 + 5 + 9005);
        expect(wholeMessages(bytes())).toBe(0);
    });

    test('end before a message whose end is not there yet, or whose length is not', () => {
        const query = message('Q', LONG);

        expect(wholeMessages(bytes(query.slice(0, 8192)))).toBe(0);
        expect(wholeMessages(bytes(message('S', []), query.slice(0, 8192)))).toBe(5);
        expect(wholeMessages(bytes(message('S', []), [81, 0, 0]))).toBe(5);
    });

    test('are all of them where a length is smaller than a length can be: the database says what is wrong, and nothing waits without an end', () => {
        expect(wholeMessages(bytes([0, 0, 0, 0, 9, 9]))).toBe(6);
        expect(wholeMessages(bytes(message('S', []), [81, 0, 0, 0, 3, 1, 2]))).toBe(12);
    });

    test('count the first message of a connection, which starts with its length', () => {
        expect(wholeMessages(bytes(startup([0, 3, 0, 0, 117, 0])))).toBe(10);
        expect(wholeMessages(bytes(startup([0, 3, 0, 0, 117, 0]).slice(0, 7)))).toBe(0);
        expect(wholeMessages(bytes(startup([0, 3, 0, 0]), message('Q', [1])))).toBe(8 + 6);
    });
});

describe('A database that is given whole messages alone', () => {
    /** A stand-in for the database in memory that notes what it is sent, and answers every call with the number of bytes. */
    function database() {
        // The real one keeps what it knows in private fields, which only the database itself can read.
        class StandIn {
            readonly sent: number[][] = [];
            readonly other = 'kept';
            readonly #secret = 'kept in private';

            answer(): string {
                return this.#secret;
            }

            execProtocolRawStream(message: Uint8Array, options: { onRawData: (data: Uint8Array) => void }): Promise<void> {
                this.sent.push([...message]);
                options.onRawData(new Uint8Array([message.length & 255]));
                return Promise.resolve();
            }
        }
        return new StandIn();
    }

    test('gets a message that comes in two pieces as one, when its end is there', () => {
        const pg = database();
        const answers: number[] = [];
        const careful = passingWholeMessages(pg);
        const query = message('Q', LONG);

        void careful.execProtocolRawStream(bytes(query.slice(0, 8192)), { onRawData: data => answers.push(...data) });
        expect(pg.sent).toEqual([]);
        void careful.execProtocolRawStream(bytes(query.slice(8192), message('S', [])), { onRawData: data => answers.push(...data) });

        expect(pg.sent).toEqual([[...query, ...message('S', [])]]);
        expect(answers).toEqual([(9005 + 5) & 255]);
    });

    test('gets a whole message at once, and what follows it without an end waits', () => {
        const pg = database();
        const careful = passingWholeMessages(pg);

        void careful.execProtocolRawStream(bytes(message('S', []), [81, 0]), { onRawData: () => undefined });
        void careful.execProtocolRawStream(bytes([0, 0, 5, 7]), { onRawData: () => undefined });

        expect(pg.sent).toEqual([message('S', []), message('Q', [7])]);
    });

    // M7.27-AC-05: the makers of the tool will frame the messages there. Then this stand-in changes nothing.
    test('passes on what a tool sends that frames the messages itself, piece for piece, with the answer of each', () => {
        const pg = database();
        const answers: number[] = [];
        const careful = passingWholeMessages(pg);
        const startOfAConnection = [0, 0, 0, 8, 0, 3, 0, 0];
        const pieces = [startOfAConnection, message('Q', LONG), message('Q', [7]), [...message('Q', [8]), ...message('S', [])]];

        for (const piece of pieces) {
            void careful.execProtocolRawStream(bytes(piece), { onRawData: data => answers.push(...data) });
        }

        expect(pg.sent).toEqual(pieces);
        expect(answers).toEqual(pieces.map(piece => piece.length & 255));
    });

    test('is the same database in everything else', () => {
        const careful = passingWholeMessages(database());

        expect(careful.other).toBe('kept');
        expect(careful.answer()).toBe('kept in private');
    });
});
