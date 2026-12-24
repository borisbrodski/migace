import type { SchemaNames } from '@openbrod/migace-core';

type Range = { start: { line: number, character: number }, end: { line: number, character: number } };

/** The names that each part of a file meets: where each part stands, and the names before it, where they are known. */
export interface NamesOfAFile {
    parts: Range[];
    before: Array<SchemaNames | undefined>;
}

/**
 * The tables and columns that exist when a run reaches a part, for the files that somebody has worked out: completion
 * offers them. The store is empty until somebody fills it; a language server that knows the commands does, with a
 * database of its own. Without names, completion offers what it offers without them.
 */
export class NamesOfParts {
    private readonly byFile = new Map<string, NamesOfAFile>();

    /** Takes the names of a file, by its URI, or forgets them. */
    set(uri: string, names: NamesOfAFile | undefined): void {
        if (names) {
            this.byFile.set(uri, names);
        } else {
            this.byFile.delete(uri);
        }
    }

    /** The names that the part meets in whose lines a line stands, counted from 0. */
    at(uri: string, line: number): SchemaNames | undefined {
        const names = this.byFile.get(uri);
        const index = names?.parts.findIndex(part => line >= part.start.line && line <= part.end.line) ?? -1;
        return index < 0 ? undefined : names!.before[index];
    }
}
