import type { SchemaNames, SchemaObjects } from '@openbrod/migace-core';

type Range = { start: { line: number, character: number }, end: { line: number, character: number } };

/** The names that each part of a file meets: where each part stands, and the names before it, where they are known. */
export interface NamesOfAFile {
    parts: Range[];
    before: Array<SchemaNames | undefined>;
    /** The constraints, indexes and sequences that each part meets, where they are known. */
    objects?: Array<SchemaObjects | undefined>;
    /** The names behind each part, where the part ran in the database of the one who worked them out. */
    after?: Array<SchemaNames | undefined>;
    /** The names before the first part of the snippet and behind its last one, and what else the schema has at these two points: for its test rows. */
    start?: SchemaNames;
    end?: SchemaNames;
    startObjects?: SchemaObjects;
    endObjects?: SchemaObjects;
    /** Whether the run reached each part. A part that it did not reach keeps the names that were known for completion, and they are not checked. */
    reached?: boolean[];
}

/**
 * The tables and columns that exist when a run reaches a part, for the files that somebody has worked out: completion
 * offers them, and a name that is among them gets a colour. The store is empty until somebody fills it; a language server that knows the commands does, with a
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
        const index = this.indexOf(names, line);
        return index < 0 ? undefined : names!.before[index];
    }

    /** The constraints, indexes and sequences that the part meets in whose lines a line stands. */
    objectsAt(uri: string, line: number): SchemaObjects | undefined {
        const names = this.byFile.get(uri);
        const index = this.indexOf(names, line);
        return index < 0 ? undefined : names!.objects?.[index];
    }

    /**
     * The names that the rows of test data of a file meet: those before the snippet for `testdata-before`, those behind
     * it for `testdata`, each with the columns that a row must give. Nothing where they are not known.
     */
    ofTestRows(uri: string, kind: 'testdata:' | 'testdata-before:'): { names: SchemaNames, mandatory: ReadonlyMap<string, readonly string[]> } | undefined {
        const known = this.byFile.get(uri);
        const names = kind === 'testdata:' ? known?.end : known?.start;
        const objects = kind === 'testdata:' ? known?.endObjects : known?.startObjects;
        return names ? { names, mandatory: objects?.mandatory ?? new Map() } : undefined;
    }

    /** The names before and behind the part in whose lines a line stands, each where it is known, for a part that the run reached. */
    around(uri: string, line: number): { before?: SchemaNames, after?: SchemaNames } {
        const names = this.byFile.get(uri);
        const index = this.indexOf(names, line);
        return index < 0 || names!.reached?.[index] === false ? {} : { before: names!.before[index], after: names!.after?.[index] };
    }

    private indexOf(names: NamesOfAFile | undefined, line: number): number {
        return names?.parts.findIndex(part => line >= part.start.line && line <= part.end.line) ?? -1;
    }
}
