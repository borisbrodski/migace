import type { Database, SchemaModel } from '@openbrod/migace-core';
import { columnsOfCheck, valuesRefusedLater } from '@openbrod/migace-migql';
import { rowWriter } from '@openbrod/migace-postgresql';

/**
 * A check that comes in the phase `finish`, on a column that the older release writes. Between the phases the older
 * version goes on writing what its own release allows: a constant of an enum under its old name, a number that a new
 * range leaves out. The rows of the tests do not have such values, so the phase `finish` of a proof passed, and that
 * of an installation stopped at the check, when no older instance was left and nobody knew the old value any more.
 */

/** A check of `schema/` that the database does not have after the phase `start`, on one column that the older release has. */
export interface LaterCheck {
    table: string;
    name: string;
    column: string;
    /** What the older release may write and the check refuses, as literals. Nothing where the checks do not say it. */
    values?: string[];
}

const byName = <T extends { name: string }>(list: T[], name: string) => list.find(each => each.name === name);

/** `kept` is the schema of the older release, `started` the database behind the phase `start`, `expected` is `schema/`. */
export function laterChecks(kept: SchemaModel, started: SchemaModel, expected: SchemaModel): LaterCheck[] {
    return expected.tables.flatMap(table => {
        const [older, now] = [byName(kept.tables, table.name), byName(started.tables, table.name)];
        if (!older || !now) {
            return [];
        }
        return table.checks.filter(check => !now.checks.some(each => each.name === check.name || each.expression === check.expression)).flatMap(check => {
            const columns = check.columns ?? columnsOfCheck(check.expression);
            if (columns.length !== 1 || !byName(older.columns, columns[0])) {
                return [];
            }
            const [column] = columns;
            const before = older.checks.filter(each => (each.columns ?? columnsOfCheck(each.expression)).includes(column)).map(each => each.expression);
            const values = valuesRefusedLater(before, check.expression, column);
            return [{ table: table.name, name: check.name, column, ...(values === undefined ? {} : { values }) }];
        });
    });
}

/** A row that the proof wrote between the phases, as the older version writes it. */
export interface RowOfTheOlderVersion extends LaterCheck {
    value: string;
}

/**
 * Writes, for each value that a later check refuses, a row as an application of the older release writes it: with the
 * columns that the release knows. A value that the database does not take is left out; the older version could not
 * write it either.
 */
export async function writeAsTheOlderVersion(database: Database, schema: string, knows: (table: string, column: string) => boolean, checks: LaterCheck[]): Promise<RowOfTheOlderVersion[]> {
    const written: RowOfTheOlderVersion[] = [];
    for (const check of checks) {
        for (const value of check.values ?? []) {
            const writer = rowWriter(database, schema, knows);
            try {
                await writer.insert({ table: check.table, fill: 'required', values: { [check.column]: { sql: value } } });
                await writer.complete();
                written.push({ ...check, value });
            } catch {
                await writer.complete().catch(() => undefined);
            }
        }
    }
    return written;
}

/** The note for a check whose refused values the proof cannot make. */
export function cannotMakeText(check: LaterCheck, release: string): string {
    return `note: the check ${check.table}.${check.name} comes in the phase finish. Rows that an application of the release ${release} writes until then have to pass it: `
        + `the proof could not make a value of ${check.column} that the release allows and the check refuses, so it has not tried one.`;
}

/** What a walk adds to a phase `finish` that stopped at a check for which it wrote such rows. Nothing where the failure is another one. */
export function refusedRowsText(failure: { statement?: string, message: string }, written: RowOfTheOlderVersion[], release: string): string[] {
    const met = written.filter(row => `${failure.statement ?? ''} ${failure.message}`.includes(row.name));
    if (met.length === 0) {
        return [];
    }
    const [{ table, column, name }] = met;
    return [
        `  The proof wrote ${met.length === 1 ? 'a row' : `${met.length} rows`} into ${table} between the phases, as an application of the release ${release} writes them: ${column} = ${met.map(row => row.value).join(', ')}.`,
        `  The release ${release} allows that, and the check ${name} refuses it. Such rows are there at an installation when the phase finish begins.`,
        '  Convert them once more in the phase finish, in a part before the one that adds the check.',
    ];
}
