import * as fs from 'node:fs';

/**
 * The text of a file, read strictly. Node reads a file as UTF-8 and puts the sign for "not readable", U+FFFD, in
 * place of every byte that is none: a file that an editor saved as Latin-1 gave `M�ller` for `Müller`, in a snippet,
 * in the script and in the rows of a customer's database, and the same sign for every letter, so that nobody could
 * tell afterwards which one it was. Nothing said a word, and the proof read the file in the same wrong way.
 */

/** A file whose bytes are not UTF-8. The message names the file, the line and what to do. */
export class NotUtf8 extends Error {
    override readonly name = 'NotUtf8';
}

/** Where the first byte stands that is no part of a letter of UTF-8; nothing for bytes that are UTF-8. */
function firstWrongByte(bytes: Uint8Array): number | undefined {
    for (let index = 0; index < bytes.length;) {
        const first = bytes[index];
        // How many bytes follow, and the smallest second byte that is allowed: shorter forms of a letter and halves of a pair are refused.
        const [following, low, high] = first < 0x80 ? [0, 0, 0]
            : first >= 0xc2 && first <= 0xdf ? [1, 0x80, 0xbf]
                : first === 0xe0 ? [2, 0xa0, 0xbf] : first === 0xed ? [2, 0x80, 0x9f] : first >= 0xe1 && first <= 0xef ? [2, 0x80, 0xbf]
                    : first === 0xf0 ? [3, 0x90, 0xbf] : first === 0xf4 ? [3, 0x80, 0x8f] : first >= 0xf1 && first <= 0xf3 ? [3, 0x80, 0xbf] : [-1, 0, 0];
        if (following < 0) {
            return index;
        }
        for (let next = 1; next <= following; next++) {
            const byte = bytes[index + next];
            const [from, to] = next === 1 ? [low, high] : [0x80, 0xbf];
            if (byte === undefined || byte < from || byte > to) {
                return index;
            }
        }
        index += following + 1;
    }
    return undefined;
}

/** The text of bytes that are UTF-8. `file` is the name under which a message names the file. */
export function textOf(bytes: Uint8Array, file: string): string {
    const wrong = firstWrongByte(bytes);
    if (wrong !== undefined) {
        const line = 1 + bytes.subarray(0, wrong).reduce((count, byte) => count + (byte === 0x0a ? 1 : 0), 0);
        // The column counts letters: the bytes of the line before the wrong one are UTF-8.
        const start = bytes.lastIndexOf(0x0a, wrong) + 1;
        const column = 1 + Buffer.from(bytes.buffer, bytes.byteOffset + start, wrong - start).toString('utf8').length;
        throw new NotUtf8(`${file}:${line}:${column}: the file is not UTF-8: its byte ${wrong + 1} (${bytes[wrong].toString(16).padStart(2, '0')}) is no part of a letter. `
            + 'The files of a project are UTF-8, and MIG-Ace stops here: read all the same, each such letter would become the sign for "not readable", in the script and in the rows of a database. '
            + 'Save the file as UTF-8.');
    }
    // A byte order mark at the start is no part of the text: some editors on Windows write one, and PostgreSQL would read it as the start of the first word.
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8').replace(/^\uFEFF/, '');
}

/**
 * A text without the lines `\\restrict` and `\\unrestrict` that pg_dump writes since August 2025, in every version that
 * is supported: commands of psql that protect the dump while psql reads it. They become empty lines, so that every
 * other line keeps its number.
 */
export function withoutRestrict(text: string): string {
    return text.replace(/^\\(?:un)?restrict \S+[ \t]*$/gm, '');
}

/** A file of a project that the system does not let the tool read. It is a matter of the project, as a wrong setting is. */
export class FileNotRead extends Error {
    override readonly name = 'FileNotRead';

    /** `code` is the code of the system, such as `ENOENT`, for a caller that asks whether the file is there. */
    constructor(message: string, readonly code: string | undefined, cause: unknown) {
        super(message, { cause });
    }
}

const REASONS: Record<string, string> = {
    EISDIR: 'it is a folder.',
    ENOENT: 'it is not there. A link whose target is gone reads like this.',
    EACCES: 'this user has no right to read it.',
    EPERM: 'this user has no right to read it.',
};

/** What the refusal of the system to read a file is for a user: the file as a message names it, and the reason in words. */
export function notRead(error: unknown, name: string): FileNotRead {
    const code = (error as { code?: unknown }).code;
    const reason = typeof code === 'string' && REASONS[code] !== undefined ? REASONS[code] : error instanceof Error ? error.message : String(error);
    return new FileNotRead(`${name}: the file cannot be read: ${reason}`, typeof code === 'string' ? code : undefined, error);
}

/** The text of a file. `name` is how a message names it; without it, its path. */
export function readText(file: string, name = file): string {
    let bytes: Buffer;
    try {
        bytes = fs.readFileSync(file);
    } catch (error) {
        throw notRead(error, name);
    }
    return textOf(bytes, name);
}
