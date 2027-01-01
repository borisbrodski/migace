import * as fs from 'node:fs';
import type { PlanTestRow, SchemaModel } from '@openbrod/migace-core';
import { compileProject, loadSnippetTexts, PlanError } from '@openbrod/migace-migql';
import { RowRefused, type RowRequest, type RowWriter } from '@openbrod/migace-postgresql';
import { NoValueForCheck, passing } from './make/passing-rows.js';

/** The page that says how a baseline gets the rows that cannot be generated. */
export const ROWS_PAGE = 'https://migace.openbrod.org/docs/proof-loop/#rows-that-mig-baseline-cannot-make';

/** A file of rows for a baseline that cannot be read: the findings, each with its place in the file. */
export class RowsFileRefused extends Error {
    constructor(readonly lines: string[]) {
        super(lines.join('\n'));
    }
}

/** A file of rows is read as the `testdata` of a snippet, which these lines stand before. */
const BEFORE = ['migration: 20000101-0000-rows-of-a-baseline', 'uid: 01BASE00000000000000000000', 'parts:', '  - rows:', '      do: delete from rows_of_a_baseline'];

/**
 * M7.34-AC-02: the rows that an author gives a baseline, for the tables whose rows MIG-Ace cannot make. The file has
 * the key `testdata` with entries as a snippet has them. `shown` is the name of the file in a message; the line of a
 * row is its line in the file.
 */
export async function rowsOfFile(file: string, shown: string): Promise<PlanTestRow[]> {
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const project = await loadSnippetTexts([`${BEFORE.join('\n')}\n${text}`]);
    const inFile = (line: number) => Math.max(line - BEFORE.length, 1);
    try {
        // A finding of the checks of MigQL comes as an error of the plan, with its place.
        const { plan } = await compileProject(project);
        return (plan.snippets[0].testData ?? []).map(row => ({ ...row, file: shown, line: inFile(row.line) }));
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        throw new RowsFileRefused(error.messages.map(message => `${shown}:${inFile(message.line)}:${message.column}: error: ${message.message}`));
    }
}

/** A table for which a generated row could not be made, and why. */
export interface NotMade {
    table: string;
    reason: string;
}

/**
 * M7.34-AC-01: the generated rows of a baseline, each made to pass the checks of its table as `mig make` makes a test
 * row pass: a list of values, a range, a comparison with a constant are read from the check. A row that cannot be
 * made does not end the command: it is left out and named. The transaction of a ring of tables is ended.
 */
export async function insertGeneratedRows(rows: RowRequest[], model: SchemaModel, writer: RowWriter): Promise<{ inserted: number, notMade: NotMade[] }> {
    const notMade: NotMade[] = [];
    const note = (table: string, reason: string) => {
        if (!notMade.some(each => each.table === table && each.reason === reason)) {
            notMade.push({ table, reason });
        }
    };
    let inserted = 0;
    for (const row of rows) {
        try {
            const passed = await passing(row, [], row.values, model.tables.find(table => table.name === row.table), writer, async () => undefined);
            if (passed.refused === undefined) {
                inserted += 1;
            } else {
                const reference = /^The table (.+) has no row for the column (.+) of .+\. Add a row for it first\.$/.exec(passed.refused);
                note(row.table, reference ? `the table ${reference[1]} has no row for the column ${reference[2]}` : passed.refused.replace(/\.$/, ''));
            }
        } catch (error) {
            if (!(error instanceof NoValueForCheck)) {
                throw error;
            }
            note(row.table, `the check ${error.check.name}, ${error.check.expression}, refuses ${error.columns.length === 1 ? 'a generated value of' : 'the generated values of'} ${error.columns.join(', ')}`);
        }
    }
    // The references that waited for a row of a ring are set now. One that the database refuses stays empty.
    try {
        await writer.complete();
    } catch (error) {
        if (!(error instanceof RowRefused)) {
            throw error;
        }
        note(error.row?.table ?? 'a ring of tables', `a reference that waited for its row could not be set: ${error.message.replace(/\.$/, '')}`);
    }
    return { inserted, notMade: notMade.sort((a, b) => (a.table < b.table ? -1 : a.table > b.table ? 1 : 0)) };
}

/** What `mig baseline` says about the rows that it could not make, and how the author adds them. */
export function notMadeText(notMade: NotMade[], name: string): string[] {
    const tables = new Set(notMade.map(each => each.table)).size;
    return notMade.length === 0 ? [] : [
        `mig baseline: rows could not be made for ${tables === 1 ? '1 table' : `${tables} tables`}. The baseline is written with the other rows.`,
        ...notMade.map(each => `  ${each.table}: ${each.reason}`),
        `Give these rows in a file, in the form of the entries of testdata, and make the baseline again: mig baseline ${name} --replace --rows <file>`,
        `A row of the file comes before the generated rows, so a generated row can refer to it. See ${ROWS_PAGE}`,
    ];
}
