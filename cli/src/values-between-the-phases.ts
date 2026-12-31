import type { SchemaModel } from '@openbrod/migace-core';
import type { LostValues, ProbedColumn } from '@openbrod/migace-postgresql';

const DOCS = 'https://migace.openbrod.org/docs';

/**
 * The columns that an upgrade drops: those that the release has and `schema/` has not. Between the two phases of a
 * rolling upgrade the older version still writes them, and the proof writes a value of its own into each (M7.35-AC-01).
 */
export function droppedColumns(release: SchemaModel, expected: SchemaModel): ProbedColumn[] {
    const wanted = new Map(expected.tables.map(table => [table.name, new Set(table.columns.map(column => column.name))]));
    return release.tables.flatMap(table => table.columns.filter(column => !wanted.get(table.name)?.has(column.name)).map(column => ({ table: table.name, column: column.name })));
}

const MISSING = { added: 'the value of a row that it added', changed: 'the value that it changed in a row' };

/** The lines of the finding: one pair for each column, then what to do, once. */
export function lostValuesText(lost: LostValues[], release: string): string[] {
    return [
        ...lost.flatMap(each => [
            `✗ ${each.table}.${each.column}: ${each.part !== undefined
                ? `${each.part} carries the values of this column to ${each.arrived.join(' and ')}, and the upgrade drops the column.`
                : `the upgrade carries the values of this column to ${each.arrived.join(' and ')}, and drops the column.`}`,
            `  The value of a row that was there before the phase start arrived. Of what an application of the release ${release} wrote after the phase start, `
                + `${each.missing.length === 1 ? 'this' : 'these'} did not: ${each.missing.map(kind => MISSING[kind]).join(', ')}.`,
        ]),
        `  Instances of the release ${release} run between the two phases and still write this column. A part that reads it once in the phase start does not see what they write afterwards.`,
        '  Read the column once more in the phase finish, before it goes, where the new version does not change what was copied; otherwise a trigger of schema/ has to keep both places the same between the phases.',
        `  The pages: ${DOCS}/moving-columns/ and ${DOCS}/zero-downtime/`,
    ];
}

/**
 * A part of a walk can fail at a row that the proof wrote for a column that goes: a copy carries the value to a place
 * whose rule refuses it. The message of PostgreSQL does not say where the row came from, so the proof says it.
 * Nothing where the failure names no table with such a row.
 */
export function probeRowsBehind(failure: { statement?: string, message: string }, tables: string[]): string[] {
    const text = `${failure.statement ?? ''}\n${failure.message}`;
    const named = tables.filter(table => new RegExp(`(?<![\\w$])${table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`).test(text));
    return named.length === 0 ? [] : [
        'note: for each column that this upgrade drops, the proof wrote rows of its own into the table, with a value that occurs nowhere else: a far day, a large number, a word like mgp000z. '
        + `The statement names ${named.join(' and ')}. If it failed at such a row, the part reads a column that goes, and a rule of the place where it writes refuses the value.`,
    ];
}
