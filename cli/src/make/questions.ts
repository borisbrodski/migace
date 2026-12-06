import type { Column } from '@migace/core';
import { expressionProblem } from '@migace/migql';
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
};

/** Asks until the answer is empty or a MigQL expression. */
async function expression(terminal: Terminal, question: string, open: (answer: string) => boolean): Promise<string | undefined> {
    for (;;) {
        const answer = (await terminal.ask(question)).trim();
        if (open(answer)) {
            return answer === '' ? '' : undefined;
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
            const answer = await expression(terminal,
                `Value for the rows of ${table} that exist, column ${column.name} ${migqlType(column) ?? postgresqlType(column)} (empty: decide later): `, text => text === '');
            return answer === '' ? undefined : answer;
        },
        async isRename(from: string, to: string) {
            return /^y(es)?$/i.test((await terminal.ask(`Is this a rename of ${from} to ${to}? [y/N] `)).trim());
        },
        async confirmRemoval(what: string) {
            return !/^no?$/i.test((await terminal.ask(`Remove ${what}? Its data is lost. [Y/n] `)).trim());
        },
        conversion(table: string, column: string, from: string, to: string) {
            return expression(terminal, `The type of ${table}.${column} changes from ${from} to ${to}. ` +
                'Enter converts as PostgreSQL does, an expression is the conversion with using, ? decides later: ', text => text === '' || text === '?');
        },
    };
}
