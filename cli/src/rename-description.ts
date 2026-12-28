import type { Table } from '@openbrod/migace-core';
import { describedColumn, withRenamedColumn } from './make/changes.js';
import { newColumn } from './make/parts.js';

/**
 * The rename of a column in a rolling upgrade builds the column a second time, with what its part says under
 * `new-column` and nothing else. A part that says nothing builds the column alone. So a column with an index or a
 * constraint must not be renamed by such a part: they would be gone after the phase `finish`.
 *
 * Whether the column has one is known where the table before the part is known: in the proof of `mig test`, and in
 * the database of an editor.
 */
export interface MissingDescription {
    /** What the part would lose, and what to write. */
    message: string;
    /** The items of the list that the part lacks, as `mig make` writes them. Nothing where MigQL does not read the type of the column. */
    newColumn?: string[];
}

/** What the rename of a column would lose without a description, by the table as it is before the part. Nothing when the column has no index and no constraint. */
export async function descriptionFor(table: Table, rename: { table: string, from: string, to: string }): Promise<MissingDescription | undefined> {
    const has = describedColumn({ tables: [table] }, rename.table, rename.from);
    const lost = [
        ...(has?.indexes ?? []).map(each => `the index ${each.name}`),
        ...(has?.uniques ?? []).map(each => `the unique constraint ${each.name}`),
        ...(has?.checks ?? []).map(each => `the check constraint ${each.name}`),
    ];
    if (lost.length === 0) {
        return undefined;
    }
    const described = describedColumn(withRenamedColumn({ tables: [table] }, rename.table, rename.from, rename.to), rename.table, rename.to)!;
    return {
        message: `column-rename ${rename.table}.${rename.from} to ${rename.to}: the column has ${listed(lost)}, and the part does not say what the new column has. `
            + 'In a rolling upgrade the rename builds the column a second time, with what the part says under "new-column" and nothing else: these would be gone after the phase finish. '
            + 'Add "new-column" to the part, with a statement for the column and for each of them.',
        ...await newColumn(rename.table, described),
    };
}

const listed = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
