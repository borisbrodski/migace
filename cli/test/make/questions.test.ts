import { describe, expect, test } from 'vitest';
import { BATCH, terminalQuestions } from '../../src/make/questions.js';
import { column } from './models.js';

/** A terminal that answers with the given lines and keeps what was shown. */
function terminal(...answers: string[]) {
    const shown: string[] = [];
    return {
        shown,
        ask: async (question: string) => { shown.push(`? ${question}`); return answers.shift() ?? ''; },
        print: (line: string) => { shown.push(line); },
    };
}

const LEVEL = column('loyalty_level', 'character varying', '10', { nullable: false });

// M6.1-AC-15, M6.1-AC-19
describe('Questions in a terminal: removals and renames', () => {
    test('a removal is confirmed by default and refused with n', async () => {
        for (const [answer, expected] of [['', true], ['y', true], ['Yes', true], ['n', false], ['NO', false]] as const) {
            const io = terminal(answer);
            expect(await terminalQuestions(io).confirmRemoval('column customer.mail')).toBe(expected);
            expect(io.shown).toEqual(['? Remove column customer.mail? Its data is lost. [Y/n] ']);
        }
    });

    test('a rename is refused by default and accepted with y', async () => {
        for (const [answer, expected] of [['', false], ['n', false], ['y', true], ['YES', true]] as const) {
            const io = terminal(answer);
            expect(await terminalQuestions(io).isRename('column customer.mail', 'customer.email')).toBe(expected);
            expect(io.shown).toEqual(['? Is this a rename of column customer.mail to customer.email? [y/N] ']);
        }
    });
});

// M6.1-AC-21
describe('Questions in a terminal: values', () => {
    test('a value is a MigQL expression; another answer is asked again with the message of the parser', async () => {
        const io = terminal("'BRONZE", "'BRONZE'");

        expect(await terminalQuestions(io).valueForRows('customer', LEVEL)).toBe("'BRONZE'");
        expect(io.shown).toEqual([
            '? Value for the rows of customer that exist, column loyalty_level varchar(10) (empty: decide later): ',
            '  Not a MigQL expression: Unexpected character "\'".',
            '? Value for the rows of customer that exist, column loyalty_level varchar(10) (empty: decide later): ',
        ]);
    });

    // M6.4-AC-10, M6.4-AC-13
    test('a value for a check that a test row does not pass: the question names the row, the check and its columns; an empty answer stops', async () => {
        const check = { name: 'ck_loan', expression: '(back > lent)' };
        const io = terminal('20 +', '20', '');
        const questions = terminalQuestions(io);

        expect(await questions.valueForCheck({ table: 'loan', fill: 'all' }, check, ['back', 'lent'], 'back')).toBe('20');
        expect(await questions.valueForCheck({ table: 'loan', fill: 'required' }, { name: 'ck_day', expression: '(day > 0)' }, ['day'], 'day')).toBeUndefined();
        expect(io.shown).toEqual([
            '? A test row of loan (fill: all) does not pass the check ck_loan: (back > lent). The check is about back, lent. Value for back in the test row (empty: stop): ',
            expect.stringMatching(/^ {2}Not a MigQL expression: /),
            '? A test row of loan (fill: all) does not pass the check ck_loan: (back > lent). The check is about back, lent. Value for back in the test row (empty: stop): ',
            '? A test row of loan (fill: required) does not pass the check ck_day: (day > 0). Value for day in the test row (empty: stop): ',
        ]);
    });

    test('a type that MigQL does not know is named as PostgreSQL names it', async () => {
        const io = terminal('1');
        await terminalQuestions(io).valueForRows('customer', column('small', 'smallint', undefined, { nullable: false }));

        expect(io.shown).toEqual(['? Value for the rows of customer that exist, column small smallint (empty: decide later): ']);
    });

    test('an empty answer leaves it open', async () => {
        expect(await terminalQuestions(terminal('  ')).valueForRows('customer', LEVEL)).toBeUndefined();
    });
});

// M6.1-AC-12
describe('Questions in a terminal: conversions', () => {
    const ask = (...answers: string[]) => terminalQuestions(terminal(...answers)).conversion('customer', 'mail', 'character varying(255)', 'integer');

    test('Enter confirms, an expression is the conversion, ? leaves it open', async () => {
        expect(await ask('')).toBe('');
        expect(await ask('length(mail)')).toBe('length(mail)');
        expect(await ask('?')).toBeUndefined();
        expect(await ask('length(', 'length(mail)')).toBe('length(mail)');
    });

    test('says what it asks', async () => {
        const io = terminal('');
        await terminalQuestions(io).conversion('customer', 'mail', 'character varying(255)', 'integer');

        expect(io.shown).toEqual(['? The type of customer.mail changes from character varying(255) to integer. ' +
            'Enter converts as PostgreSQL does, an expression is the conversion with using, ? decides later: ']);
    });
});

// M7.39-AC-07
describe('Questions in a terminal: the time zone of a time', () => {
    test('a name is the zone, without the blanks around it, and Enter leaves it open', async () => {
        const ask = (answer: string) => terminalQuestions(terminal(answer)).timeZone!('orders', 'placed_at');

        expect(await ask(' Europe/Berlin ')).toBe('Europe/Berlin');
        expect(await ask('')).toBeUndefined();
    });

    test('says what it asks', async () => {
        const io = terminal('UTC');
        await terminalQuestions(io).timeZone!('orders', 'placed_at');

        expect(io.shown).toEqual(['? In which time zone were the times of orders.placed_at written? A name such as Europe/Berlin or UTC (empty: decide later): ']);
    });
});

// M6.1-AC-23
describe('Without a terminal', () => {
    test('nothing is asked: a removal is accepted, everything else stays open', async () => {
        expect(await BATCH.confirmRemoval('table old_report')).toBeUndefined();
        expect(await BATCH.isRename('a', 'b')).toBeUndefined();
        expect(await BATCH.valueForRows('customer', LEVEL)).toBeUndefined();
        expect(await BATCH.conversion('customer', 'mail', 'a', 'b')).toBeUndefined();
    });
});
