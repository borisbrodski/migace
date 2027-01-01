import { readText } from '@openbrod/migace-core';
import { nameOfToday } from './time-zone-names.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node as YamlNode } from 'yaml';
import type { Environment } from './environment.js';
import { UsageError } from './errors.js';

/**
 * The settings of a command and where each comes from. A project setting says what is proven and is read from
 * `migace.yaml` only. A machine setting says how the tool works on this computer; the first source that has it wins:
 * an option, a variable `MIGACE_…`, `migace.local.yaml`, `migace.yaml`, the user file, the default.
 */

export type Kind = 'project' | 'machine';

export interface Definition {
    name: string;
    kind: Kind;
    default: unknown;
    /** The value as the command uses it, or a message that says what the setting takes. */
    check(value: unknown): unknown;
    /** The value as `mig config` shows it. */
    show?(value: unknown): string;
    /** A secret is never written in the project file, which is committed. */
    secret?: true;
    /** What the setting is for: one or two sentences, which an editor shows. */
    doc: string;
    /** The JSON Schema of a value in a file: it takes what `check` takes. */
    schema: Record<string, unknown>;
}

export interface Setting {
    name: string;
    kind: Kind;
    value: unknown;
    /** `default`, `option`, the name of a variable, or a file as `mig config` shows it. */
    source: string;
    /** Where the value was written: `migace.yaml:3`. Nothing for a default, an option or a variable. */
    at?: string;
}

/** A value that does not fit: the check names what the setting takes. */
class WrongValue extends Error { }

const OLDEST_SUPPORTED = 15;

const folder = (name: string, doc: string): Definition => ({
    name, kind: 'project', default: name,
    doc: `${doc} A folder, relative to the project folder.`,
    schema: { type: 'string', pattern: '\\S' },
    check: value => {
        if (typeof value !== 'string' || value.trim() === '') {
            throw new WrongValue(`${name} takes a folder, relative to the project folder.`);
        }
        return value.replace(/[\\/]+$/, '');
    },
    show: value => `${String(value)}/`,
});

/** The setting that says how the native SQL of a project reads a backslash in an ordinary text: `on` or `off`. */
export const NATIVE_STRINGS = 'postgresql.native-sql.standard-conforming-strings';

/** The setting that names the time zone of a run. */
export const TIME_ZONE = 'postgresql.time-zone';

export const DEFINITIONS: Definition[] = [
    {
        // The name of the setup: every workload of a cluster that uses the schema carries it as the value of a label.
        name: 'name', kind: 'project', default: undefined,
        doc: 'The name of the setup. In a cluster, every workload that uses the schema carries it as the value of the label migace.openbrod.org/setup.',
        schema: { type: 'string', pattern: '^[A-Za-z0-9]([A-Za-z0-9_.-]{0,61}[A-Za-z0-9])?$' },
        check: value => {
            if (typeof value !== 'string' || !/^[A-Za-z0-9]([A-Za-z0-9_.-]{0,61}[A-Za-z0-9])?$/.test(value)) {
                throw new WrongValue('name takes the name of the setup, such as bookshop: at most 63 letters, digits, "-", "_" and ".", with a letter or a digit at both ends.');
            }
            return value;
        },
        show: value => (value === undefined ? 'none' : String(value)),
    },
    {
        name: 'dialects', kind: 'project', default: ['postgresql'],
        doc: 'The databases of the project. This version knows postgresql.',
        schema: { type: 'array', items: { const: 'postgresql' } },
        check: value => {
            if (!Array.isArray(value)) {
                throw new WrongValue('dialects takes a list: dialects: [postgresql].');
            }
            const other = value.find(each => each !== 'postgresql');
            if (other !== undefined) {
                throw new WrongValue(`dialects lists the databases of the project; this version knows postgresql only, not ${String(other)}.`);
            }
            return value;
        },
        show: value => (value as string[]).join(', '),
    },
    {
        name: 'postgresql.version', kind: 'project', default: undefined,
        doc: 'The lowest major version of PostgreSQL in production. Default: the version in which MIG-Ace proves.',
        schema: { type: 'integer', minimum: OLDEST_SUPPORTED },
        check: value => {
            if (typeof value !== 'number' || !Number.isInteger(value)) {
                throw new WrongValue('postgresql.version takes a whole number, the major version of PostgreSQL in production, such as 16.');
            }
            if (value < OLDEST_SUPPORTED) {
                throw new WrongValue(`postgresql.version is ${value}; MIG-Ace supports PostgreSQL ${OLDEST_SUPPORTED} and newer.`);
            }
            return value;
        },
    },
    {
        name: 'postgresql.schema', kind: 'project', default: 'public',
        doc: 'The schema of the database in which the migrations work.',
        schema: { type: 'string', minLength: 1 },
        check: value => {
            if (typeof value !== 'string' || value === '') {
                throw new WrongValue('postgresql.schema takes a name.');
            }
            return value;
        },
    },
    {
        // How the native SQL of the project reads a backslash in an ordinary text. Everything else of a run reads the standard way.
        name: NATIVE_STRINGS, kind: 'project', default: 'on',
        doc: 'How the native SQL of the snippets reads a backslash in an ordinary text: on is the standard of SQL, off the way of PostgreSQL before 9.1, where a backslash is an escape. '
            + 'It is the setting standard_conforming_strings of PostgreSQL, for native parts alone.',
        schema: { enum: ['on', 'off', true, false] },
        check: value => {
            if (value !== 'on' && value !== 'off' && typeof value !== 'boolean') {
                throw new WrongValue(`${NATIVE_STRINGS} takes on or off.`);
            }
            return value === true ? 'on' : value === false ? 'off' : value;
        },
    },
    {
        // The zone with which a run converts a time without a zone. Not the zone of whoever sends the script.
        name: TIME_ZONE, kind: 'project', default: 'UTC',
        doc: 'The time zone that a run sets for its session, such as Europe/Berlin. PostgreSQL converts a time without a zone with the zone of the session; '
            + 'with a zone of its own, a run gives the same result whoever sends the script.',
        schema: { type: 'string', pattern: '^[A-Za-z0-9_+/-]+$' },
        check: value => {
            if (typeof value !== 'string' || !/^[A-Za-z0-9_+/-]+$/.test(value)) {
                throw new WrongValue(`${TIME_ZONE} takes the name of a time zone, such as UTC or Europe/Berlin.`);
            }
            // The database of the proof knows every second name of a zone, and many servers do not: such a project would be proven and fail at its first run.
            const today = nameOfToday(value);
            if (today !== undefined) {
                throw new WrongValue(`${TIME_ZONE} takes the name that a time zone has today: ${value} is a second name of ${today}, and many servers do not have such names. Write ${today}.`);
            }
            return value;
        },
    },
    folder('schema', 'The desired schema: the files that say how the database is to be.'),
    folder('migrations', 'The snippets.'),
    folder('baselines', 'The baselines: the dumps of released states from which upgrades are proven.'),
    folder('releases', 'The release files.'),
    folder('archive', 'The archived snippets.'),
    {
        name: 'ledger.prefix', kind: 'project', default: 'mig_',
        doc: 'The start of the names of the tables of the ledger: small letters, digits and _, and no digit first.',
        schema: { type: 'string', pattern: '^[a-z_][a-z0-9_]*$' },
        check: value => {
            // The script names the tables of the ledger without quotes: the database keeps them in small letters.
            if (typeof value !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(value)) {
                throw new WrongValue('ledger.prefix takes the start of a name: small letters, digits and _, and no digit first.');
            }
            return value;
        },
    },
    {
        // Upgrades while older instances of the application run: the phases of a part and of a run.
        name: 'ha.enabled', kind: 'project', default: false,
        doc: 'Whether an upgrade runs while older instances of the application run: in the phases start and finish.',
        schema: { type: 'boolean' },
        check: value => {
            if (typeof value !== 'boolean') {
                throw new WrongValue('ha.enabled takes true or false.');
            }
            return value;
        },
    },
    {
        // The oldest release from which a rolling upgrade is proven. mig ha-baseline moves it.
        name: 'ha.baseline', kind: 'project', default: undefined,
        doc: 'The oldest release from which a rolling upgrade is proven, as a text: "1.10". mig ha-baseline sets it.',
        schema: { type: 'string' },
        check: value => {
            if (typeof value === 'number') {
                // YAML reads 1.10 as the number 1.1: the release that was meant is lost.
                throw new WrongValue('ha.baseline takes the name of a release as a text. Write a release that looks like a number in quotes: "1.10". mig ha-baseline <release> sets it.');
            }
            if (typeof value !== 'string') {
                throw new WrongValue('ha.baseline takes the name of a release, such as 1.2.0. mig ha-baseline <release> sets it.');
            }
            return value;
        },
        show: value => (value === undefined ? 'none' : String(value)),
    },
    {
        // More releases than this between the HA baseline and the newest one are a warning: each is a walk of the proof.
        name: 'ha.max-releases', kind: 'project', default: 7,
        doc: 'More releases than this between the HA baseline and the newest release are a warning: each is a walk of the proof.',
        schema: { type: 'integer', minimum: 1 },
        check: value => {
            if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
                throw new WrongValue('ha.max-releases takes a whole number above 0.');
            }
            return value;
        },
    },
    {
        name: 'ha.triggers.track', kind: 'project', default: true,
        doc: 'With ha.enabled, whether MIG-Ace looks at every trigger of schema/.',
        schema: { type: 'boolean' },
        check: value => {
            if (typeof value !== 'boolean') {
                throw new WrongValue('ha.triggers.track takes true or false.');
            }
            return value;
        },
    },
    {
        // The triggers that the project has looked at and accepts in a rolling upgrade.
        name: 'ha.triggers.allowed', kind: 'project', default: [],
        doc: 'The names of the triggers that the project has looked at and accepts in a rolling upgrade.',
        schema: { type: 'array', items: { type: 'string' } },
        check: value => {
            if (!Array.isArray(value) || value.some(each => typeof each !== 'string')) {
                throw new WrongValue('ha.triggers.allowed takes a list of names of triggers: ha.triggers.allowed: [audit_book].');
            }
            return value;
        },
        show: value => ((value as string[]).length === 0 ? 'none' : (value as string[]).join(', ')),
    },
    {
        name: 'ha.triggers.unknown', kind: 'project', default: 'warning',
        doc: 'How a trigger that is not on the list is reported.',
        schema: { enum: ['ignore', 'warning', 'error'] },
        check: value => {
            if (value !== 'ignore' && value !== 'warning' && value !== 'error') {
                throw new WrongValue('ha.triggers.unknown takes ignore, warning or error.');
            }
            return value;
        },
    },
    {
        name: 'color', kind: 'machine', default: 'auto',
        doc: 'Colours in the output. auto: on a terminal without NO_COLOR.',
        schema: { enum: ['auto', 'always', 'never'] },
        check: value => {
            if (value !== 'auto' && value !== 'always' && value !== 'never') {
                throw new WrongValue('color takes auto, always or never.');
            }
            return value;
        },
    },
    {
        name: 'llm.endpoint', kind: 'machine', default: undefined,
        doc: 'The address of the LLM that names and groups generated snippets and writes realistic test rows, such as http://localhost:8080/v1. Only the schema is sent to it, never a row.',
        schema: { type: 'string', pattern: '^(https?://\\S+|file:\\S+)$' },
        check: value => {
            if (typeof value !== 'string' || !/^(https?:\/\/\S+|file:\S+)$/.test(value)) {
                throw new WrongValue('llm.endpoint takes the address of a server, such as http://localhost:8080/v1, or file: and a file of answers.');
            }
            return value;
        },
        show: value => (value === undefined ? 'none' : String(value)),
    },
    {
        name: 'llm.model', kind: 'machine', default: undefined,
        doc: 'The name of the model of the LLM.',
        schema: { type: 'string', minLength: 1 },
        check: value => {
            if (typeof value !== 'string' || value === '') {
                throw new WrongValue('llm.model takes the name of a model of the server.');
            }
            return value;
        },
        show: value => (value === undefined ? 'none' : String(value)),
    },
    {
        name: 'llm.api-key', kind: 'machine', default: undefined, secret: true,
        doc: 'The key of the LLM. It never stands in a committed file.',
        schema: { type: 'string', minLength: 1 },
        check: value => {
            if (typeof value !== 'string' || value === '') {
                throw new WrongValue('llm.api-key takes the key of the server.');
            }
            return value;
        },
        show: value => (value === undefined ? 'none' : '(set)'),
    },
    {
        name: 'llm.timeout', kind: 'machine', default: 300,
        doc: 'How many seconds MIG-Ace waits for one answer of the LLM.',
        schema: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', pattern: '^0*[1-9]\\d*$' }] },
        check: value => {
            const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
            if (typeof number !== 'number' || !Number.isInteger(number) || number <= 0) {
                throw new WrongValue('llm.timeout takes a whole number of seconds above 0.');
            }
            return number;
        },
    },
    {
        // The length of the context of the model in tokens. A quarter of it is kept free for the answer.
        name: 'llm.context-length', kind: 'machine', default: 8000,
        doc: 'How many tokens the LLM takes, 1000 or more. MIG-Ace sends as much of the schema as fits.',
        schema: { anyOf: [{ type: 'integer', minimum: 1000 }, { type: 'string', pattern: '^0*[1-9]\\d{3,}$' }] },
        check: value => {
            const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
            if (typeof number !== 'number' || !Number.isInteger(number) || number < 1000) {
                throw new WrongValue('llm.context-length takes a whole number of tokens, 1000 or more.');
            }
            return number;
        },
    },
    {
        // The doc of a part that mig make writes: the sentence of the change, or the text for administrators of its construct too.
        name: 'make.doc', kind: 'machine', default: 'short',
        doc: 'How much mig make writes into the doc of a part. short: one sentence that says what the part changes. full: the text for administrators too.',
        schema: { enum: ['short', 'full'] },
        check: value => {
            if (value !== 'short' && value !== 'full') {
                throw new WrongValue('make.doc takes short or full.');
            }
            return value;
        },
    },
    {
        // The names of tables and columns in an editor come from a PostgreSQL in the process of the language server.
        name: 'editor.schema-state', kind: 'machine', default: 'on',
        doc: 'Whether an editor checks and completes the names of tables and columns. on: the language server keeps the schema of the project in a PostgreSQL in memory. '
            + 'off: for a very large schema or a computer with little memory.',
        schema: { enum: ['on', 'off'] },
        check: value => {
            if (value !== 'on' && value !== 'off') {
                throw new WrongValue('editor.schema-state takes on or off.');
            }
            return value;
        },
    },
    {
        name: 'editor.schema-state-seconds', kind: 'machine', default: 30,
        doc: 'How many seconds building the schema for an editor may take. When it takes longer, the language server stops checking names until the editor is started again.',
        schema: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', pattern: '^0*[1-9]\\d*$' }] },
        check: value => {
            const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
            if (typeof number !== 'number' || !Number.isInteger(number) || number <= 0) {
                throw new WrongValue('editor.schema-state-seconds takes a whole number of seconds above 0.');
            }
            return number;
        },
    },
    {
        name: 'editor.schema-state-memory', kind: 'machine', default: 2048,
        doc: 'How many megabytes of memory the language server may use. Above it, the language server stops checking names until the editor is started again.',
        schema: { anyOf: [{ type: 'integer', minimum: 256 }, { type: 'string', pattern: '^\\d+$' }] },
        check: value => {
            const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
            if (typeof number !== 'number' || !Number.isInteger(number) || number < 256) {
                throw new WrongValue('editor.schema-state-memory takes a whole number of megabytes, 256 or more.');
            }
            return number;
        },
    },
];

/** Settings that the website describes and that are not built yet. */
const NOT_BUILT = [
    'upgrade-from', 'reference-tables', 'proxy', 'batch', 'postgresql.server', 'postgresql.binaries',
];

/** The keys that hold settings below them, at every depth: `postgresql`, `ha`, `ha.triggers`. */
const GROUPS = new Set([...DEFINITIONS.map(each => each.name), ...NOT_BUILT]
    .flatMap(name => name.split('.').slice(0, -1).map((_, depth, parts) => parts.slice(0, depth + 1).join('.'))));

/** What each group of settings is about, for an editor. */
export const GROUP_DOCS: Record<string, string> = {
    'postgresql': 'The settings of PostgreSQL.',
    'postgresql.native-sql': 'How MIG-Ace runs the native SQL of a part.',
    'ledger': 'The settings of the ledger: the tables in which a database records what ran.',
    'ha': 'The settings of rolling upgrades.',
    'ha.triggers': 'How the proof of a rolling upgrade treats the triggers of schema/.',
    'llm': 'The LLM that names generated snippets and writes realistic test rows.',
    'make': 'The settings of mig make.',
    'editor': 'What the language server does for an editor.',
};

export const PROJECT_FILE = 'migace.yaml';
export const LOCAL_FILE = 'migace.local.yaml';

export interface Settings {
    /** The project folder. */
    readonly folder: string;
    /** Every setting, project settings first, in the order of the definitions. */
    readonly all: Setting[];
    get<T>(name: string): T;
    /** Where a setting was written, for a message: `migace.yaml:5`, or its source. */
    where(name: string): string;
}

/**
 * Reads the settings of the project in which the command runs. `option` gives the options of the command line by setting;
 * `defaults` the defaults that only the running tool knows, such as the version of its PostgreSQL.
 */
export function readSettings(environment: Environment, project: string | undefined, option: ReadonlyMap<string, string>,
    defaults: Record<string, unknown> = {}): Settings {
    const folder = project ? path.resolve(environment.cwd, project) : findProject(environment.cwd);
    if (!folder || !fs.existsSync(path.join(folder, PROJECT_FILE))) {
        throw new UsageError(project
            ? `there is no ${PROJECT_FILE} in the folder ${project}.`
            : [
                `there is no ${PROJECT_FILE} in this folder or above it. A project is the folder with that file.`,
                'The smallest one that works is empty; this one says what it takes from the defaults:', '', `  # ${PROJECT_FILE}`, '  dialects: [postgresql]',
            ].join('\n'));
    }
    const sources: Array<{ source: string, values: Map<string, Written> }> = [];
    sources.push({ source: 'option', values: new Map([...option].map(([name, value]) => [name, { value }])) });
    sources.push({ source: 'variable', values: fromVariables(environment) });
    const local = path.join(folder, LOCAL_FILE);
    if (fs.existsSync(local)) {
        sources.push({ source: LOCAL_FILE, values: readFile(local, LOCAL_FILE, 'machine') });
    }
    sources.push({ source: PROJECT_FILE, values: readFile(path.join(folder, PROJECT_FILE), PROJECT_FILE, 'project') });
    const user = userFile(environment);
    if (fs.existsSync(user.file)) {
        sources.push({ source: user.shown, values: readFile(user.file, user.shown, 'machine') });
    }
    const all = DEFINITIONS.map((definition): Setting => {
        for (const { source, values } of sources) {
            const written = values.get(definition.name);
            if (written) {
                const shown = written.variable ?? source;
                try {
                    return { name: definition.name, kind: definition.kind, value: definition.check(written.value), source: shown, ...(written.at ? { at: written.at } : {}) };
                } catch (error) {
                    throw new UsageError(`${written.at ?? shown}: ${(error as WrongValue).message}`);
                }
            }
        }
        return { name: definition.name, kind: definition.kind, value: definition.name in defaults ? defaults[definition.name] : definition.default, source: 'default' };
    });
    const byName = new Map(all.map(setting => [setting.name, setting]));
    return {
        folder,
        all,
        get: <T>(name: string) => byName.get(name)!.value as T,
        where: name => byName.get(name)!.at ?? byName.get(name)!.source,
    };
}

/** Writes one setting into the project file. The rest of the file stays as it is, with its comments. */
export function writeProjectSetting(folder: string, name: string, value: string | boolean): void {
    const file = path.join(folder, PROJECT_FILE);
    const document = parseDocument(readText(file, PROJECT_FILE));
    document.setIn(name.split('.'), value);
    fs.writeFileSync(file, document.toString({ lineWidth: 0 }));
}

/** How `mig config` shows a value. */
export function shownValue(setting: Setting): string {
    const definition = DEFINITIONS.find(each => each.name === setting.name)!;
    return definition.show ? definition.show(setting.value) : String(setting.value);
}

/** The project of a folder: the nearest folder at or above it that has a project file. */
export function findProject(start: string): string | undefined {
    let folder = path.resolve(start);
    for (;;) {
        if (fs.existsSync(path.join(folder, PROJECT_FILE))) {
            return folder;
        }
        const parent = path.dirname(folder);
        if (parent === folder) {
            return undefined;
        }
        folder = parent;
    }
}

interface Written {
    value: unknown;
    at?: string;
    variable?: string;
}

/** The user file, and how a message shows it: with `~` for the home folder. */
function userFile(environment: Environment): { file: string, shown: string } {
    const base = (environment.platform === 'win32' ? environment.env.APPDATA : environment.env.XDG_CONFIG_HOME)
        ?? path.join(environment.home, environment.platform === 'win32' ? 'AppData/Roaming' : '.config');
    const file = path.join(base, 'migace', 'config.yaml');
    const relative = path.relative(environment.home, file);
    const shown = relative.startsWith('..') || path.isAbsolute(relative) ? file : path.join('~', relative);
    return { file, shown: shown.split(path.sep).join('/') };
}

/** The variable of a setting: its name in upper case, `_` for dots and dashes, after `MIGACE_`. */
export function variableOf(name: string): string {
    return `MIGACE_${name.toUpperCase().replace(/[.-]/g, '_')}`;
}

function fromVariables(environment: Environment): Map<string, Written> {
    const values = new Map<string, Written>();
    for (const definition of DEFINITIONS) {
        const variable = variableOf(definition.name);
        const value = environment.env[variable];
        if (value === undefined) {
            continue;
        }
        if (definition.kind === 'project') {
            throw new UsageError(`${variable}: ${definition.name} is a project setting. Set it in ${PROJECT_FILE}.`);
        }
        values.set(definition.name, { value, variable });
    }
    return values;
}

/** The settings of a YAML file, by name, with the line where each is written. */
function readFile(file: string, shown: string, kind: Kind): Map<string, Written> {
    const lines = new LineCounter();
    const document = parseDocument(readText(file, shown), { lineCounter: lines, uniqueKeys: true });
    const line = (node: YamlNode) => lines.linePos(node.range![0]).line;
    if (document.errors.length > 0) {
        const [error] = document.errors;
        throw new UsageError(`${shown}:${error.linePos![0].line}: this is not YAML: ${error.message.split('\n')[0]}`);
    }
    const values = new Map<string, Written>();
    const allowed = DEFINITIONS.filter(each => kind === 'project' || each.kind === 'machine').map(each => each.name);
    const visit = (node: YamlNode | null, prefix: string) => {
        if (node === null) {
            return;
        }
        if (!isMap(node)) {
            throw new UsageError(`${shown}:${line(node)}: the file holds settings: one name and its value per line.`);
        }
        for (const pair of node.items) {
            const key = pair.key as YamlNode;
            const name = `${prefix}${String(key)}`;
            const at = `${shown}:${line(key)}`;
            if (GROUPS.has(name)) {
                const below = isScalar(pair.value) && pair.value.value === null ? null : pair.value as YamlNode | null;
                if (below !== null && !isMap(below)) {
                    const names = [...DEFINITIONS.map(each => each.name), ...NOT_BUILT].filter(each => each.startsWith(`${name}.`));
                    throw new UsageError(`${at}: ${name} takes the settings below it: ${names.join(', ')}.`);
                }
                visit(below, `${name}.`);
                continue;
            }
            const definition = DEFINITIONS.find(each => each.name === name);
            if (!definition) {
                throw new UsageError(NOT_BUILT.includes(name)
                    ? `${at}: the setting "${name}" is not built yet.`
                    : `${at}: there is no setting "${name}". The settings: ${allowed.join(', ')}.`);
            }
            if (definition.kind === 'project' && kind === 'machine') {
                throw new UsageError(`${at}: ${name} is a project setting. Set it in ${PROJECT_FILE}.`);
            }
            if (definition.secret && shown === PROJECT_FILE) {
                throw new UsageError(`${at}: a secret never goes into a committed file. Set ${name} in ${variableOf(name)} or in the user file.`);
            }
            values.set(name, { value: valueOf(pair.value as YamlNode), at });
        }
    };
    visit(document.contents as YamlNode | null, '');
    return values;
}

function valueOf(node: YamlNode | null): unknown {
    if (isSeq(node)) {
        return node.items.map(item => valueOf(item as YamlNode));
    }
    return isScalar(node) ? node.value : node?.toJSON();
}
