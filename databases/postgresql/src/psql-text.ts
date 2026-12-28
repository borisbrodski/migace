/**
 * The migration script is a file that psql runs, and that a runner reads line by line (clients/contract/README.md).
 * Both must take every statement of it for exactly one statement. psql reads a statement to the first `;` outside a
 * text, a name, a comment and a pair of parentheses, takes a backslash outside them for one of its own commands, and
 * puts the value of a variable in the place of `:name`. A runner ends a statement at a line that holds `;` alone and
 * takes a line that starts with a backslash for a line of psql.
 */

/** The variables that psql sets itself. A statement of the script must not name one as `:NAME`: psql would put its value there. */
const VARIABLES_OF_PSQL = new Set([
    'AUTOCOMMIT', 'COMP_KEYWORD_CASE', 'DBNAME', 'ECHO', 'ECHO_HIDDEN', 'ENCODING', 'ERROR', 'FETCH_COUNT', 'HIDE_TABLEAM', 'HIDE_TOAST_COMPRESSION',
    'HISTCONTROL', 'HISTFILE', 'HISTSIZE', 'HOST', 'IGNOREEOF', 'LASTOID', 'LAST_ERROR_MESSAGE', 'LAST_ERROR_SQLSTATE', 'ON_ERROR_ROLLBACK', 'ON_ERROR_STOP',
    'PORT', 'PROMPT1', 'PROMPT2', 'PROMPT3', 'QUIET', 'ROW_COUNT', 'SERVER_VERSION_NAME', 'SERVER_VERSION_NUM', 'SHELL_ERROR', 'SHELL_EXIT_CODE',
    'SHOW_ALL_RESULTS', 'SHOW_CONTEXT', 'SINGLELINE', 'SINGLESTEP', 'SQLSTATE', 'USER', 'VERBOSITY', 'VERSION', 'VERSION_NAME', 'VERSION_NUM',
]);
/** The start of the names of the variables that the script sets with `\gset` and `\set`. */
const VARIABLES_OF_THE_SCRIPT = 'migace_';

const WORD = /[A-Za-z0-9_\u0080-\uffff]/;
const START_OF_A_TAG = /[A-Za-z_\u0080-\uffff]/;

/** Whether a line of a statement would be read as a line of the script itself, and why. */
function lineOfTheScript(line: string): string | undefined {
    const text = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (text === ';') {
        return 'a line holds ";" alone, which ends a statement of the script';
    }
    return text.startsWith('\\') ? 'a line starts with a backslash, which is a line of psql in the script' : undefined;
}

/**
 * Why psql or a runner would not read the text as exactly one statement, or nothing when both do. The rules are those
 * of psql with `standard_conforming_strings` on, which the script sets first.
 */
export function psqlProblem(sql: string): string | undefined {
    const ofTheScript = sql.split('\n').map(lineOfTheScript).find(problem => problem !== undefined);
    if (ofTheScript) {
        return ofTheScript;
    }
    let depth = 0;
    let anything = false;
    let at = 0;
    /** Moves behind a text that `quote` ends and in which the quote is doubled; with `escapes`, a backslash takes the next character with it. */
    const quoted = (quote: string, escapes: boolean): boolean => {
        at++;
        while (at < sql.length) {
            if (escapes && sql[at] === '\\') {
                at += 2;
            } else if (sql[at] !== quote) {
                at++;
            } else if (sql[at + 1] === quote) {
                at += 2;
            } else {
                at++;
                return true;
            }
        }
        return false;
    };
    while (at < sql.length) {
        const char = sql[at];
        const next = sql[at + 1];
        if (/\s/.test(char)) {
            at++;
            continue;
        }
        if (char === '-' && next === '-') {
            const end = sql.indexOf('\n', at);
            at = end < 0 ? sql.length : end;
            continue;
        }
        if (char === '/' && next === '*') {
            let open = 1;
            at += 2;
            while (at < sql.length && open > 0) {
                if (sql.startsWith('/*', at)) {
                    open++;
                    at += 2;
                } else if (sql.startsWith('*/', at)) {
                    open--;
                    at += 2;
                } else {
                    at++;
                }
            }
            if (open > 0) {
                return 'a comment is not closed';
            }
            continue;
        }
        anything = true;
        if (char === "'") {
            if (!quoted("'", false)) {
                return 'a text in single quotes is not closed';
            }
        } else if ((char === 'e' || char === 'E') && next === "'") {
            // Only a letter e that starts a word comes here, and only a dollar that starts one comes to the next branch: a word is read as a whole, further down.
            at++;
            if (!quoted("'", true)) {
                return 'a text in single quotes is not closed';
            }
        } else if (char === '"') {
            if (!quoted('"', false)) {
                return 'a name in double quotes is not closed';
            }
        } else if (char === '$' && /^\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/.test(sql.slice(at, at + 200))) {
            const tag = /^\$[^$]*\$/.exec(sql.slice(at))?.[0] as string;
            const end = sql.indexOf(tag, at + tag.length);
            if (end < 0) {
                return 'a text in dollar quotes is not closed';
            }
            at = end + tag.length;
        } else if (char === '(') {
            depth++;
            at++;
        } else if (char === ')') {
            depth = Math.max(0, depth - 1);
            at++;
        } else if (char === ';' && depth === 0) {
            return 'a ";" outside a text ends a statement in psql: the text holds more than one statement';
        } else if (char === '\\') {
            return 'a backslash outside a text starts a command of psql';
        } else if (char === ':' && next !== ':' && sql[at - 1] !== ':') {
            const variable = /^:(?:'([^']+)'|"([^"]+)"|([A-Za-z0-9_\u0080-\uffff]+))/.exec(sql.slice(at, at + 200));
            const name = variable?.[1] ?? variable?.[2] ?? variable?.[3];
            if (variable && name !== undefined && (VARIABLES_OF_PSQL.has(name) || name.startsWith(VARIABLES_OF_THE_SCRIPT))) {
                return `psql would put the value of its variable ${name} in the place of "${variable[0]}"`;
            }
            at++;
        } else if (START_OF_A_TAG.test(char)) {
            // A whole word at once: a letter e inside it starts no text with escapes, and a dollar inside it no dollar quote.
            while (at < sql.length && (WORD.test(sql[at]) || sql[at] === '$')) {
                at++;
            }
        } else {
            at++;
        }
    }
    return anything ? undefined : 'the statement is empty';
}

/**
 * A text as a literal of the script. A quote inside it is doubled, so no text of a snippet can end the literal. A
 * text with a line that the script would read as its own, one that holds `;` alone or starts with a backslash, is
 * written on one line, with escapes: it says the same, and psql reads it the same.
 */
export function psqlLiteral(value: string | undefined): string {
    if (value === undefined) {
        return 'null';
    }
    const doubled = value.replace(/'/g, "''");
    if (!value.split('\n').slice(1).some(line => lineOfTheScript(line) !== undefined)) {
        return `'${doubled}'`;
    }
    return `E'${doubled.replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}'`;
}
