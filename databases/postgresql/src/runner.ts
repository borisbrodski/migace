/**
 * The reference runner: it sends a migration script to a database, one statement at a time.
 * All logic of a migration is in the script. A runner in another language does the same and no more.
 * The contract is described in clients/contract/README.md, and its cases are data files there.
 */

/** Runs one statement and returns its rows. Notices of the server go to `onNotice`. */
export type Execute = (sql: string, onNotice: (message: string) => void) => Promise<Array<Record<string, unknown>>>;

export interface RunOptions {
    /** Names and values that the script reads as session settings `migace.<name>`, for example the schema. */
    parameters?: Record<string, string>;
    onNotice?: (message: string) => void;
    /** Called before every statement after the parameters, with the label of the statement. The proof inserts its test rows here. */
    beforeStatement?: (label: string | undefined) => Promise<void>;
    /** Called after the last statement, before the statements after "-- @migace finally", unless a statement failed. */
    afterStatements?: () => Promise<void>;
    /**
     * The fingerprint file next to the script: its text, and the file name of the script that was given. With it the
     * runner asks the database first and sends nothing to a database that has run this script. See `fingerprintFileOf`.
     */
    fingerprintFile?: { text: string, script: string };
    /** Sends the script also to a database that has run it. */
    always?: boolean;
    /**
     * Asked when the run comes to the line \`\if :migace_veto\`, whose statements take back what the run did before
     * them. A text refuses to go on and is the reason: the runner sends those statements and ends with an error that
     * carries the reason. Nothing agrees: they are not sent, and the run goes on. Without this option nobody is asked.
     */
    veto?: () => Promise<string | undefined>;
}

/** The script stopped at a statement that the database refused, or at a guard that gave no clear answer. */
export class ScriptFailed extends Error {
    /** The code of the database for the error, if the database gave one. */
    code?: string;
}

/** The text is no script that this runner can read. Nothing was sent. */
export class ScriptRefused extends Error { }

/** The format of a script that this runner reads: the statements end as psql needs it, and the control lines are those of psql. */
const SCRIPT_FORMAT = 3;
/** The variable of the line `\if :migace_veto`: a runner with a caller asks the caller in place of reading it. */
const VETO = 'migace_veto';

/** One line of a script that a runner acts on. `line` is its line in the script, or that of the first line of a statement. */
type Item =
    | { kind: 'statement' | 'gset', sql: string, label?: string, line: number }
    | { kind: 'set', name: string, value: string, line: number }
    | { kind: 'if' | 'elif', word: string, line: number }
    | { kind: 'else' | 'endif', line: number };

/** An `\if` that is open while a script runs. */
interface Branch {
    /** The statements of the branch that is read now are sent. */
    now: boolean;
    /** A branch of this `\if` was taken, or the `\if` stands inside a branch that is not: no later branch is. */
    taken: boolean;
    /** The caller refused to go on at this `\if`, with this reason. */
    refused?: string;
}

export async function runScript(script: string, execute: Execute, options: RunOptions = {}): Promise<void> {
    const { statements, finallyStatements, storedFingerprint } = readScript(script);
    const expected = options.fingerprintFile === undefined ? undefined : fingerprintOfFile(options.fingerprintFile.text, options.fingerprintFile.script);
    const parameters = Object.entries(options.parameters ?? {});
    const badName = parameters.find(([name]) => !/^\w+$/.test(name));
    if (badName) {
        throw new ScriptRefused(`The name of a parameter is made of letters, digits and underscores: "${badName[0]}".`);
    }
    const onNotice = options.onNotice ?? (() => undefined);
    const send = async (sql: string, label?: string) => {
        try {
            return await execute(sql, onNotice);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const failed = new ScriptFailed(label ? `${label}: ${message}` : message, { cause: error });
            failed.code = (error as { code?: unknown }).code === undefined ? undefined : String((error as { code?: unknown }).code);
            throw failed;
        }
    };
    let firstError: unknown;
    const variables = new Map<string, string>();
    /** The value of the word of an `\if`: a variable, written `:name`, or the word itself. A variable without a value is an error: psql would go on as if it were false. */
    const truth = (word: string, line: number): boolean => {
        const value = word.startsWith(':') ? variables.get(word.slice(1)) : word;
        if (value === undefined) {
            throw new ScriptFailed(`Line ${line}: \\if ${word} has no value.`);
        }
        const read = psqlBoolean(value);
        if (read === undefined) {
            throw new ScriptFailed(`Line ${line}: the word of this \\if is "${value}", which is neither true nor false.`);
        }
        return read;
    };
    /** Sends the items in order, as psql would, and asks the caller at the line of the veto. */
    const sendItems = async (items: Item[], afterAnError: boolean) => {
        const open: Branch[] = [];
        for (const item of items) {
            try {
                await sendItem(item, open, afterAnError);
            } catch (error) {
                if (!afterAnError) {
                    throw error;
                }
                firstError ??= error;
            }
        }
    };
    /** The hook of the caller is for the statements of the run itself, not for those that put the session back. */
    const sendItem = async (item: Item, open: Branch[], puttingBack: boolean) => {
        const sending = open.every(branch => branch.now);
        const top = open[open.length - 1];
        switch (item.kind) {
            case 'if': {
                if (!sending) {
                    open.push({ now: false, taken: true });
                    return;
                }
                const branch: Branch = { now: false, taken: false };
                open.push(branch);
                // The lines of the veto: without a caller the script's own value stands, and that is false.
                if (item.word === `:${VETO}` && options.veto !== undefined) {
                    branch.refused = await options.veto();
                    branch.now = branch.taken = branch.refused !== undefined;
                } else {
                    branch.now = branch.taken = truth(item.word, item.line);
                }
                return;
            }
            case 'elif': {
                const asked = !top.taken;
                top.now = false;
                top.now = asked && truth(item.word, item.line);
                top.taken ||= top.now;
                return;
            }
            case 'else':
                top.now = !top.taken;
                top.taken = true;
                return;
            case 'endif':
                open.pop();
                if (top.refused !== undefined) {
                    throw new ScriptFailed(top.refused);
                }
                return;
            case 'set':
                if (sending) {
                    variables.set(item.name, item.value);
                }
                return;
            case 'statement':
                if (sending) {
                    await (puttingBack ? undefined : options.beforeStatement?.(item.label));
                    await send(item.sql, item.label);
                }
                return;
            case 'gset':
                if (sending) {
                    await (puttingBack ? undefined : options.beforeStatement?.(item.label));
                    setVariables(await send(item.sql, item.label), item.line);
                }
        }
    };
    /** What `\gset` does: the one row of the answer becomes variables, one for each column. A column without a value takes the value of its variable away. */
    const setVariables = (rows: Array<Record<string, unknown>>, line: number) => {
        if (rows.length !== 1) {
            throw new ScriptFailed(`Line ${line}: the query before \\gset returned ${rows.length === 0 ? 'no row' : 'more than one row'}.`);
        }
        for (const [column, value] of Object.entries(rows[0])) {
            if (!/^\w+$/.test(column)) {
                throw new ScriptFailed(`Line ${line}: the column "${column}" of the query before \\gset is no name of a variable.`);
            }
            if (value === null || value === undefined) {
                variables.delete(column);
            } else {
                variables.set(column, String(value));
            }
        }
    };
    try {
        for (const [name, value] of parameters) {
            await send(`select set_config('migace.${name}', '${value.replace(/'/g, "''")}', false)`);
        }
        // The script cannot see which settings exist. It learns the names from this list and refuses one it does not know.
        if (parameters.length > 0) {
            await send(`select set_config('migace.parameters', '${parameters.map(([name]) => name).join(',')}', false)`);
        }
        // The first check: a database that holds the fingerprint of this script has run it, and gets no statement of it.
        // With decide_again a person wants the conditions of the parts that were left out asked once more: that is work for a script that has run.
        const asks = expected !== undefined && storedFingerprint !== undefined && options.always !== true && options.parameters?.replace_objects !== 'all'
            && options.parameters?.decide_again !== 'yes';
        if (asks && await stored(storedFingerprint, execute, onNotice) === expected) {
            // A database that is started at the script answers like one that is finished at it; only the second is up to date.
            onNotice(options.parameters?.phase === 'start'
                ? `The phase start of this script has run on this database: ${expected}. The phase finish is a run of its own.`
                : `The database is up to date: ${expected}.`);
            // The last statements of the script are sent all the same, for the parameters. They learn that nothing of the
            // script ran in this session, so that they take no run of somebody else for a session that this run left behind.
            await send("select set_config('migace.nothing_sent', 'yes', false)");
        } else {
            await sendItems(statements, false);
            await options.afterStatements?.();
        }
    } catch (error) {
        firstError = error;
    }
    await tellTheError(firstError, finallyStatements.length > 0, execute, onNotice);
    // The statements after "-- @migace finally" are sent in any case. An error among them never hides the first one.
    await sendItems(finallyStatements, true);
    if (firstError !== undefined) {
        throw firstError;
    }
}

/**
 * Before the statements behind `-- @migace finally`, the script learns what failed: the code of the database and its
 * message, without the label. A statement outside a transaction fails where the script can record nothing, and its
 * last statements record it then. An error that the runner made itself has no code and is not told. The statement may
 * fail too, as on a session that is lost: the statements behind it say what is left to say.
 */
async function tellTheError(error: unknown, hasLastStatements: boolean, execute: Execute, onNotice: (message: string) => void): Promise<void> {
    if (!(error instanceof ScriptFailed) || error.code === undefined || !hasLastStatements) {
        return;
    }
    const message = error.cause instanceof Error ? error.cause.message : error.message;
    const text = (value: string) => `'${value.replace(/'/g, "''")}'`;
    try {
        await execute(`select set_config('migace.error_code', ${text(error.code)}, false), set_config('migace.error_message', ${text(message)}, false)`, onNotice);
    } catch {
        // Nothing more can be told.
    }
}

/**
 * The fingerprint that the database holds, as the query of the script reads it. No row, several rows, no value, and
 * a query that the database refuses are all no fingerprint: then the script is sent, and it says what is wrong.
 */
async function stored(query: string, execute: Execute, onNotice: (message: string) => void): Promise<unknown> {
    try {
        const rows = await execute(query, onNotice);
        return rows.length === 1 ? Object.values(rows[0])[0] : undefined;
    } catch {
        return undefined;
    }
}

const FINGERPRINT_FILE_FORMAT = 3;

/**
 * The fingerprint of a fingerprint file. A file that cannot be read, that has another form, or that names another
 * script than the one given is refused: it does not belong to this script.
 */
function fingerprintOfFile(text: string, script: string): string {
    let file: { fingerprint?: unknown, script?: unknown, format?: unknown } | null;
    try {
        file = JSON.parse(text) as typeof file;
    } catch {
        file = null;
    }
    if (file === null || typeof file !== 'object') {
        throw new ScriptRefused('The fingerprint file next to the script cannot be read: it is no JSON object.');
    }
    if (file.format !== FINGERPRINT_FILE_FORMAT) {
        throw new ScriptRefused(`The fingerprint file next to the script has the format ${String(file.format)}. This runner reads the format ${FINGERPRINT_FILE_FORMAT}.`);
    }
    if (typeof file.fingerprint !== 'string' || !/^s\d+:[0-9a-f]{64}$/.test(file.fingerprint)) {
        throw new ScriptRefused('The fingerprint file next to the script has no fingerprint in the form s1:<64 digits>.');
    }
    if (file.script !== script) {
        throw new ScriptRefused(`The fingerprint file next to the script belongs to the script ${String(file.script)}, not to ${script}.`);
    }
    return file.fingerprint;
}

/** The statements of a script and its queries before `\gset`, in the order of the script, as a runner would send them if every `\if` held. */
export function statementsOfScript(script: string): Array<{ sql: string, label?: string, line: number }> {
    const { statements, finallyStatements } = readScript(script);
    return [...statements, ...finallyStatements].flatMap(item => (item.kind === 'statement' || item.kind === 'gset' ? [{ sql: item.sql, line: item.line, ...(item.label !== undefined ? { label: item.label } : {}) }] : []));
}

/**
 * A word as psql reads it for an `\if`, without regard to case: `true`, `false`, `yes`, `no` and every start of one of
 * them, `on`, `off` and `of`, `1` and `0`. Nothing for every other word; the letter `o` alone could be `on` or `off`.
 */
export function psqlBoolean(word: string): boolean | undefined {
    const lower = word.toLowerCase();
    if (lower === '') {
        return undefined;
    }
    if ('true'.startsWith(lower) || 'yes'.startsWith(lower) || lower === 'on' || lower === '1') {
        return true;
    }
    if ('false'.startsWith(lower) || 'no'.startsWith(lower) || lower === 'of' || lower === 'off' || lower === '0') {
        return false;
    }
    return undefined;
}

const INFORMATION = '-- @migace ';
const CONTROL_LINES = '\\if, \\elif, \\else, \\endif, \\gset and \\set';

/**
 * Reads the lines of a script. Nothing is sent before the whole script was read without a problem.
 *
 * Between two statements a line is empty, a line of psql, a line of information (`-- @migace …`), or the first line
 * of a statement. A statement ends with a line that holds `;` alone, a query that sets variables with `\gset` alone.
 */
function readScript(script: string): { statements: Item[], finallyStatements: Item[], storedFingerprint?: string } {
    const lines = script.replace(/\r\n/g, '\n').split('\n');
    const format = /^-- @migace script format=(\d+)$/.exec(lines[0] ?? '');
    if (!format) {
        throw new ScriptRefused('This is no migration script: its first line is not "-- @migace script format=…".');
    }
    if (Number(format[1]) !== SCRIPT_FORMAT) {
        throw new ScriptRefused(`This runner reads the script format ${SCRIPT_FORMAT}. The script has the format ${format[1]}.`);
    }
    const items: Item[] = [];
    /** The lines of the \if that are open, with whether each has had its \else. */
    const open: Array<{ line: number, hadElse: boolean }> = [];
    let finallyAt: number | undefined;
    let storedFingerprint: string | undefined;
    let label: string | undefined;
    let statement: { line: number, lines: string[] } | undefined;
    const end = (kind: 'statement' | 'gset') => {
        if (statement) {
            items.push({ kind, sql: statement.lines.join('\n').trim(), line: kind === 'gset' ? statement.line + statement.lines.length : statement.line, ...(label !== undefined ? { label } : {}) });
        }
        statement = undefined;
        label = undefined;
    };
    const control = (line: string, lineNumber: number) => {
        const [command, ...words] = line.trim().split(/\s+/);
        const top = open[open.length - 1];
        if (command === '\\if' || command === '\\elif') {
            if (words.length !== 1) {
                throw new ScriptRefused(`Line ${lineNumber}: ${command} takes one word.`);
            }
            if (command === '\\if') {
                open.push({ line: lineNumber, hadElse: false });
            } else if (top === undefined || top.hadElse) {
                throw new ScriptRefused(`Line ${lineNumber}: \\elif without an \\if, or behind its \\else.`);
            }
            items.push({ kind: command === '\\if' ? 'if' : 'elif', word: words[0], line: lineNumber });
        } else if (command === '\\else' && words.length === 0) {
            if (top === undefined || top.hadElse) {
                throw new ScriptRefused(`Line ${lineNumber}: \\else without an \\if, or a second one.`);
            }
            top.hadElse = true;
            items.push({ kind: 'else', line: lineNumber });
        } else if (command === '\\endif' && words.length === 0) {
            if (open.pop() === undefined) {
                throw new ScriptRefused(`Line ${lineNumber}: \\endif without an \\if.`);
            }
            items.push({ kind: 'endif', line: lineNumber });
        } else if (command === '\\set') {
            if (words.length !== 2 || !/^\w+$/.test(words[0])) {
                throw new ScriptRefused(`Line ${lineNumber}: \\set takes a name and a value.`);
            }
            items.push({ kind: 'set', name: words[0], value: words[1], line: lineNumber });
        } else if (command === '\\gset') {
            throw new ScriptRefused(`Line ${lineNumber}: \\gset without a query before it.`);
        } else {
            throw new ScriptRefused(`Line ${lineNumber}: "${command}" is no line that a runner reads. A script has ${CONTROL_LINES}.`);
        }
    };
    const information = (line: string, lineNumber: number) => {
        const [, word, rest] = /^(\S+)\s*(.*)$/.exec(line.slice(INFORMATION.length)) ?? [];
        const labelled = /^label="([^"]*)"$/.exec(line.slice(INFORMATION.length));
        if (labelled) {
            label = labelled[1];
        } else if (word === 'finally' && rest === '') {
            if (finallyAt !== undefined) {
                throw new ScriptRefused(`Line ${lineNumber}: a second "-- @migace finally". A script has it at most once.`);
            }
            if (open.length > 0) {
                throw new ScriptRefused(`Line ${lineNumber}: "-- @migace finally" inside the \\if of line ${open[open.length - 1].line}.`);
            }
            finallyAt = items.length;
        } else if (word === 'stored-fingerprint' && rest !== '') {
            if (storedFingerprint !== undefined) {
                throw new ScriptRefused(`Line ${lineNumber}: a second "-- @migace stored-fingerprint". A script has it at most once.`);
            }
            storedFingerprint = rest;
        } else {
            throw new ScriptRefused(`Line ${lineNumber}: unknown line "-- @migace ${word ?? ''}".`);
        }
    };
    lines.slice(1).forEach((line, index) => {
        const lineNumber = index + 2;
        if (statement) {
            if (line === ';' || line === '\\gset') {
                end(line === ';' ? 'statement' : 'gset');
            } else if (line.startsWith('\\')) {
                throw new ScriptRefused(`Line ${lineNumber}: "${line.trim().split(/\s+/)[0]}" inside the statement of line ${statement.line}. A line of a statement never starts with a backslash, and a statement ends with ";" or "\\gset" alone in a line.`);
            } else {
                statement.lines.push(line);
            }
        } else if (line.startsWith('\\')) {
            control(line, lineNumber);
        } else if (line.startsWith(INFORMATION)) {
            information(line, lineNumber);
        } else if (line.trim().length > 0) {
            statement = { line: lineNumber, lines: [line] };
        }
    });
    if (statement) {
        throw new ScriptRefused(`Line ${(statement as { line: number }).line}: this statement has no end, a line that holds ";" alone.`);
    }
    if (open.length > 0) {
        throw new ScriptRefused(`Line ${open[open.length - 1].line}: this \\if has no \\endif.`);
    }
    return { statements: items.slice(0, finallyAt), finallyStatements: finallyAt === undefined ? [] : items.slice(finallyAt), ...(storedFingerprint !== undefined ? { storedFingerprint } : {}) };
}
