import type { Column } from '@openbrod/migace-core';
import { expressionProblem } from '@openbrod/migace-migql';
import type { Questions } from './parts.js';
import { migqlType, postgresqlType } from './sql.js';

/** A terminal: a question and its answer, and a line of text. */
export interface Terminal {
    ask(question: string): Promise<string>;
    print(line: string): void;
}

/** Without a terminal, or with `--batch`: nothing is asked. A removal is accepted with a note, every other decision becomes a todo. */
export const BATCH: Questions = {
    valueForRows: async () => undefined,
    isRename: async () => undefined,
    confirmRemoval: async () => undefined,
    conversion: async () => undefined,
    valueForCheck: async () => undefined,
};

/** Asks until the answer is a MigQL expression or one of the other answers the question allows. Gives the answer as typed. */
async function expressionOr(others: string[], terminal: Terminal, question: string): Promise<string> {
    for (;;) {
        const answer = (await terminal.ask(question)).trim();
        if (others.includes(answer)) {
            return answer;
        }
        const problem = await expressionProblem(answer);
        if (problem === undefined) {
            return answer;
        }
        terminal.print(`  Not a MigQL expression: ${problem}`);
    }
}

/** The questions of `mig make`, asked in a terminal. */
export function terminalQuestions(terminal: Terminal): Questions {
    return {
        async valueForRows(table: string, column: Column) {
            const answer = await expressionOr([''], terminal,
                `Value for the rows of ${table} that exist, column ${column.name} ${migqlType(column) ?? postgresqlType(column)} (empty: decide later): `);
            return answer === '' ? undefined : answer;
        },
        async isRename(from: string, to: string) {
            return /^y(es)?$/i.test((await terminal.ask(`Is this a rename of ${from} to ${to}? [y/N] `)).trim());
        },
        async confirmRemoval(what: string) {
            return !/^no?$/i.test((await terminal.ask(`Remove ${what}? Its data is lost. [Y/n] `)).trim());
        },
        async timeZone(table: string, column: string) {
            const answer = (await terminal.ask(`In which time zone were the times of ${table}.${column} written? A name such as Europe/Berlin or UTC (empty: decide later): `)).trim();
            return answer === '' ? undefined : answer;
        },
        async conversion(table: string, column: string, from: string, to: string) {
            const answer = await expressionOr(['', '?'], terminal, `The type of ${table}.${column} changes from ${from} to ${to}. ` +
                'Enter converts as PostgreSQL does, an expression is the conversion with using, ? decides later: ');
            return answer === '?' ? undefined : answer;
        },
        async valueForCheck(row, check, columns, column) {
            const answer = await expressionOr([''], terminal, `A test row of ${row.table} (fill: ${row.fill}) does not pass the check ${check.name}: ${check.expression}. ` +
                `${columns.length > 1 ? `The check is about ${columns.join(', ')}. ` : ''}Value for ${column} in the test row (empty: stop): `);
            return answer === '' ? undefined : answer;
        },
    };
}
