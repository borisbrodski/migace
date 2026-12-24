import type { Database, SchemaNames } from '@openbrod/migace-core';
import { readNames } from './names.js';

/** A part of a snippet for a run that only wants to know the names: its statements, or why it is not run here. */
export type PartToRun = { sql: string[] } | { skipped: string };

/** A name that PostgreSQL did not find: a table, or a column, with its table where PostgreSQL names it. */
export interface MissingName {
    kind: 'table' | 'column';
    name: string;
    table?: string;
}

export interface StatesOfParts {
    /**
     * The names that each part meets, by the index of the part. Behind the part that stopped the run they are those
     * before that part: nothing later is known.
     */
    before: SchemaNames[];
    /** The part at which the run stopped: it failed, or it is not run here. With the name that PostgreSQL missed, when that is why. */
    stopped?: { part: number, message: string, missing?: MissingName };
}

const UNDEFINED_TABLE = '42P01';
const UNDEFINED_COLUMN = '42703';

/**
 * Runs the parts of a snippet on a database that is at the state before the snippet, and reads the names before each
 * part. The parts run in one transaction that is taken back at the end: the database is afterwards as it was, and the
 * next run starts from the same state. No savepoint is used. The run stops at the first part that fails or is not
 * run; what the parts behind it would meet is not known.
 *
 * A statement that cannot run in a transaction, such as an index that is built concurrently, runs in its plain form:
 * the names do not depend on how an index is built.
 */
export async function statesOfParts(database: Database, schema: string, ledgerPrefix: string, parts: PartToRun[]): Promise<StatesOfParts> {
    const before: SchemaNames[] = [];
    let stopped: StatesOfParts['stopped'];
    await database.send('begin');
    try {
        for (const [index, part] of parts.entries()) {
            const names = stopped ? before[stopped.part] : await readNames(database, schema, ledgerPrefix);
            before.push(names);
            if (stopped) {
                continue;
            }
            if ('skipped' in part) {
                stopped = { part: index, message: part.skipped };
                continue;
            }
            try {
                for (const statement of part.sql) {
                    await database.send(inATransaction(statement));
                }
            } catch (error) {
                const missing = missingName(error);
                stopped = { part: index, message: (error as Error).message, ...(missing ? { missing } : {}) };
            }
        }
    } finally {
        await database.send('rollback');
    }
    return { before, ...(stopped ? { stopped } : {}) };
}

/** The statement in the form that a transaction takes: an index is built and dropped without "concurrently". */
function inATransaction(statement: string): string {
    return statement.replace(/^(\s*(?:create\s+(?:unique\s+)?index|drop\s+index)\s+)concurrently\s+/i, '$1');
}

/** The table or the column that PostgreSQL did not find, read from its error. */
function missingName(error: unknown): MissingName | undefined {
    const { code, message } = error as { code?: string, message?: string };
    if (code === UNDEFINED_TABLE) {
        const table = /^relation "(.+)" does not exist$/.exec(message ?? '')?.[1];
        return table === undefined ? undefined : { kind: 'table', name: table };
    }
    if (code !== UNDEFINED_COLUMN) {
        return undefined;
    }
    const ofTable = /^column "(.+)" of relation "(.+)" does not exist$/.exec(message ?? '');
    if (ofTable) {
        return { kind: 'column', name: ofTable[1], table: ofTable[2] };
    }
    // A column behind the name of a table or its alias is written without quotes: column o.totl does not exist.
    const plain = /^column (?:"(.+)"|(?:.+\.)?(.+)) does not exist$/.exec(message ?? '');
    return plain ? { kind: 'column', name: plain[1] ?? plain[2] } : undefined;
}
