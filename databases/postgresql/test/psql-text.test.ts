import { describe, expect, test } from 'vitest';
import { psqlLiteral, psqlProblem } from '../src/psql-text.js';

// M7.21-AC-02, M7.21-AC-05
describe('A statement of the script, as psql and a runner read it', () => {
    test.each([
        ['select 1'],
        ["select 'a;b', $$;$$, $tag$ ; $$ ; $tag$"],
        ['do $migace$\nbegin\n    perform 1; perform 2;\nend\n$migace$'],
        ['select 1 -- a comment; with a semicolon'],
        ['select /* a ; /* nested ; */ still ; */ 1'],
        ['create rule r as on insert to t do also (insert into r values (1); insert into r values (2))'],
        ['select "a;b" from t'],
        ["select E'it\\'s; one text'"],
        ["select 'a path C:\\', 'next;'"],
        ['select a::text, f(x := 1), tags[1:2], tags[lower:upper] from t'],
        ['select a$b$c, $1 from t'],
        ["select U&'d\\0061t\\+000061;'"],
        ['create index concurrently ix on orders (customer_id) where status = \'a\\b\''],
    ])('%s is one statement', sql => {
        expect(psqlProblem(sql)).toBeUndefined();
    });

    test.each([
        ['select 1; select 2', 'a ";" outside a text ends a statement in psql: the text holds more than one statement'],
        ['select 1;', 'a ";" outside a text ends a statement in psql: the text holds more than one statement'],
        ['select 1 \\gexec', 'a backslash outside a text starts a command of psql'],
        ['select tags[1:PORT] from t', 'psql would put the value of its variable PORT in the place of ":PORT"'],
        ["select :'USER'", 'psql would put the value of its variable USER in the place of ":\'USER\'"'],
        ['select :"DBNAME"', 'psql would put the value of its variable DBNAME in the place of ":"DBNAME""'],
        ['select :migace_guard', 'psql would put the value of its variable migace_guard in the place of ":migace_guard"'],
        ["select 'open", 'a text in single quotes is not closed'],
        ['select "open', 'a name in double quotes is not closed'],
        ['select $a$ open $b$', 'a text in dollar quotes is not closed'],
        ['select /* open /* inner */', 'a comment is not closed'],
        ["select E'open\\'", 'a text in single quotes is not closed'],
        ["select 'first\n;\nlast'", 'a line holds ";" alone, which ends a statement of the script'],
        ["select 'first\n\\gset\nlast'", 'a line starts with a backslash, which is a line of psql in the script'],
        ["select 'first\n\\if x\nlast'", 'a line starts with a backslash, which is a line of psql in the script'],
        ["select 'first\r\n;\r\nlast'", 'a line holds ";" alone, which ends a statement of the script'],
        ['', 'the statement is empty'],
        ['  \n-- only a comment\n', 'the statement is empty'],
    ])('%s is refused: %s', (sql, problem) => {
        expect(psqlProblem(sql)).toBe(problem);
    });

    test('a variable of psql is found only where psql would look for one', () => {
        expect(psqlProblem("select ':PORT', $$ :PORT $$, \":PORT\" -- :PORT\nfrom t /* :PORT */")).toBeUndefined();
        expect(psqlProblem('select a::PORT, tags[1:port], tags[1:Port] from t')).toBeUndefined();
        expect(psqlProblem('select tags[1 :ROW_COUNT] from t')).toContain('ROW_COUNT');
    });

    test('a letter before a quote makes a text with escapes only where a word starts with it', () => {
        expect(psqlProblem("select E'a\\';'")).toBeUndefined();
        expect(psqlProblem("select e'a\\';'")).toBeUndefined();
        // "typE" is a name, and the text behind it is an ordinary one, which ends at its second quote: the ";" stands outside.
        expect(psqlProblem("select typE'a\\';'")).toBe('a ";" outside a text ends a statement in psql: the text holds more than one statement');
    });
});

describe('A text of a part as a literal of the script', () => {
    test('is in single quotes, with every quote doubled, and nothing for no text', () => {
        expect(psqlLiteral("it's")).toBe("'it''s'");
        expect(psqlLiteral('two\nlines; with \\ a backslash')).toBe("'two\nlines; with \\ a backslash'");
        expect(psqlLiteral(undefined)).toBe('null');
    });

    test('a text with a line that the script reads as its own is written with escapes, on one line', () => {
        expect(psqlLiteral("first\n\\if 'x'\n;\nlast")).toBe("E'first\\n\\\\if ''x''\\n;\\nlast'");
        expect(psqlLiteral('a\r\n;\r\nb')).toBe("E'a\\r\\n;\\r\\nb'");
        expect(psqlLiteral('a\n\\')).toBe("E'a\\n\\\\'");
        expect(psqlLiteral('a\n;')).toBe("E'a\\n;'");
    });

    test('a first line cannot be taken for a line of the script, because the quote stands before it', () => {
        expect(psqlLiteral('\\if x')).toBe("'\\if x'");
        expect(psqlLiteral(';\nb')).toBe("';\nb'");
    });

    test.each([["first\n\\if 'x'\n;\nlast"], ['a\n;'], ["it's"], ['a\\b\n\\c'], ['tab\there\n;\n']])('what a literal says is one statement for psql: %j', text => {
        expect(psqlProblem(`select ${psqlLiteral(text)}`)).toBeUndefined();
    });
});
