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
     * Asked when the run comes to a statement with the attribute \`veto\`, which takes back what the run did before it.
     * A text refuses to go on and is the reason: the runner sends that statement and ends with an error that carries
     * the reason. Nothing agrees: the statement is not sent, and the run goes on. Without this option nobody is asked.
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

/** The formats of a script that this runner reads. A script with phases has the format 2: it has a statement with the attribute \`veto\`. */
const SCRIPT_FORMATS = [1, 2];
/** A marker line. The line with the fingerprint of the script is none: a runner does not read it. */
const MARKER = /^-- @migace (?!fingerprint )(\S+)(.*)$/;

interface Statement {
    sql: string;
    /** A query that says whether the statement runs. */
    guard?: string;
    /** Says what the statement belongs to, for the message of an error. */
    label?: string;
    /** The line of the marker in the script. */
    line: number;
    /** The statement takes back what the run did before it. It is sent only when the caller refuses to go on. */
    veto?: boolean;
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
    const sendStatement = async (statement: Statement) => {
        if (statement.veto) {
            await askTheCaller(statement);
        } else if (statement.guard === undefined || guardSays(await send(statement.guard, statement.label), statement)) {
            await send(statement.sql, statement.label);
        }
    };
    /** A statement that takes back: without a caller to ask, neither it nor its guard is sent. A caller is asked when the guard says that the run is at the point. */
    const askTheCaller = async (statement: Statement) => {
        if (options.veto === undefined || (statement.guard !== undefined && !guardSays(await send(statement.guard, statement.label), statement))) {
            return;
        }
        const reason = await options.veto();
        if (reason !== undefined) {
            await send(statement.sql, statement.label);
            throw new ScriptFailed(reason);
        }
    };
    let firstError: unknown;
    try {
        for (const [name, value] of parameters) {
            await send(`select set_config('migace.${name}', '${value.replace(/'/g, "''")}', false)`);
        }
        // The script cannot see which settings exist. It learns the names from this list and refuses one it does not know.
        if (parameters.length > 0) {
            await send(`select set_config('migace.parameters', '${parameters.map(([name]) => name).join(',')}', false)`);
        }
        // The first check: a database that holds the fingerprint of this script has run it, and gets no statement of it.
        const asks = expected !== undefined && storedFingerprint !== undefined && options.always !== true && options.parameters?.replace_objects !== 'all';
        if (asks && await stored(storedFingerprint, execute, onNotice) === expected) {
            // A database that is started at the script answers like one that is finished at it; only the second is up to date.
            onNotice(options.parameters?.phase === 'start'
                ? `The phase start of this script has run on this database: ${expected}. The phase finish is a run of its own.`
                : `The database is up to date: ${expected}.`);
        } else {
            for (const statement of statements) {
                await options.beforeStatement?.(statement.label);
                await sendStatement(statement);
            }
            await options.afterStatements?.();
        }
    } catch (error) {
        firstError = error;
    }
    // The statements after "-- @migace finally" are sent in any case. An error among them never hides the first one.
    for (const statement of finallyStatements) {
        try {
            await sendStatement(statement);
        } catch (error) {
            firstError ??= error;
        }
    }
    if (firstError !== undefined) {
        throw firstError;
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

/** A guard answers with one row that holds true or false. Any other answer is an error: the runner does not guess. */
function guardSays(rows: Array<Record<string, unknown>>, statement: Statement): boolean {
    const value = rows.length === 1 ? Object.values(rows[0])[0] : undefined;
    if (value === true || value === false) {
        return value;
    }
    const answer = rows.length === 0 ? 'no row' : rows.length > 1 ? 'more than one row' : 'a row without true or false';
    throw new ScriptFailed(`The guard before the statement at line ${statement.line} returned ${answer}.`);
}

const guardWithoutStatement = (line: number) => new ScriptRefused(`Line ${line}: this guard is not followed by a statement.`);

/** Reads the statements of a script. Nothing is sent before the whole script was read without a problem. */
function readScript(script: string): { statements: Statement[], finallyStatements: Statement[], storedFingerprint?: string } {
    const lines = script.replace(/\r\n/g, '\n').split('\n');
    const format = /^-- @migace script format=(\d+)$/.exec(lines[0] ?? '');
    if (!format) {
        throw new ScriptRefused('This is no migration script: its first line is not "-- @migace script format=…".');
    }
    if (!SCRIPT_FORMATS.includes(Number(format[1]))) {
        throw new ScriptRefused(`This runner reads the script formats ${SCRIPT_FORMATS.join(' and ')}. The script has the format ${format[1]}.`);
    }
    const statements: Statement[] = [];
    let finallyAt: number | undefined;
    let current: { kind: 'statement' | 'guard' | 'stored-fingerprint', label?: string, veto: boolean, line: number, lines: string[] } | undefined;
    let guard: string | undefined;
    let storedFingerprint: string | undefined;
    const close = () => {
        const sql = current?.lines.join('\n').trim() ?? '';
        if (current?.kind === 'guard') {
            guard = sql;
        } else if (current?.kind === 'stored-fingerprint') {
            storedFingerprint = sql;
        } else if (current) {
            statements.push({ sql, line: current.line, ...(guard !== undefined ? { guard } : {}), ...(current.label ? { label: current.label } : {}), ...(current.veto ? { veto: true } : {}) });
            guard = undefined;
        }
    };
    lines.slice(1).forEach((line, index) => {
        const lineNumber = index + 2;
        const marker = MARKER.exec(line);
        if (!marker) {
            if (current) {
                current.lines.push(line);
            } else if (line.trim().length > 0) {
                throw new ScriptRefused(`Line ${lineNumber}: text outside a statement.`);
            }
            return;
        }
        const kind = marker[1];
        if (kind !== 'statement' && kind !== 'guard' && kind !== 'finally' && kind !== 'stored-fingerprint') {
            throw new ScriptRefused(`Line ${lineNumber}: unknown marker "${kind}".`);
        }
        if (current?.kind === 'guard' && kind !== 'statement') {
            throw guardWithoutStatement(current.line);
        }
        close();
        if (kind === 'stored-fingerprint' && storedFingerprint !== undefined) {
            throw new ScriptRefused(`Line ${lineNumber}: a second "-- @migace stored-fingerprint". A script has it at most once.`);
        }
        if (kind === 'finally') {
            if (finallyAt !== undefined) {
                throw new ScriptRefused(`Line ${lineNumber}: a second "-- @migace finally". A script has it at most once.`);
            }
            finallyAt = statements.length;
            current = undefined;
            return;
        }
        current = { kind, label: /label="([^"]*)"/.exec(marker[2])?.[1], veto: kind === 'statement' && /(^|\s)veto(\s|$)/.test(marker[2].replace(/label="[^"]*"/, '')), line: lineNumber, lines: [] };
    });
    if (current?.kind === 'guard') {
        throw guardWithoutStatement(current.line);
    }
    close();
    return { statements: statements.slice(0, finallyAt), finallyStatements: finallyAt === undefined ? [] : statements.slice(finallyAt), ...(storedFingerprint !== undefined ? { storedFingerprint } : {}) };
}
